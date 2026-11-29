import { z } from "zod";

/** Valor de una cuota propia de usuario que anula la de por defecto: sin límite. */
export const UNLIMITED = -1;
export const BYTES_PER_MB = 1024 * 1024;

const MAX_INT = 2_147_483_647;

/** Cuota por defecto de la instalación: null = sin límite. */
export const defaultQuotaSchema = z.number().int().min(0).max(MAX_INT).nullable();
/** Cuota propia de un usuario: null = la de por defecto, UNLIMITED = sin límite. */
export const userQuotaOverrideSchema = z.number().int().min(UNLIMITED).max(MAX_INT).nullable();

export const MAX_COMPILE_SECONDS = 3600;
/**
 * Segundos máximos por compilación. null = hereda (usuario → defecto de la
 * instalación → límite del servidor). No admite UNLIMITED: siempre hay límite.
 */
export const compileSecondsSchema = z.number().int().min(1).max(MAX_COMPILE_SECONDS).nullable();

/** Límite que se aplica de verdad (null = sin límite). */
export function resolveQuota(override: number | null, fallback: number | null): number | null {
  if (override === null) return fallback;
  return override === UNLIMITED ? null : override;
}

/** Consumo y límites de un usuario; cuentan los proyectos de los que es propietario. */
export interface UserQuota {
  projects: { used: number; limit: number | null };
  storage: { usedBytes: number; limitBytes: number | null };
  /** maxConcurrent: null = sin límite. maxSeconds: null = el del servidor. */
  compile: { maxConcurrent: number | null; maxSeconds: number | null };
}
