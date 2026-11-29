import type { AuthResponse, AuthUser, LoginRequest, RegisterRequest } from "@localtex/shared-types";
import { apiRequest, getApiBaseUrl, setAccessToken } from "./http.js";

export async function register(input: RegisterRequest): Promise<AuthResponse> {
  const res = await apiRequest<AuthResponse>("/auth/register", { method: "POST", body: input, retryOn401: false });
  setAccessToken(res.accessToken);
  return res;
}

export async function login(input: LoginRequest): Promise<AuthResponse> {
  const res = await apiRequest<AuthResponse>("/auth/login", { method: "POST", body: input, retryOn401: false });
  setAccessToken(res.accessToken);
  return res;
}

export function getAuthConfig(): Promise<{ oidcEnabled: boolean }> {
  return apiRequest<{ oidcEnabled: boolean }>("/auth/config", { retryOn401: false });
}

/** URL a la que navegar (navegación completa, no fetch) para iniciar el login con Keycloak. */
export function oidcLoginUrl(returnTo?: string): string {
  const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
  return `${getApiBaseUrl()}/auth/oidc/login${query}`;
}

export async function logout(): Promise<void> {
  await apiRequest<void>("/auth/logout", { method: "POST", retryOn401: false });
  setAccessToken(null);
}

export function me(): Promise<AuthUser> {
  return apiRequest<AuthUser>("/auth/me");
}

/** Intenta recuperar sesión al cargar la app a partir de la cookie de refresh (silencioso: null si no hay sesión). */
export async function bootstrapSession(): Promise<AuthUser | null> {
  try {
    const res = await apiRequest<AuthResponse>("/auth/refresh", { method: "POST", retryOn401: false });
    setAccessToken(res.accessToken);
    return res.user;
  } catch {
    return null;
  }
}
