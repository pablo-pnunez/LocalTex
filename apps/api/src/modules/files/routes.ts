import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createFileRequestSchema, projectPathSchema, updateFileRequestSchema } from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectEditor, requireProjectMember } from "../../plugins/project-access.js";
import * as files from "./service.js";

const CONTENT_TYPE_BY_FILE_TYPE: Record<string, string> = {
  tex: "text/plain; charset=utf-8",
  bib: "text/plain; charset=utf-8",
  image: "application/octet-stream",
  pdf: "application/pdf",
  other: "application/octet-stream"
};

// Mime real por extensión para los formatos de imagen que reconoce
// inferFileType() (ver import-zip.ts) — sin esto, el navegador no sabe
// interpretar el Blob descargado como imagen y <img> no renderiza nada.
const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml"
};

function contentTypeFor(fileType: string, path: string): string {
  if (fileType === "image") {
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    return IMAGE_MIME_BY_EXT[ext] ?? "application/octet-stream";
  }
  return CONTENT_TYPE_BY_FILE_TYPE[fileType] ?? "application/octet-stream";
}

export async function fileRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get("/projects/:id/files", { preHandler: requireProjectMember }, async (req: any) =>
    files.listFiles(req.params.id)
  );

  app.post("/projects/:id/files", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const body = createFileRequestSchema.parse(req.body);
    const file = await files.createFile(req.params.id, body);
    return reply.status(201).send(file);
  });

  app.put("/projects/:id/files/:fileId", { preHandler: requireProjectEditor }, async (req: any) => {
    const body = updateFileRequestSchema.parse(req.body);
    return files.updateFile(req.params.id, req.params.fileId, body);
  });

  app.delete("/projects/:id/files/:fileId", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    await files.deleteFile(req.params.id, req.params.fileId);
    return reply.status(204).send();
  });

  app.get("/projects/:id/files/:fileId/download", { preHandler: requireProjectMember }, async (req: any, reply) => {
    const meta = await files.getFileMeta(req.params.id, req.params.fileId);
    const content = await files.getFileContent(req.params.id, req.params.fileId);
    reply.header("Content-Type", contentTypeFor(meta.type, meta.path));
    return reply.send(content);
  });

  app.post("/projects/:id/files/upload", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const data = await req.file();
    if (!data) return reply.status(400).send({ error: "No se recibió ningún fichero" });

    const path = projectPathSchema.parse((req.query?.path as string | undefined) ?? data.filename);
    const buffer = await data.toBuffer();
    const file = await files.createFileFromUpload(req.params.id, path, buffer, req.query?.overwrite === "true");
    return reply.status(201).send(file);
  });

  const folderBodySchema = z.object({ path: projectPathSchema });
  const renameFolderBodySchema = z.object({ path: projectPathSchema, newPath: projectPathSchema });

  app.post("/projects/:id/folders/rename", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const { path, newPath } = renameFolderBodySchema.parse(req.body);
    await files.renameFolder(req.params.id, path, newPath);
    return reply.status(204).send();
  });

  app.post("/projects/:id/folders/delete", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const { path } = folderBodySchema.parse(req.body);
    await files.deleteFolder(req.params.id, path);
    return reply.status(204).send();
  });

  app.post("/projects/:id/folders/unwrap", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const { path } = folderBodySchema.parse(req.body);
    await files.unwrapFolder(req.params.id, path);
    return reply.status(204).send();
  });
}
