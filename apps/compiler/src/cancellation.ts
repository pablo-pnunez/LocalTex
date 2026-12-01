import type { Redis } from "ioredis";
import { compileCancelKey } from "@localtex/shared-types";

const POLL_INTERVAL_MS = 250;

/**
 * Señal que se aborta cuando apps/api pide cancelar el job. Se consulta la
 * clave en vez de usar pub/sub para no perder un aviso anterior al inicio del
 * job. Hay que llamar a `stop` al terminar.
 */
export async function watchCancellation(redis: Redis, jobId: string): Promise<{ signal: AbortSignal; stop: () => void }> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  const check = async () => {
    try {
      if (await redis.exists(compileCancelKey(jobId))) controller.abort();
    } catch (err) {
      console.error(`[compiler] job ${jobId}: no se pudo consultar la cancelación:`, err);
    }
    if (!stopped && !controller.signal.aborted) timer = setTimeout(() => void check(), POLL_INTERVAL_MS);
  };

  await check();

  return {
    signal: controller.signal,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    }
  };
}
