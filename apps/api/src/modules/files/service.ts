import { prisma } from "@localtex/db";
import type { CreateFileRequest, FileType, ProjectFile, UpdateFileRequest } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { storage, storageKeyForProjectFile, storageKeyForVersionSnapshot } from "../../storage/index.js";
import { deleteStoredFiles } from "../../storage/cleanup.js";
import { normalizeLineEndings, readYjsDocumentText, seedYjsDocument } from "./yjs-sync.js";
import { assertStorage, withProjectOwnerLock } from "../quotas/service.js";

export class FileError extends AppError {
  constructor(message: string, statusCode: 400 | 404 | 409 = 400) {
    super(message, statusCode);
  }
}

/** Infiere el FileType a partir de la extensión — usado tanto en la subida suelta como en la importación de ZIP (ver import-zip.ts). */
export function inferFileType(path: string): FileType {
  if (/\.tex$/i.test(path)) return "tex";
  if (/\.bib$/i.test(path)) return "bib";
  if (/\.(png|jpe?g|gif|svg|eps)$/i.test(path)) return "image";
  if (/\.pdf$/i.test(path)) return "pdf";
  return "other";
}

function toProjectFile(f: {
  id: string;
  projectId: string;
  path: string;
  type: FileType;
  isMainFile: boolean;
  sizeBytes: number;
  updatedAt: Date;
}): ProjectFile {
  return {
    id: f.id,
    projectId: f.projectId,
    path: f.path,
    type: f.type,
    isMainFile: f.isMainFile,
    sizeBytes: f.sizeBytes,
    updatedAt: f.updatedAt.toISOString()
  };
}

export async function listFiles(projectId: string): Promise<ProjectFile[]> {
  const files = await prisma.projectFile.findMany({ where: { projectId }, orderBy: { path: "asc" } });
  return files.map(toProjectFile);
}

export async function getFileMeta(projectId: string, fileId: string) {
  const file = await prisma.projectFile.findFirst({ where: { id: fileId, projectId } });
  if (!file) throw new FileError("Fichero no encontrado", 404);
  return file;
}

/**
 * Contenido ACTUAL del fichero. Para .tex/.bib la fuente de verdad es el Y.Doc
 * colaborativo (lo que se edita en vivo); el fichero del StorageAdapter es solo
 * el contenido inicial/importado y no se actualiza al teclear. Igual que hace
 * la compilación (ver compile/workspace.ts).
 */
export async function getFileContent(projectId: string, fileId: string): Promise<Buffer> {
  const meta = await getFileMeta(projectId, fileId);
  if (meta.type === "tex" || meta.type === "bib") {
    const liveText = await readYjsDocumentText(fileId);
    if (liveText !== null) return Buffer.from(liveText, "utf-8");
  }
  return storage.getFile(storageKeyForProjectFile(projectId, fileId));
}

export async function createFile(projectId: string, input: CreateFileRequest): Promise<ProjectFile> {
  return withProjectOwnerLock(projectId, (ownerId) => createFileLocked(ownerId, projectId, input));
}

async function createFileLocked(ownerId: string, projectId: string, input: CreateFileRequest): Promise<ProjectFile> {
  const existing = await prisma.projectFile.findUnique({
    where: { projectId_path: { projectId, path: input.path } }
  });
  if (existing) throw new FileError("Ya existe un fichero con esa ruta", 409);

  const isTextType = input.type === "tex" || input.type === "bib";
  const content = input.content ?? (isTextType ? "" : "");
  await assertStorage(ownerId, Buffer.byteLength(content));
  const hasMainFile = await prisma.projectFile.findFirst({ where: { projectId, isMainFile: true } });
  const isMainFile = !hasMainFile && input.type === "tex";

  const file = await prisma.projectFile.create({
    data: {
      projectId,
      path: input.path,
      type: input.type,
      isMainFile,
      storageKey: "", // se rellena tras conocer el id (ver abajo)
      sizeBytes: Buffer.byteLength(content)
    }
  });

  const storageKey = storageKeyForProjectFile(projectId, file.id);
  await storage.saveFile(storageKey, content);
  if (isTextType) await seedYjsDocument(projectId, file.id, content);
  const updated = await prisma.projectFile.update({ where: { id: file.id }, data: { storageKey } });

  return toProjectFile(updated);
}

/** Texto de una subida, o null si no es UTF-8 válido (abrirlo en el editor lo estropearía). */
function decodeUtf8(content: Buffer): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    return null;
  }
}

