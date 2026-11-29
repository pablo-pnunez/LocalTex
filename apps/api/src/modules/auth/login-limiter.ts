/**
 * Freno a la prueba de contraseñas. En memoria: supone una única instancia de
 * la API (como el control de cuotas) y se reinicia con ella.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 10; // desde una misma dirección
const MAX_PER_ADDRESS = 100; // entre todas las cuentas
const PRUNE_ABOVE = 10_000;

const counters = new Map<string, { count: number; resetAt: number }>();

function counter(key: string, now: number) {
  const current = counters.get(key);
  if (current && current.resetAt > now) return current;
  const fresh = { count: 0, resetAt: now + WINDOW_MS };
  counters.set(key, fresh);
  return fresh;
}

const accountKey = (address: string, email: string) => `cuenta ${address} ${email.trim().toLowerCase()}`;
const addressKey = (address: string) => `direccion ${address}`;

/**
 * Anota un intento antes de comprobar la contraseña (así las peticiones
 * simultáneas también cuentan). Devuelve null si puede continuar o los segundos
 * que debe esperar.
 */
export function registerLoginAttempt(address: string, email: string, now = Date.now()): number | null {
  if (counters.size > PRUNE_ABOVE) {
    for (const [key, value] of counters) if (value.resetAt <= now) counters.delete(key);
  }
  const account = counter(accountKey(address, email), now);
  const origin = counter(addressKey(address), now);
  const blocked = [
    account.count >= MAX_PER_ACCOUNT ? account.resetAt : 0,
    origin.count >= MAX_PER_ADDRESS ? origin.resetAt : 0
  ];
  const until = Math.max(...blocked);
  if (until) return Math.ceil((until - now) / 1000);

  account.count += 1;
  origin.count += 1;
  return null;
}

/** Un acceso correcto no gasta intentos. */
export function clearLoginAttempts(address: string, email: string): void {
  counters.delete(accountKey(address, email));
  const origin = counters.get(addressKey(address));
  if (origin && origin.count > 0) origin.count -= 1;
}
