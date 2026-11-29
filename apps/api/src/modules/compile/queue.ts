import { Queue, QueueEvents } from "bullmq";
import { Redis } from "ioredis";
import { COMPILE_QUEUE_NAME, type CompileJobData, type CompileJobResult } from "@localtex/shared-types";
import { env } from "../../env.js";

// BullMQ recomienda una conexión Redis dedicada para QueueEvents (usa comandos
// bloqueantes de stream) separada de la que usa Queue para encolar.
const queueConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const eventsConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const compileQueue = new Queue<CompileJobData, CompileJobResult>(COMPILE_QUEUE_NAME, {
  connection: queueConnection
});

export const compileQueueEvents = new QueueEvents(COMPILE_QUEUE_NAME, { connection: eventsConnection });
