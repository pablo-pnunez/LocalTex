import { Queue, QueueEvents } from "bullmq";
import { Redis } from "ioredis";
import {
  COMPILE_CANCEL_TTL_SECONDS,
  COMPILE_QUEUE_NAME,
  compileCancelKey,
  type CompileJobData,
  type CompileJobResult
} from "@localtex/shared-types";
import { env } from "../../env.js";

// BullMQ recomienda una conexión Redis dedicada para QueueEvents (usa comandos
// bloqueantes de stream) separada de la que usa Queue para encolar.
const queueConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const eventsConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const compileQueue = new Queue<CompileJobData, CompileJobResult>(COMPILE_QUEUE_NAME, {
  connection: queueConnection
});

export const compileQueueEvents = new QueueEvents(COMPILE_QUEUE_NAME, { connection: eventsConnection });

/**
 * Detiene un job: avisa al compilador, por si ya lo está ejecutando, e intenta
 * retirarlo de la cola. Devuelve true si se ha retirado, es decir, si nadie lo
 * está procesando.
 */
export async function stopCompileJob(jobId: string): Promise<boolean> {
  // El aviso va primero: el compilador puede tomar el job en cualquier momento.
  await queueConnection.set(compileCancelKey(jobId), "1", "EX", COMPILE_CANCEL_TTL_SECONDS);
  return (await compileQueue.remove(jobId)) === 1;
}