export async function createFileFromUpload(
  projectId: string,
  path: string,
  content: Buffer,
  overwrite = false
): Promise<ProjectFile> {
  // Un .tex/.bib en otra codificación (p.ej. Latin-1) se guarda tal cual, como "other".
  const inferredType = inferFileType(path);
  const text = inferredType === "tex" || inferredType === "bib" ? decodeUtf8(content) : null;
  const isText = text !== null;
  const type: FileType = !isText && (inferredType === "tex" || inferredType === "bib") ? "other" : inferredType;
  const data = isText ? Buffer.from(normalizeLineEndings(text)) : content;

  return withProjectOwnerLock(projectId, async (ownerId) => {
    const existing = await prisma.projectFile.findUnique({ where: { projectId_path: { projectId, path } } });
    if (existing && !overwrite) throw new FileError("Ya existe un fichero con esa ruta", 409);
    if (existing && (existing.type === "tex" || existing.type === "bib")) {
      return updateFileLocked(ownerId, projectId, existing.id, { content: data.toString("utf8") });
    }
    await assertStorage(ownerId, data.byteLength - (existing?.sizeBytes ?? 0));
    return writeUpload(projectId, path, type, data, existing);
  });
}

async function writeUpload(
  projectId: string,
  path: string,
  type: FileType,
  content: Buffer,
  existing: { id: string; storageKey: string } | null
): Promise<ProjectFile> {
  // Los .tex/.bib se editan sobre su Y.Doc: sin sembrarlo se abrirían vacíos.
  const isText = type === "tex" || type === "bib";

  if (existing) {
    await storage.saveFile(existing.storageKey, content);
    if (isText) await seedYjsDocument(projectId, existing.id, content.toString("utf8"));
    const replaced = await prisma.projectFile.update({
      where: { id: existing.id },
      // El tipo puede cambiar: un .tex subido antes como "other" pasa a ser editable.
      data: { type, sizeBytes: content.byteLength }
    });
    return toProjectFile(replaced);
  }

  const file = await prisma.projectFile.create({
    data: { projectId, path, type, isMainFile: false, storageKey: "", sizeBytes: content.byteLength }
  });

  const storageKey = storageKeyForProjectFile(projectId, file.id);
  await storage.saveFile(storageKey, content);
  if (isText) await seedYjsDocument(projectId, file.id, content.toString("utf8"));
  const updated = await prisma.projectFile.update({ where: { id: file.id }, data: { storageKey } });

  return toProjectFile(updated);
}

export async function updateFile(projectId: string, fileId: string, input: UpdateFileRequest): Promise<ProjectFile> {
  return withProjectOwnerLock(projectId, (ownerId) => updateFileLocked(ownerId, projectId, fileId, input));
}

async function updateFileLocked(
  ownerId: string,
  projectId: string,
  fileId: string,
  input: UpdateFileRequest
): Promise<ProjectFile> {
  const file = await getFileMeta(projectId, fileId);
  // Antes de tocar nada: si no cabe, la petición entera se rechaza.
  if (input.content !== undefined) await assertStorage(ownerId, Buffer.byteLength(input.content) - file.sizeBytes);

  if (input.path && input.path !== file.path) {
    const clash = await prisma.projectFile.findUnique({
      where: { projectId_path: { projectId, path: input.path } }
    });
    if (clash) throw new FileError("Ya existe un fichero con esa ruta", 409);
  }

  if (input.isMainFile) {
    // Solo puede haber un fichero principal por proyecto.
    await prisma.projectFile.updateMany({
      where: { projectId, isMainFile: true, NOT: { id: fileId } },
      data: { isMainFile: false }
    });
  }

  let sizeBytes = file.sizeBytes;
  if (input.content !== undefined) {
    await storage.saveFile(file.storageKey, input.content);
    sizeBytes = Buffer.byteLength(input.content);
    if (file.type === "tex" || file.type === "bib") {
      // Nota: esto no empuja el cambio a una sesión Yjs ya abierta en vivo en
      // apps/collab — un colaborador con el fichero abierto lo verá al reconectar.
      await seedYjsDocument(projectId, fileId, input.content);
    }
  }

  const updated = await prisma.projectFile.update({
    where: { id: fileId },
    data: {
      path: input.path,
      isMainFile: input.isMainFile,
      sizeBytes
    }
  });

  return toProjectFile(updated);
}

/**
 * Borra filas de ficheros y, después, su contenido y los snapshots de sus
 * versiones. Las claves se leen antes: la cascada elimina las filas de Version.
 */
