import { BYTES_PER_MB } from "@localtex/shared-types";

export function formatMb(bytes: number): string {
  return `${(bytes / BYTES_PER_MB).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
}

export function formatLimit(limit: number | null, format: (value: number) => string = String): string {
  return limit === null ? "sin límite" : format(limit);
}

export function formatSeconds(seconds: number | null): string {
  return seconds === null ? "tiempo del servidor" : `${seconds} s máx.`;
}
