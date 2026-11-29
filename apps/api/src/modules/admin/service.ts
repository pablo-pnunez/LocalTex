import { Prisma, prisma } from "@localtex/db";
import type { AdminUser, CreateUserRequest, UpdateAdminUserRequest } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { closeUserCompileSockets } from "../compile/ws.js";
import { storageUsedBytes } from "../quotas/service.js";
import { isOidcEnabled } from "../auth/oidc.js";
import { hashPassword } from "../auth/password.js";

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

type AdminUserRow = Omit<AdminUser, "createdAt" | "disabledAt" | "projectCount" | "storageBytes"> & {
  createdAt: Date;
  disabledAt: Date | null;
  _count: { ownedProjects: number };
};

function toAdminUser({ _count, createdAt, disabledAt, ...user }: AdminUserRow, storageBytes: number): AdminUser {
  return {
    ...user,
    createdAt: createdAt.toISOString(),
    disabledAt: disabledAt?.toISOString() ?? null,
    projectCount: _count.ownedProjects,
    storageBytes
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

export async function listUsers(): Promise<AdminUser[]> {
  const [users, storage] = await Promise.all([
    prisma.user.findMany({ select: adminUserSelect, orderBy: { createdAt: "asc" } }),
    storageByOwner()
  ]);
  return users.map((user) => toAdminUser(user, storage.get(user.id) ?? 0));
}

/** Alta de una cuenta por un administrador (la otra vía es entrar por Keycloak). */
export async function createUser({ name, email, password }: CreateUserRequest): Promise<AdminUser> {
  if (!password && !isOidcEnabled()) {
    throw new AppError("Sin Keycloak configurado, la cuenta necesita una contraseña", 400);
  }
  const duplicate = new AppError("Ya existe una cuenta con ese email", 409);
  const existing = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM users WHERE lower(email) = ${email}`;
  if (existing.length > 0) throw duplicate;

  const passwordHash = password ? await hashPassword(password) : null;
  try {
    const user = await prisma.user.create({ data: { name, email, passwordHash }, select: adminUserSelect });
    return toAdminUser(user, 0);
  } catch (err) {
    // Dos altas simultáneas del mismo email: la segunda choca con el índice único.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw duplicate;
    throw err;
  }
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
  if (!disabled) return toAdminUser(await update, await storageUsedBytes(userId));

  const [updated] = await prisma.$transaction([
    update,
    prisma.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
  ]);
  closeUserCompileSockets(userId);
  return toAdminUser(updated, await storageUsedBytes(userId));
}