async function deleteFilesAndContent(projectId: string, fileIds: string[]): Promise<void> {
  const files = await prisma.projectFile.findMany({
    where: { id: { in: fileIds }, projectId },
    select: { id: true, storageKey: true, versions: { select: { id: true, storageKey: true } } }
  });

  await prisma.projectFile.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });

  // Además de la clave guardada, la canónica: cubre filas a medio crear (storageKey "").
  await deleteStoredFiles(
    files.flatMap((f) => [
      f.storageKey,
      storageKeyForProjectFile(projectId, f.id),
      ...f.versions.flatMap((v) => [v.storageKey, storageKeyForVersionSnapshot(v.id)])
    ])
  );
}

export async function deleteFile(projectId: string, fileId: string): Promise<void> {
  await getFileMeta(projectId, fileId);
  await deleteFilesAndContent(projectId, [fileId]);
}

/**
 * Prisma no escapa `_` ni `%` en `startsWith` (actúan como comodines de LIKE:
 * "a_b/" también encontraría "axb/"), así que se vuelve a filtrar aquí.
 */
async function findFilesByPrefix(projectId: string, prefix: string) {
  const candidates = await prisma.projectFile.findMany({ where: { projectId, path: { startsWith: prefix } } });
  return candidates.filter((f) => f.path.startsWith(prefix));
}

/**
 * Las carpetas no son una entidad propia (ver comentario en lib/file-tree.ts
 * del frontend) — "renombrar/borrar una carpeta" es en realidad renombrar/
 * borrar todos los ficheros cuya ruta empieza por ese prefijo. Como
 * storageKey se basa en el id del fichero (no en su ruta), renombrar no
 * mueve nada físicamente, solo actualiza la columna `path`.
 */
export async function renameFolder(projectId: string, folderPath: string, newFolderPath: string): Promise<void> {
  const prefix = `${folderPath}/`;
  const affected = await findFilesByPrefix(projectId, prefix);
  if (affected.length === 0) throw new FileError("Carpeta no encontrada", 404);

  const newPrefix = `${newFolderPath}/`;
  const renamed = affected.map((f) => ({ id: f.id, newPath: `${newPrefix}${f.path.slice(prefix.length)}` }));

  for (const { newPath } of renamed) {
    const clash = await prisma.projectFile.findUnique({ where: { projectId_path: { projectId, path: newPath } } });
    if (clash) throw new FileError(`Ya existe un fichero en "${newPath}"`, 409);
  }

  await prisma.$transaction(renamed.map(({ id, newPath }) => prisma.projectFile.update({ where: { id }, data: { path: newPath } })));
}

export async function deleteFolder(projectId: string, folderPath: string): Promise<void> {
  const prefix = `${folderPath}/`;
  const affected = await findFilesByPrefix(projectId, prefix);
  if (affected.length === 0) throw new FileError("Carpeta no encontrada", 404);

  await deleteFilesAndContent(projectId, affected.map((f) => f.id));
}

/**
 * "Extrae" el contenido de una carpeta a su nivel superior y borra la propia
 * carpeta — útil, p.ej., cuando un ZIP importado envuelve todo su contenido
 * en una única carpeta de más. A diferencia de deleteFolder, no borra ningún
 * fichero: solo les quita ese segmento de la ruta.
 */
export async function unwrapFolder(projectId: string, folderPath: string): Promise<void> {
  const prefix = `${folderPath}/`;
  const affected = await findFilesByPrefix(projectId, prefix);
  if (affected.length === 0) throw new FileError("Carpeta no encontrada", 404);

  const lastSlash = folderPath.lastIndexOf("/");
  const parentPath = lastSlash === -1 ? "" : folderPath.slice(0, lastSlash);
  const newPrefix = parentPath ? `${parentPath}/` : "";

  const renamed = affected.map((f) => ({ id: f.id, newPath: `${newPrefix}${f.path.slice(prefix.length)}` }));

  for (const { newPath } of renamed) {
    if (!newPath) throw new FileError("No se puede extraer: un fichero quedaría sin nombre", 409);
    const clash = await prisma.projectFile.findUnique({ where: { projectId_path: { projectId, path: newPath } } });
    if (clash) throw new FileError(`Ya existe un fichero en "${newPath}"`, 409);
  }

  await prisma.$transaction(renamed.map(({ id, newPath }) => prisma.projectFile.update({ where: { id }, data: { path: newPath } })));
}
