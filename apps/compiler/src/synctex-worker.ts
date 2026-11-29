import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { SYNCTEX_QUEUE_NAME, type SyncTexJobData, type SyncTexJobResult } from "@localtex/shared-types";
import { env } from "./env.js";
import { runSynctexQuery } from "./synctex.js";

/** Consultas de sincronización código↔PDF — ver synctex.ts. Comparte el mismo patrón que worker.ts, en una cola aparte para no competir con la concurrencia de compilación. */
export function createSynctexWorker() {
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

  const worker = new Worker<SyncTexJobData, SyncTexJobResult>(
    SYNCTEX_QUEUE_NAME,
    async (job: Job<SyncTexJobData>) => runSynctexQuery(job.data),
    { connection, concurrency: 4 }
  );

  worker.on("error", (err) => {
    console.error("[compiler] synctex worker error:", err);
  });

  return worker;
}
