import { z } from "zod";

/** Variable opcional: en el `.env` una línea `CLAVE=` llega como cadena vacía, que cuenta como ausente. */
const optionalVar = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/**
 * Validación de variables de entorno al arrancar. Falla rápido y con un
 * mensaje claro si falta algo, en vez de fallar más tarde de forma opaca.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),
  // Keycloak (OIDC). Opcionales: si falta alguna, el login por Keycloak queda deshabilitado.
  KEYCLOAK_ISSUER: optionalVar(z.string().url()),
  KEYCLOAK_CLIENT_ID: optionalVar(z.string()),
  KEYCLOAK_CLIENT_SECRET: optionalVar(z.string()),
  OIDC_REDIRECT_URI: optionalVar(z.string().url()),
  // Solo para desarrollo: permite un issuer http:// (Keycloak sin TLS). Por defecto desactivado.
  OIDC_ALLOW_INSECURE_HTTP: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // Con Keycloak configurado, "false" desactiva el acceso con email y contraseña: solo se entra por Keycloak.
  // Sin Keycloak se ignora (si no, nadie podría entrar).
  PASSWORD_LOGIN: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  WEB_URL: z.string().url().default("http://localhost:5173"),
  // Otros orígenes desde los que se puede usar la API, además de WEB_URL (separados por comas).
  CORS_ORIGINS: z.string().default(""),
  // Número de proxies inversos delante de la API: sin esto, detrás de un proxy
  // todas las peticiones parecen venir de la misma dirección.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_PATH: z.string().min(1),
  WORKSPACES_PATH: z.string().default("/workspaces"),
  TEMPLATES_PATH: z.string().default("../../packages/templates"),
  AUTO_SNAPSHOT_INTERVAL_MINUTES: z.coerce.number().int().positive().default(5)
});

export const env = envSchema.parse(process.env);
