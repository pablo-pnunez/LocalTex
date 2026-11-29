import { diff_match_patch } from "diff-match-patch";
import { prisma } from "@localtex/db";
import type { Version, VersionDiff } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { storage, storageKeyForVersionSnapshot } from "../../storage/index.js";
import { deleteStoredFiles } from "../../storage/cleanup.js";
import { readYjsDocumentText } from "../files/yjs-sync.js";
import { seedYjsDocument } from "../files/yjs-sync.js";
import { assertStorage, withProjectOwnerLock } from "../quotas/service.js";

export class VersionError extends AppError {
  constructor(message: string, statusCode: 400 | 404 = 404) {
    super(message, statusCode);
  }
}

function toVersion(v: {
  id: string;
  projectId: string;
  fileId: string;
  label: string | null;
  kind: "auto" | "manual";
  createdById: string | null;
  createdBy: { name: string } | null;
  createdAt: Date;
}): Version {
  return {
    id: v.id,
    projectId: v.projectId,
    fileId: v.fileId,
    label: v.label,
    kind: v.kind,
    createdById: v.createdById,
    createdByName: v.createdBy?.name ?? null,
    createdAt: v.createdAt.toISOString()
  };
}

/** Contenido "actual" de un fichero para snapshot: Yjs si ya se abrió colaborativamente, si no el storage plano. */
async function getCurrentText(projectId: string, fileId: string): Promise<string> {
  const live = await readYjsDocumentText(fileId);
  if (live !== null) return live;

  const file = await prisma.projectFile.findFirst({ where: { id: fileId, projectId } });
  if (!file) throw new VersionError("Fichero no encontrado", 404);
  return (await storage.getFile(file.storageKey)).toString("utf-8");
}

export async function listVersions(projectId: string, fileId?: string): Promise<Version[]> {
  const versions = await prisma.version.findMany({
    where: { projectId, ...(fileId ? { fileId } : {}) },
    include: { createdBy: true },
    orderBy: { createdAt: "desc" }
  });
  return versions.map(toVersion);
}

export async function createVersion(
  projectId: string,
  userId: string | null,
  input: { fileId: string; label?: string; kind?: "auto" | "manual" }
): Promise<Version> {
  const text = await getCurrentText(projectId, input.fileId);

  const version = await prisma.version.create({
    data: {
      projectId,
      fileId: input.fileId,
      label: input.label ?? null,
      kind: input.kind ?? "manual",
      storageKey: "",
      createdById: userId
    },
    include: { createdBy: true }
  });

  const storageKey = storageKeyForVersionSnapshot(version.id);
  await storage.saveFile(storageKey, text);
  const updated = await prisma.version
    .update({ where: { id: version.id }, data: { storageKey }, include: { createdBy: true } })
    .catch(async (err) => {
      // P2025: el fichero o el proyecto se borraron mientras se guardaba el snapshot.
      if ((err as { code?: string }).code === "P2025") await deleteStoredFiles([storageKey]);
      throw err;
    });

  return toVersion(updated);
}

async function getVersionOrThrow(id: string) {
  const version = await prisma.version.findUnique({ where: { id } });
  if (!version) throw new VersionError("Versión no encontrada");
  return version;
}

export async function getVersion(id: string): Promise<Version> {
  const version = await prisma.version.findUnique({ where: { id }, include: { createdBy: true } });
  if (!version) throw new VersionError("Versión no encontrada");
  return toVersion(version);
}

export async function diffVersions(fromId: string, toId: string): Promise<VersionDiff> {
  const [from, to] = await Promise.all([getVersionOrThrow(fromId), getVersionOrThrow(toId)]);
  if (from.fileId !== to.fileId) {
    throw new VersionError("Solo se puede comparar versiones del mismo fichero", 400);
  }

  const [fromText, toText] = await Promise.all([
    storage.getFile(from.storageKey).then((b) => b.toString("utf-8")),
    storage.getFile(to.storageKey).then((b) => b.toString("utf-8"))
  ]);

  const dmp = new diff_match_patch();
  const diffs = dmp.diff_main(fromText, toText);
  dmp.diff_cleanupSemantic(diffs);

  return {
    fromVersionId: fromId,
    toVersionId: toId,
    ops: diffs.map(([op, text]) => [op as -1 | 0 | 1, text])
  };
}

/**
 * Restaurar es no-destructivo: no borra versiones futuras ni el historial,
 * solo aplica el contenido de la versión elegida como contenido actual y dicho
 * cambio queda registrado como una nueva versión automática ("restore point").
 */
export async function restoreVersion(projectId: string, versionId: string, userId: string): Promise<Version> {
  const version = await getVersionOrThrow(versionId);
  if (version.projectId !== projectId) throw new VersionError("La versión no pertenece a este proyecto", 400);

  const text = (await storage.getFile(version.storageKey)).toString("utf-8");
  const file = await prisma.projectFile.findFirst({ where: { id: version.fileId, projectId } });
  if (!file) throw new VersionError("El fichero de esta versión ya no existe", 404);

  await withProjectOwnerLock(projectId, async (ownerId) => {
    const sizeBytes = Buffer.byteLength(text);
    await assertStorage(ownerId, sizeBytes - file.sizeBytes);
    await storage.saveFile(file.storageKey, text);
    await seedYjsDocument(projectId, file.id, text);
    await prisma.projectFile.update({ where: { id: file.id }, data: { sizeBytes } });
  });

  return createVersion(projectId, userId, {
    fileId: file.id,
    label: `Restaurado desde "${version.label ?? version.createdAt.toISOString()}"`,
    kind: "manual"
  });
}
