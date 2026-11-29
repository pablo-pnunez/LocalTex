import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { COMPILE_QUEUE_NAME, type CompileJobData, type CompileJobResult } from "@localtex/shared-types";
import { env } from "./env.js";
import { runLatexCompile } from "./latex.js";

export function createCompilerWorker() {
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

  const worker = new Worker<CompileJobData, CompileJobResult>(
    COMPILE_QUEUE_NAME,
    async (job: Job<CompileJobData>) => {
      console.log(`[compiler] job ${job.id} (proyecto ${job.data.projectId}): compilando ${job.data.mainFilePath}`);
      const result = await runLatexCompile(job.data);
      console.log(`[compiler] job ${job.id}: success=${result.success} errores=${result.log.length}`);
      return result;
    },
    {
      connection,
      concurrency: env.COMPILE_MAX_CONCURRENCY
    }
  );

  worker.on("error", (err) => {
    console.error("[compiler] worker error:", err);
  });

  return worker;
}
