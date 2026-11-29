import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  REDIS_URL: z.string().min(1),
  COMPILE_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(60),
  COMPILE_MAX_CONCURRENCY: z.coerce.number().int().positive().default(2),
  HEARTBEAT_FILE: z.string().default("/tmp/compiler-heartbeat")
});

export const env = envSchema.parse(process.env);
