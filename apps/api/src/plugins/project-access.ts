import type { FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "@localtex/db";
import { canEdit, canManageMembers, type ProjectRole } from "@localtex/shared-types";

declare module "fastify" {
  interface FastifyRequest {
    projectRole: ProjectRole;
  }
}

interface ProjectParams {
  id: string; // :id en la ruta = projectId, por convención en todos los módulos de proyecto
}

/** Exportada para rutas no anidadas bajo /projects/:id (p.ej. /comments/:id) que necesitan comprobar acceso manualmente. */
export async function loadRole(projectId: string, userId: string): Promise<ProjectRole | null> {
  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } }
  });
  return membership?.status === "active" ? membership.role : null;
}

/** Requiere ser miembro activo del proyecto (cualquier rol). Adjunta request.projectRole. */
export async function requireProjectMember(
  request: FastifyRequest<{ Params: ProjectParams }>,
  reply: FastifyReply
): Promise<void> {
  const role = await loadRole(request.params.id, request.userId);
  if (!role) {
    await reply.status(403).send({ error: "No tienes acceso a este proyecto" });
    return;
  }
  request.projectRole = role;
}

/** Requiere rol owner o editor (bloquea a los viewers de mutar el proyecto). */
export async function requireProjectEditor(
  request: FastifyRequest<{ Params: ProjectParams }>,
  reply: FastifyReply
): Promise<void> {
  await requireProjectMember(request, reply);
  if (reply.sent) return;
  if (!canEdit(request.projectRole)) {
    await reply.status(403).send({ error: "Se requiere rol de editor u owner" });
  }
}

/** Requiere ser owner (gestión de miembros, borrar proyecto). */
export async function requireProjectOwner(
  request: FastifyRequest<{ Params: ProjectParams }>,
  reply: FastifyReply
): Promise<void> {
  await requireProjectMember(request, reply);
  if (reply.sent) return;
  if (!canManageMembers(request.projectRole)) {
    await reply.status(403).send({ error: "Se requiere rol de owner" });
  }
}
