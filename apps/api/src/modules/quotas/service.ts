import { prisma } from "@localtex/db";
import { BYTES_PER_MB, resolveQuota, type UserQuota } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { getInstanceSettings } from "../settings/service.js";

// Las cuotas son del PROPIETARIO del proyecto, aunque quien escriba o compile
// sea un colaborador. El almacenamiento cuenta el contenido actual de los ficheros (ProjectFile.sizeBytes);
// no el historial de versiones ni lo que genera la compilación. Se comprueban
// al crear, subir, importar o sobrescribir por la API: la edición colaborativa
// en vivo nunca se bloquea (se perdería trabajo), aunque sí suma consumo.

export async function storageUsedBytes(ownerId: string): Promise<number> {
  const result = await prisma.projectFile.aggregate({ _sum: { sizeBytes: true }, where: { project: { ownerId } } });
  return result._sum.sizeBytes ?? 0;
}

export async function getUserQuota(userId: string): Promise<UserQuota> {
  const [user, settings, projects, usedBytes] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { maxProjects: true, maxStorageMb: true, maxConcurrentCompiles: true, maxCompileSeconds: true }
    }),
    getInstanceSettings(),
    prisma.project.count({ where: { ownerId: userId } }),
    storageUsedBytes(userId)
  ]);
  const storageMb = resolveQuota(user.maxStorageMb, settings.defaultMaxStorageMb);
  return {
    projects: { used: projects, limit: resolveQuota(user.maxProjects, settings.defaultMaxProjects) },
    storage: { usedBytes, limitBytes: storageMb === null ? null : storageMb * BYTES_PER_MB },
    compile: {
      maxConcurrent: resolveQuota(user.maxConcurrentCompiles, settings.defaultMaxConcurrentCompiles),
      maxSeconds: user.maxCompileSeconds ?? settings.defaultMaxCompileSeconds
    }
  };
}

export async function assertProjectSlot(userId: string): Promise<void> {
  const { projects } = await getUserQuota(userId);
  if (projects.limit !== null && projects.used >= projects.limit) {
    throw new AppError(`Has alcanzado tu límite de proyectos (${projects.limit})`, 403);
  }
}

const formatMb = (bytes: number) => `${(bytes / BYTES_PER_MB).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;

/** Falla si añadir `extraBytes` supera la cuota. Reducir o no cambiar el tamaño se permite siempre. */
export async function assertStorage(ownerId: string, extraBytes: number): Promise<void> {
  if (extraBytes <= 0) return;
  const { storage } = await getUserQuota(ownerId);
  if (storage.limitBytes !== null && storage.usedBytes + extraBytes > storage.limitBytes) {
    throw new AppError(
      `Se superaría la cuota de almacenamiento del propietario: ${formatMb(storage.usedBytes)} usados de ${formatMb(storage.limitBytes)}`,
      413
    );
  }
}

const lockTails = new Map<string, Promise<void>>();

/**
 * Serializa las operaciones con una misma clave (normalmente el id del
 * propietario), para que dos peticiones simultáneas no pasen la comprobación
 * con el mismo consumo. El cerrojo es en
 * memoria: vale mientras haya una sola instancia de apps/api.
 */
export function withOwnerLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const result = (lockTails.get(key) ?? Promise.resolve()).then(task);
  const tail: Promise<void> = result
    .then(
      () => undefined,
      () => undefined
    )
    .then(() => {
      if (lockTails.get(key) === tail) lockTails.delete(key);
    });
  lockTails.set(key, tail);
  return result;
}

export async function withProjectOwnerLock<T>(projectId: string, task: (ownerId: string) => Promise<T>): Promise<T> {
  const { ownerId } = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
  return withOwnerLock(ownerId, () => task(ownerId));
}
