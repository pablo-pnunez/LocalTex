import type { FastifyInstance, FastifyReply } from "fastify";
import { loginRequestSchema, type AuthConfig, type AuthResponse } from "@localtex/shared-types";
import { env } from "../../env.js";
import { authenticate } from "../../plugins/authenticate.js";
import { AccountDisabledError, getUserById, loginUser, loginWithOidc, logoutSession, refreshSession } from "./service.js";
import { clearLoginAttempts, registerLoginAttempt } from "./login-limiter.js";
import {
  buildAuthorizationUrl,
  completeAuthorization,
  isOidcEnabled,
  isPasswordLoginEnabled,
  type OidcLoginState
} from "./oidc.js";

const REFRESH_COOKIE = "localtex_refresh_token";
const OIDC_COOKIE = "localtex_oidc_state";

/** Solo rutas internas de la web: evita open redirect (`//evil.com`, `https://...`). */
function sanitizeReturnTo(returnTo: string | undefined): string {
  return returnTo && /^\/(?![/\\])/.test(returnTo) ? returnTo : "/";
}

function setRefreshCookie(reply: FastifyReply, token: string) {
  reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/auth",
    maxAge: 60 * 60 * 24 * 365 // el propio token expira antes por su TTL en BD; esto es solo el límite del cookie
  });
}

function clearRefreshCookie(reply: FastifyReply) {
  reply.clearCookie(REFRESH_COOKIE, { path: "/auth" });
}

export async function authRoutes(app: FastifyInstance) {
  app.post("/auth/login", async (req, reply) => {
    if (!isPasswordLoginEnabled()) {
      return reply.status(403).send({ error: "El acceso con contraseña está desactivado: usa Keycloak" });
    }
    const body = loginRequestSchema.parse(req.body);
    const wait = registerLoginAttempt(req.ip, body.email);
    if (wait !== null) {
      return reply
        .status(429)
        .header("Retry-After", wait)
        .send({ error: `Demasiados intentos. Vuelve a probar en ${Math.ceil(wait / 60)} min.` });
    }
    const { user, accessToken, refreshToken } = await loginUser(body);
    clearLoginAttempts(req.ip, body.email);
    setRefreshCookie(reply, refreshToken);
    return reply.send({ user, accessToken } satisfies AuthResponse);
  });

  app.post("/auth/refresh", async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (!token) return reply.status(401).send({ error: "No hay sesión activa" });

    try {
      const { user, accessToken, refreshToken } = await refreshSession(token);
      setRefreshCookie(reply, refreshToken);
      return reply.send({ user, accessToken } satisfies AuthResponse);
    } catch (err) {
      clearRefreshCookie(reply);
      throw err;
    }
  });

  app.post("/auth/logout", async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (token) await logoutSession(token);
    clearRefreshCookie(reply);
    return reply.status(204).send();
  });

  app.get("/auth/config", async (): Promise<AuthConfig> => ({
    oidcEnabled: isOidcEnabled(),
    passwordLoginEnabled: isPasswordLoginEnabled()
  }));

  app.get("/auth/oidc/login", async (req, reply) => {
    if (!isOidcEnabled()) return reply.status(404).send({ error: "Login con Keycloak no configurado" });

    const { returnTo, action } = req.query as { returnTo?: string; action?: string };
    const { url, loginState } = await buildAuthorizationUrl(sanitizeReturnTo(returnTo), {
      changePassword: action === "change-password"
    });
    reply.setCookie(OIDC_COOKIE, JSON.stringify(loginState), {
      httpOnly: true,
      sameSite: "lax", // el callback es una navegación top-level GET, lax la envía
      secure: env.NODE_ENV === "production",
      path: "/auth/oidc",
      maxAge: 60 * 10
    });
    return reply.redirect(url.href);
  });

  app.get("/auth/oidc/callback", async (req, reply) => {
    if (!isOidcEnabled()) return reply.status(404).send({ error: "Login con Keycloak no configurado" });

    const raw = req.cookies[OIDC_COOKIE];
    reply.clearCookie(OIDC_COOKIE, { path: "/auth/oidc" });
    const failure = (reason = "oidc") => reply.redirect(`${env.WEB_URL}/login?error=${reason}`);
    if (!raw) return failure();

    try {
      const loginState = JSON.parse(raw) as OidcLoginState;
      // Se reconstruye con la URL pública configurada: tras un proxy, req.url/host no son fiables.
      const query = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
      const profile = await completeAuthorization(new URL(env.OIDC_REDIRECT_URI! + query), loginState);
      const { refreshToken } = await loginWithOidc(profile);
      setRefreshCookie(reply, refreshToken);
      return reply.redirect(`${env.WEB_URL}${sanitizeReturnTo(loginState.returnTo)}`);
    } catch (err) {
      req.log.warn({ err }, "Fallo en el callback de Keycloak");
      return failure(err instanceof AccountDisabledError ? "disabled" : "oidc");
    }
  });

  app.get("/auth/me", { preHandler: authenticate }, async (req, reply) => {
    const user = await getUserById(req.userId);
    if (!user) return reply.status(404).send({ error: "Usuario no encontrado" });
    return reply.send(user);
  });
}
