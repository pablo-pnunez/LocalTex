import type { FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "@localtex/db";

/**
 * preHandler para rutas de administración, siempre DESPUÉS de authenticate:
 * `{ preHandler: [authenticate, requireAdmin] }`.
 * El rol se lee de la BD en cada petición (no viaja en el access token), así
 * que retirarlo tiene efecto inmediato.
 */
export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: request.userId }, select: { role: true } });
  if (user?.role !== "admin") {
    await reply.status(403).send({ error: "Se requiere rol de administrador" });
  }
}
