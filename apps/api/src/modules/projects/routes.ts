import type { FastifyInstance } from "fastify";
import {
  createInvitationRequestSchema,
  createProjectRequestSchema,
  updateProjectRequestSchema
} from "@localtex/shared-types";
import { z } from "zod";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectEditor, requireProjectMember, requireProjectOwner } from "../../plugins/project-access.js";
import { AppError } from "../../errors.js";
import * as projects from "./service.js";
import { createProjectFromZip } from "./import-zip.js";
import * as files from "../files/service.js";
import AdmZip from "adm-zip";

export async function projectRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get("/projects", async (req) => projects.listProjectsForUser(req.userId));

  app.post("/projects", async (req, reply) => {
    const body = createProjectRequestSchema.parse(req.body);
    const project = await projects.createProject(req.userId, body);
    return reply.status(201).send(project);
  });

  app.post("/projects/from-zip", async (req: any, reply) => {
    const data = await req.file();
    if (!data) throw new AppError("No se recibió ningún fichero ZIP", 400);

    const nameField = data.fields?.name;
    const nameValue =
      nameField && !Array.isArray(nameField) && nameField.type === "field" ? String(nameField.value).trim() : "";
    const name = nameValue || data.filename.replace(/\.zip$/i, "");
    const buffer = await data.toBuffer();

    const project = await createProjectFromZip(req.userId, name, buffer);
    return reply.status(201).send(project);
  });

  app.get("/projects/:id", { preHandler: requireProjectMember }, async (req: any) =>
    projects.getProject(req.params.id)
  );

  // Descarga el proyecto entero como .zip (mismas rutas relativas que en el árbol de ficheros).
  app.get("/projects/:id/download-zip", { preHandler: requireProjectMember }, async (req: any, reply) => {
    const zip = new AdmZip();
    for (const file of await files.listFiles(req.params.id)) {
      // Los .keep son marcadores de carpeta vacía: se exportan como entrada de directorio.
      if (file.path.endsWith("/.keep")) {
        zip.addFile(file.path.slice(0, -".keep".length), Buffer.alloc(0));
        continue;
      }
      zip.addFile(file.path, await files.getFileContent(req.params.id, file.id));
    }
    reply.header("Content-Type", "application/zip");
    return reply.send(zip.toBuffer());
  });

  app.patch("/projects/:id", { preHandler: requireProjectEditor }, async (req: any) => {
    const body = updateProjectRequestSchema.parse(req.body);
    if (body.name === undefined && body.compileEngine === undefined) return projects.getProject(req.params.id);
    return projects.updateProject(req.params.id, body);
  });

  app.delete("/projects/:id", { preHandler: requireProjectOwner }, async (req: any, reply) => {
    await projects.deleteProject(req.params.id);
    return reply.status(204).send();
  });

  app.get("/projects/:id/members", { preHandler: requireProjectMember }, async (req: any) =>
    projects.listMembers(req.params.id)
  );

  app.post("/projects/:id/invitations", { preHandler: requireProjectOwner }, async (req: any, reply) => {
    const body = createInvitationRequestSchema.parse(req.body);
    const invitation = await projects.createInvitation(req.params.id, body);
    return reply.status(201).send(invitation);
  });

  const memberParamsSchema = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
  const updateRoleBodySchema = z.object({ role: z.enum(["editor", "viewer"]) });

  app.patch("/projects/:id/members/:userId", { preHandler: requireProjectOwner }, async (req: any, reply) => {
    const { userId } = memberParamsSchema.parse(req.params);
    const { role } = updateRoleBodySchema.parse(req.body);
    await projects.updateMemberRole(req.params.id, userId, role);
    return reply.status(204).send();
  });

  app.delete("/projects/:id/members/:userId", { preHandler: requireProjectOwner }, async (req: any, reply) => {
    const { userId } = memberParamsSchema.parse(req.params);
    await projects.removeMember(req.params.id, userId);
    return reply.status(204).send();
  });

  app.post("/invitations/:token/accept", { preHandler: authenticate }, async (req: any) => {
    const { token } = z.object({ token: z.string() }).parse(req.params);
    return projects.acceptInvitation(token, req.userId);
  });
}
