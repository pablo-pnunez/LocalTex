import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { WORDCOUNT_QUEUE_NAME, type WordCountJobData, type WordCountJobResult } from "@localtex/shared-types";
import { env } from "./env.js";
import { runWordCount } from "./wordcount.js";

/** Recuento de palabras vía texcount — mismo patrón que synctex-worker.ts, en su propia cola para no competir con la concurrencia de compilación. */
export function createWordCountWorker() {
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

  const worker = new Worker<WordCountJobData, WordCountJobResult>(
    WORDCOUNT_QUEUE_NAME,
    async (job: Job<WordCountJobData>) => runWordCount(job.data),
    { connection, concurrency: 4 }
  );

  worker.on("error", (err) => {
    console.error("[compiler] wordcount worker error:", err);
  });

  return worker;
}
