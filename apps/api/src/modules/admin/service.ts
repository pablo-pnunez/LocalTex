import { Prisma, prisma } from "@localtex/db";
import type { AdminUser, CreateUserRequest, UpdateAdminUserRequest } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { closeUserCompileSockets } from "../compile/ws.js";
import { storageUsedBytes } from "../quotas/service.js";
import { extraStorageByOwner, NO_EXTRA_STORAGE, type ExtraStorage } from "./extra-storage.js";
import { isOidcEnabled, isPasswordLoginEnabled } from "../auth/oidc.js";
import { hashPassword } from "../auth/password.js";
import { deleteProject } from "../projects/service.js";
import { exportUserProjectsZip } from "../projects/export-zip.js";

// select explícito: passwordHash y keycloakSub no deben salir de la API.
const adminUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  createdAt: true,
  disabledAt: true,
  maxProjects: true,
  maxStorageMb: true,
  maxConcurrentCompiles: true,
  maxCompileSeconds: true,
  _count: { select: { ownedProjects: true } }
} as const;

type AdminUserRow = Omit<AdminUser, "createdAt" | "disabledAt" | "projectCount" | "storageBytes" | "extraStorage"> & {
  createdAt: Date;
  disabledAt: Date | null;
  _count: { ownedProjects: number };
};

function toAdminUser({ _count, createdAt, disabledAt, ...user }: AdminUserRow, storageBytes: number, extraStorage: ExtraStorage): AdminUser {
  return {
    ...user,
    createdAt: createdAt.toISOString(),
    disabledAt: disabledAt?.toISOString() ?? null,
    projectCount: _count.ownedProjects,
    storageBytes,
    extraStorage
  };
}

/** Consumo de todos los propietarios en una sola consulta. */
async function storageByOwner(): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ ownerId: string; bytes: bigint }[]>`
    SELECT p."ownerId", SUM(f."sizeBytes") AS bytes
    FROM project_files f JOIN projects p ON p.id = f."projectId"
    GROUP BY p."ownerId"`;
  return new Map(rows.map((row) => [row.ownerId, Number(row.bytes)]));
}

async function usageOf(userId: string): Promise<[number, ExtraStorage]> {
  const [bytes, extra] = await Promise.all([storageUsedBytes(userId), extraStorageByOwner([userId])]);
  return [bytes, extra.get(userId) ?? NO_EXTRA_STORAGE];
}

export async function listUsers(): Promise<AdminUser[]> {
  const [users, storage, extra] = await Promise.all([
    prisma.user.findMany({ select: adminUserSelect, orderBy: { createdAt: "asc" } }),
    storageByOwner(),
    extraStorageByOwner()
  ]);
  return users.map((user) => toAdminUser(user, storage.get(user.id) ?? 0, extra.get(user.id) ?? NO_EXTRA_STORAGE));
}

/** Alta de una cuenta por un administrador (la otra vía es entrar por Keycloak). */
export async function createUser({ name, email, password }: CreateUserRequest): Promise<AdminUser> {
  if (!password && !isOidcEnabled()) {
    throw new AppError("Sin Keycloak configurado, la cuenta necesita una contraseña", 400);
  }
  const duplicate = new AppError("Ya existe una cuenta con ese email", 409);
  const existing = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM users WHERE lower(email) = ${email}`;
  if (existing.length > 0) throw duplicate;

  // Con el acceso por contraseña desactivado, la cuenta nace sin ella (entra por Keycloak, por email).
  const passwordHash = password && isPasswordLoginEnabled() ? await hashPassword(password) : null;
  try {
    const user = await prisma.user.create({ data: { name, email, passwordHash }, select: adminUserSelect });
    return toAdminUser(user, 0, NO_EXTRA_STORAGE);
  } catch (err) {
    // Dos altas simultáneas del mismo email: la segunda choca con el índice único.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw duplicate;
    throw err;
  }
}

/** Todos los proyectos propios de una cuenta en un .zip. */
export async function exportUserZip(userId: string): Promise<Buffer> {
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) {
    throw new AppError("Usuario no encontrado", 404);
  }
  return exportUserProjectsZip(userId);
}

/**
 * Borra definitivamente una cuenta y todo lo suyo. Solo cuentas ya desactivadas
 * (así no hay sesiones ni compilaciones nuevas) y que no sean admin. Los
 * proyectos se borran uno a uno con deleteProject, que también limpia el
 * almacenamiento: la cascada de la BD por sí sola dejaría ficheros huérfanos.
 * Los proyectos compartidos se borran también, con sus colaboradores dentro.
 */
export async function deleteUser(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, disabledAt: true } });
  if (!user) throw new AppError("Usuario no encontrado", 404);
  if (user.role === "admin") throw new AppError("No se puede eliminar a un administrador: retírale antes el rol", 409);
  if (!user.disabledAt) throw new AppError("Desactiva la cuenta antes de eliminarla", 409);

  const owned = await prisma.project.findMany({ where: { ownerId: userId }, select: { id: true } });
  for (const { id } of owned) await deleteProject(id);

  // Cascada: membresías, comentarios, cambios, sesiones, estados de vista...
  await prisma.user.delete({ where: { id: userId } });
}

/**
 * Cambia las cuotas de una cuenta o la desactiva/reactiva. No se puede
 * desactivar a un admin (hay que retirarle antes el rol desde el servidor): así
 * nadie se bloquea a sí mismo ni la instalación se queda sin administradores.
 */
export async function updateUser(userId: string, { disabled, ...quotas }: UpdateAdminUserRequest): Promise<AdminUser> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, disabledAt: true } });
  if (!user) throw new AppError("Usuario no encontrado", 404);
  if (disabled && user.role === "admin") {
    throw new AppError("No se puede desactivar a un administrador: retírale antes el rol", 409);
  }

  const disabledAt = disabled === undefined ? undefined : disabled ? (user.disabledAt ?? new Date()) : null;
  const update = prisma.user.update({ where: { id: userId }, data: { ...quotas, disabledAt }, select: adminUserSelect });
  if (!disabled) return toAdminUser(await update, ...(await usageOf(userId)));

  const [updated] = await prisma.$transaction([
    update,
    prisma.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
  ]);
  closeUserCompileSockets(userId);
  return toAdminUser(updated, ...(await usageOf(userId)));
}
