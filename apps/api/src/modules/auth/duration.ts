const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000
};

/** Parsea "15m", "30d", "1h", etc. a milisegundos. Usado para calcular expiresAt en BD. */
export function parseDurationMs(input: string): number {
  const match = /^(\d+)([smhd])$/.exec(input.trim());
  if (!match) throw new Error(`Formato de duración inválido: "${input}" (usa p.ej. "15m", "30d")`);
  const [, amount = "0", unit = "s"] = match;
  // El regex garantiza que unit ∈ {s,m,h,d}, por lo que el índice siempre existe.
  return Number(amount) * UNIT_MS[unit as keyof typeof UNIT_MS]!;
}
