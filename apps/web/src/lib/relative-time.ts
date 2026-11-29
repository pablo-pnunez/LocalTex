const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60]
];

const rtf = new Intl.RelativeTimeFormat("es", { numeric: "auto" });

/** "hace 3 horas", "hace 2 días"... — igual que la columna "Last modified" de Overleaf. */
export function formatRelativeTime(iso: string): string {
  const diffSeconds = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diffSeconds < 45) return "hace un momento";

  for (const [unit, secondsInUnit] of UNITS) {
    const value = Math.floor(diffSeconds / secondsInUnit);
    if (value >= 1) return rtf.format(-value, unit);
  }
  return "hace un momento";
}
