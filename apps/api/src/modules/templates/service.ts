import { prisma } from "@localtex/db";
import type { Template } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { storage, storageKeyForProjectFile } from "../../storage/index.js";
import { seedYjsDocument } from "../files/yjs-sync.js";
import { readTemplateFile, readTemplateManifest } from "./reader.js";

export class TemplateError extends AppError {
  constructor(message: string, statusCode: 400 | 404 = 404) {
    super(message, statusCode);
  }
}

function toTemplate(t: {
  id: string;
  name: string;
  description: string;
  category: Template["category"];
  thumbnailUrl: string | null;
}): Template {
  return { id: t.id, name: t.name, description: t.description, category: t.category, thumbnailUrl: t.thumbnailUrl };
}

export async function listTemplates(): Promise<Template[]> {
  const templates = await prisma.template.findMany({ orderBy: { name: "asc" } });
  return templates.map(toTemplate);
}

export async function getTemplate(id: string): Promise<Template> {
  const template = await prisma.template.findUnique({ where: { id } });
  if (!template) throw new TemplateError("Plantilla no encontrada");
  return toTemplate(template);
}

/** Lo que ocupará un proyecto creado desde la plantilla. */
export async function templateSizeBytes(templateId: string): Promise<number> {
  const template = await prisma.template.findUnique({ where: { id: templateId } });
  if (!template) throw new TemplateError("Plantilla no encontrada");

  const manifest = await readTemplateManifest(template.storageKey);
  const contents = await Promise.all(manifest.files.map((f) => readTemplateFile(template.storageKey, f.path)));
  return contents.reduce((total, content) => total + Buffer.byteLength(content), 0);
}

/** Copia los ficheros de la plantilla (packages/templates/<slug>/) al nuevo proyecto ya creado. */
export async function instantiateTemplate(projectId: string, templateId: string): Promise<void> {
  const template = await prisma.template.findUnique({ where: { id: templateId } });
  if (!template) throw new TemplateError("Plantilla no encontrada");

  const manifest = await readTemplateManifest(template.storageKey);

  for (const entry of manifest.files) {
    const content = await readTemplateFile(template.storageKey, entry.path);
    const isMainFile = entry.path === manifest.mainFile;

    const file = await prisma.projectFile.create({
      data: {
        projectId,
        path: entry.path,
        type: entry.type,
        isMainFile,
        storageKey: "",
        sizeBytes: Buffer.byteLength(content)
      }
    });

    const storageKey = storageKeyForProjectFile(projectId, file.id);
    await storage.saveFile(storageKey, content);
    await prisma.projectFile.update({ where: { id: file.id }, data: { storageKey } });
    await seedYjsDocument(projectId, file.id, content);
  }
}
