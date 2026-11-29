import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createCommentRequestSchema } from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectMember } from "../../plugins/project-access.js";
import { loadRole } from "../../plugins/project-access.js";
import { AppError } from "../../errors.js";
import * as comments from "./service.js";

/** Para las rutas /comments/:id (no anidadas bajo /projects/:id): carga el comentario y comprueba membresía. */
async function requireCommentAccess(commentId: string, userId: string) {
  const comment = await comments.getCommentForAccessCheck(commentId);
  const role = await loadRole(comment.projectId, userId);
  if (!role) throw new AppError("No tienes acceso a este comentario", 403);
  return { comment, role };
}

export async function commentRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get(
    "/projects/:id/files/:fileId/comments",
    { preHandler: requireProjectMember },
    async (req: any) => comments.listComments(req.params.id, req.params.fileId)
  );

  app.post("/projects/:id/files/:fileId/comments", { preHandler: requireProjectMember }, async (req: any, reply) => {
    const body = createCommentRequestSchema.parse(req.body);
    const comment = await comments.createComment(req.params.id, req.params.fileId, req.userId, body);
    return reply.status(201).send(comment);
  });

  const resolveBodySchema = z.object({ resolved: z.boolean() });

  app.patch("/comments/:id", async (req: any) => {
    const { comment } = await requireCommentAccess(req.params.id, req.userId);
    const { resolved } = resolveBodySchema.parse(req.body);
    return comments.setResolved(comment.id, resolved);
  });

  app.delete("/comments/:id", async (req: any, reply) => {
    const { comment, role } = await requireCommentAccess(req.params.id, req.userId);
    if (comment.authorId !== req.userId && role !== "owner") {
      return reply.status(403).send({ error: "Solo el autor o el owner del proyecto pueden borrar el comentario" });
    }
    await comments.deleteComment(comment.id);
    return reply.status(204).send();
  });

  const replyBodySchema = z.object({ content: z.string().min(1).max(5000) });

  app.post("/comments/:id/replies", async (req: any, reply) => {
    const { comment } = await requireCommentAccess(req.params.id, req.userId);
    const { content } = replyBodySchema.parse(req.body);
    const updated = await comments.addReply(comment.id, req.userId, content);
    return reply.status(201).send(updated);
  });
}
