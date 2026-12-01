import { prisma } from "@localtex/db";
import { AppError } from "../../errors.js";
import { compileQueue } from "./queue.js";

const FINISHED_STATES = new Set(["completed", "failed", "unknown"]);

/**
 * Compilaciones en cola o ejecutándose de un proyecto o de todos los de un
 * propietario. La BD solo señala candidatas; manda el estado en la cola, para
 * que un trabajo que se quedó sin cerrar (p.ej. la API se reinició antes de
 * recibir el final) no cuente para siempre.
 */
export async function findActiveCompiles(where: { projectId: string } | { project: { ownerId: string } }) {
  const candidates = await prisma.compileJob.findMany({
    where: { ...where, status: { in: ["queued", "running"] } },
    select: { id: true, status: true, inputHash: true }
  });
  const states = await Promise.all(candidates.map((job) => compileQueue.getJobState(job.id)));
  return candidates.filter((_, i) => !FINISHED_STATES.has(states[i]!));
}

export async function assertCompileSlot(ownerId: string, limit: number | null): Promise<void> {
  if (limit === null) return;
  if ((await findActiveCompiles({ project: { ownerId } })).length >= limit) {
    throw new AppError(
      `Se ha alcanzado el límite de compilaciones simultáneas del propietario del proyecto (${limit}). Espera a que termine alguna.`,
      429
    );
  }
}
