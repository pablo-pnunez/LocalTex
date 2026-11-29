import { env } from "./env.js";
import { startHeartbeat } from "./heartbeat.js";
import { createCompilerWorker } from "./worker.js";
import { createSynctexWorker } from "./synctex-worker.js";
import { createWordCountWorker } from "./wordcount-worker.js";

console.log(`[compiler] arrancando worker (concurrencia=${env.COMPILE_MAX_CONCURRENCY})`);

startHeartbeat();
createCompilerWorker();
createSynctexWorker();
createWordCountWorker();

process.on("SIGTERM", () => {
  console.log("[compiler] SIGTERM recibido, cerrando...");
  process.exit(0);
});
