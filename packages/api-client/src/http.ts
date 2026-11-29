let baseUrl = "";
let collabUrl = "";
let accessToken: string | null = null;
let onSessionExpired: (() => void) | null = null;

/** Debe llamarse una vez al arrancar la app (ver apps/web/src/main.tsx). */
export function configureApiClient(config: { baseUrl: string; collabUrl: string; onSessionExpired?: () => void }): void {
  baseUrl = config.baseUrl;
  collabUrl = config.collabUrl;
  onSessionExpired = config.onSessionExpired ?? null;
}

export function getCollabUrl(): string {
  return collabUrl;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getApiBaseUrl(): string {
  return baseUrl;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  refreshInFlight ??= fetch(`${baseUrl}/auth/refresh`, { method: "POST", credentials: "include" })
    .then(async (res) => {
      if (!res.ok) return false;
      const body = (await res.json()) as { accessToken: string };
      setAccessToken(body.accessToken);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });

  return refreshInFlight;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  isFormData?: boolean;
  /** Reintenta una vez tras refrescar el access token si la respuesta es 401. Por defecto true salvo en /auth/*. */
  retryOn401?: boolean;
  /** Deja que la petición termine aunque la página se esté cerrando (límite ~64 KB de cuerpo). */
  keepalive?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, isFormData = false, retryOn401 = true, keepalive = false } = options;

  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body !== undefined && !isFormData) headers["Content-Type"] = "application/json";

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    credentials: "include",
    keepalive,
    body: body === undefined ? undefined : isFormData ? (body as BodyInit) : JSON.stringify(body)
  });

  if (res.status === 401 && retryOn401) {
    const refreshed = await tryRefresh();
    if (refreshed) return apiRequest<T>(path, { ...options, retryOn401: false });
    onSessionExpired?.();
  }

  if (!res.ok) {
    const details = await res.json().catch(() => undefined);
    throw new ApiError((details as { error?: string })?.error ?? `Error ${res.status}`, res.status, details);
  }

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) return (await res.json()) as T;
  return (await res.blob()) as T;
}
