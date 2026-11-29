import { Queue, QueueEvents } from "bullmq";
import { Redis } from "ioredis";
import { SYNCTEX_QUEUE_NAME, type SyncTexJobData, type SyncTexJobResult } from "@localtex/shared-types";
import { env } from "../../env.js";

const queueConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const eventsConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const synctexQueue = new Queue<SyncTexJobData, SyncTexJobResult>(SYNCTEX_QUEUE_NAME, {
  connection: queueConnection
});

export const synctexQueueEvents = new QueueEvents(SYNCTEX_QUEUE_NAME, { connection: eventsConnection });
