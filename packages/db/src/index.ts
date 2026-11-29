import { PrismaClient } from "@prisma/client";

/**
 * Cliente Prisma compartido. En apps/api se usa completo (lectura/escritura de
 * todo el dominio); en apps/collab solo se usa el modelo YjsDocument.
 * Un único PrismaClient por proceso evita agotar el pool de conexiones de Postgres.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export * from "@prisma/client";
