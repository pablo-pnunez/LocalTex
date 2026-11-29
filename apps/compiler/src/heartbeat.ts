import { writeFile } from "node:fs/promises";
import { env } from "./env.js";

/**
 * El contenedor `compiler` no publica ningún puerto (aislamiento de red por
 * seguridad), así que no puede tener un healthcheck HTTP. En su lugar,
 * escribe un timestamp en un fichero de forma periódica; el HEALTHCHECK de
 * Docker Compose comprueba que ese fichero se ha actualizado recientemente.
 */
export function startHeartbeat(intervalMs = 5000): NodeJS.Timeout {
  const tick = () => {
    void writeFile(env.HEARTBEAT_FILE, String(Date.now())).catch(() => {
      // Si falla la escritura, el healthcheck expirará por sí solo — no hace falta loguear en cada tick.
    });
  };

  tick();
  return setInterval(tick, intervalMs);
}
