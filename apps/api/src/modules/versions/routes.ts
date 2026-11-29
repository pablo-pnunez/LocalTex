import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@localtex/db";
import { canEdit, createVersionRequestSchema } from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectEditor, requireProjectMember, loadRole } from "../../plugins/project-access.js";
import { AppError } from "../../errors.js";
import * as versions from "./service.js";

async function requireVersionAccess(versionId: string, userId: string) {
  const version = await prisma.version.findUnique({ where: { id: versionId }, select: { projectId: true } });
  if (!version) throw new AppError("Versión no encontrada", 404);
  const role = await loadRole(version.projectId, userId);
  if (!role) throw new AppError("No tienes acceso a esta versión", 403);
  return { projectId: version.projectId, role };
}

export async function versionRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get(
    "/projects/:id/versions",
    { preHandler: requireProjectMember },
    async (req: any) => versions.listVersions(req.params.id, req.query?.fileId)
  );

  app.post("/projects/:id/versions", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const body = createVersionRequestSchema.parse(req.body);
    const version = await versions.createVersion(req.params.id, req.userId, { ...body, kind: "manual" });
    return reply.status(201).send(version);
  });

  app.get("/versions/:id", async (req: any) => {
    await requireVersionAccess(req.params.id, req.userId);
    return versions.getVersion(req.params.id);
  });

  const diffQuerySchema = z.object({ from: z.string().uuid(), to: z.string().uuid() });

  app.get("/versions/diff", async (req: any) => {
    const { from, to } = diffQuerySchema.parse(req.query);
    await requireVersionAccess(from, req.userId);
    await requireVersionAccess(to, req.userId);
    return versions.diffVersions(from, to);
  });

  app.post("/versions/:id/restore", async (req: any) => {
    const { projectId, role } = await requireVersionAccess(req.params.id, req.userId);
    if (!canEdit(role)) throw new AppError("Se requiere rol de editor u owner", 403);
    return versions.restoreVersion(projectId, req.params.id, req.userId);
  });
}
