// Punto de entrada aparte (compilado también a dist/) usado como CMD del
// HEALTHCHECK de Docker: sale con código 0 si el heartbeat es reciente, 1 si no.
import { readFile } from "node:fs/promises";
import { env } from "./env.js";

const MAX_AGE_MS = 15_000;

try {
  const raw = await readFile(env.HEARTBEAT_FILE, "utf-8");
  const age = Date.now() - Number(raw);
  process.exit(age <= MAX_AGE_MS ? 0 : 1);
} catch {
  process.exit(1);
}
