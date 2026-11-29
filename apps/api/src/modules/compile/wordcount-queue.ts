import { Queue, QueueEvents } from "bullmq";
import { Redis } from "ioredis";
import { WORDCOUNT_QUEUE_NAME, type WordCountJobData, type WordCountJobResult } from "@localtex/shared-types";
import { env } from "../../env.js";

const queueConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const eventsConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const wordcountQueue = new Queue<WordCountJobData, WordCountJobResult>(WORDCOUNT_QUEUE_NAME, {
  connection: queueConnection
});

export const wordcountQueueEvents = new QueueEvents(WORDCOUNT_QUEUE_NAME, { connection: eventsConnection });
