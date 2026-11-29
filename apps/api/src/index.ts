import { env } from "./env.js";
import { buildServer } from "./server.js";
import { registerCompileListeners } from "./modules/compile/listener.js";
import { startAutoSnapshotScheduler } from "./modules/versions/auto-snapshot.js";
import { syncTextFileSizes } from "./modules/files/yjs-sync.js";

async function main() {
  registerCompileListeners();
  startAutoSnapshotScheduler(env.AUTO_SNAPSHOT_INTERVAL_MINUTES);
  syncTextFileSizes().catch((err) => console.error("[cuotas] no se pudieron recalcular los tamaños:", err));

  const app = await buildServer();

  try {
    await app.listen({ host: "0.0.0.0", port: env.API_PORT });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

void main();
