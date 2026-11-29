import type { FastifyInstance } from "fastify";
import { createTrackedChangeRequestSchema } from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectEditor, requireProjectMember, loadRole } from "../../plugins/project-access.js";
import { AppError } from "../../errors.js";
import * as trackedChanges from "./service.js";

/** Para las rutas /tracked-changes/:id (no anidadas bajo /projects/:id): carga el cambio y comprueba rol de editor. */
async function requireTrackedChangeEditorAccess(id: string, userId: string) {
  const change = await trackedChanges.getTrackedChangeForAccessCheck(id);
  const role = await loadRole(change.projectId, userId);
  if (!role) throw new AppError("No tienes acceso a este proyecto", 403);
  if (role === "viewer") throw new AppError("Se requiere rol de editor u owner", 403);
  return change;
}

export async function trackedChangeRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get(
    "/projects/:id/files/:fileId/tracked-changes",
    { preHandler: requireProjectMember },
    async (req: any) => trackedChanges.listTrackedChanges(req.params.id, req.params.fileId)
  );

  app.post("/projects/:id/files/:fileId/tracked-changes", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const body = createTrackedChangeRequestSchema.parse(req.body);
    const change = await trackedChanges.createTrackedChange(req.params.id, req.params.fileId, req.userId, body);
    return reply.status(201).send(change);
  });

  // Aceptar/rechazar: el propio cliente ya ha aplicado (o no) el cambio real
  // sobre su Y.Doc en vivo antes de llamar aquí — esto solo registra el
  // resultado final (ver el comentario en schema.prisma).
  app.post("/tracked-changes/:id/accept", async (req: any) => {
    const change = await requireTrackedChangeEditorAccess(req.params.id, req.userId);
    return trackedChanges.resolveTrackedChange(change.id, req.userId, "accepted");
  });

  app.post("/tracked-changes/:id/reject", async (req: any) => {
    const change = await requireTrackedChangeEditorAccess(req.params.id, req.userId);
    return trackedChanges.resolveTrackedChange(change.id, req.userId, "rejected");
  });
}
