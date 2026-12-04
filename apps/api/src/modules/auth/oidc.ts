import * as client from "openid-client";
import { env } from "../../env.js";
import { AuthError, type OidcProfile } from "./service.js";

export function isOidcEnabled(): boolean {
  return Boolean(env.KEYCLOAK_ISSUER && env.KEYCLOAK_CLIENT_ID && env.KEYCLOAK_CLIENT_SECRET && env.OIDC_REDIRECT_URI);
}

/** ¿Se admite el acceso con email y contraseña? Siempre, salvo que haya Keycloak y `PASSWORD_LOGIN=false`. */
export function isPasswordLoginEnabled(): boolean {
  return env.PASSWORD_LOGIN || !isOidcEnabled();
}

let configPromise: Promise<client.Configuration> | null = null;

/** Discovery cacheado; si falla (Keycloak caído) se descarta para reintentar en la siguiente petición. */
function getConfig(): Promise<client.Configuration> {
  const issuer = new URL(env.KEYCLOAK_ISSUER!);
  // openid-client exige HTTPS; solo se permite http si se activa explícitamente (Keycloak de desarrollo sin TLS).
  const allowHttp = issuer.protocol === "http:" && env.OIDC_ALLOW_INSECURE_HTTP;

  configPromise ??= client
    .discovery(issuer, env.KEYCLOAK_CLIENT_ID!, env.KEYCLOAK_CLIENT_SECRET!, undefined, {
      execute: allowHttp ? [client.allowInsecureRequests] : []
    })
    .catch((err) => {
      configPromise = null;
      throw err;
    });
  return configPromise;
}

export interface OidcLoginState {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
}

/**
 * `changePassword` añade `kc_action=UPDATE_PASSWORD`: Keycloak, tras autenticar
 * (o reutilizar la sesión SSO), muestra su pantalla de cambio de contraseña y
 * después vuelve al callback habitual.
 */
export async function buildAuthorizationUrl(
  returnTo: string,
  { changePassword = false }: { changePassword?: boolean } = {}
): Promise<{ url: URL; loginState: OidcLoginState }> {
  const config = await getConfig();
  const codeVerifier = client.randomPKCECodeVerifier();
  const state = client.randomState();
  const nonce = client.randomNonce();

  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: env.OIDC_REDIRECT_URI!,
    scope: "openid email profile",
    code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
    code_challenge_method: "S256",
    state,
    nonce,
    ...(changePassword ? { kc_action: "UPDATE_PASSWORD" } : {})
  });

  return { url, loginState: { state, nonce, codeVerifier, returnTo } };
}

/** Canjea el code, valida el id_token (firma, iss, aud, nonce, state) y devuelve el perfil. */
export async function completeAuthorization(currentUrl: URL, loginState: OidcLoginState): Promise<OidcProfile> {
  const config = await getConfig();
  const tokens = await client.authorizationCodeGrant(config, currentUrl, {
    pkceCodeVerifier: loginState.codeVerifier,
    expectedState: loginState.state,
    expectedNonce: loginState.nonce
  });

  const claims = tokens.claims();
  if (!claims?.sub) throw new AuthError("Respuesta de Keycloak inválida");

  // Algunos realms no incluyen email/name en el id_token: se completan con userinfo.
  let email = claims.email as string | undefined;
  let emailVerified = claims.email_verified as boolean | undefined;
  let name = claims.name as string | undefined;
  if (!email) {
    const info = await client.fetchUserInfo(config, tokens.access_token, claims.sub);
    email = info.email;
    emailVerified = info.email_verified;
    name = info.name ?? name;
  }
  if (!email) throw new AuthError("Keycloak no devolvió un email para este usuario", 400);

  return {
    sub: claims.sub,
    email,
    emailVerified: emailVerified === true,
    name: name ?? (claims.preferred_username as string | undefined) ?? email.split("@")[0]!
  };
}
