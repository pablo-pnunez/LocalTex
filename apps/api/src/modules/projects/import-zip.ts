import AdmZip from "adm-zip";
import { prisma } from "@localtex/db";
import { isSafeProjectPath, type CompileEngine, type Project } from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import { storage, storageKeyForProjectFile } from "../../storage/index.js";
import { seedYjsDocument } from "../files/yjs-sync.js";
import { inferFileType } from "../files/service.js";
import { assertProjectSlot, assertStorage, withOwnerLock } from "../quotas/service.js";

const IGNORED_ENTRY_PATTERNS = [/^__MACOSX\//, /(^|\/)\.DS_Store$/, /(^|\/)\.git\//, /(^|\/)\.keep$/];

function toProject(p: {
  id: string;
  name: string;
  ownerId: string;
  compileEngine: CompileEngine;
  createdAt: Date;
  updatedAt: Date;
}): Project {
  return {
    id: p.id,
    name: p.name,
    ownerId: p.ownerId,
    compileEngine: p.compileEngine,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString()
  };
}

interface ImportEntry {
  path: string;
  entry: AdmZip.IZipEntry;
}

/** Hay ZIP hechos en Windows con barras invertidas, o con rutas que empiezan por "/" o "./". */
const normalizeEntryName = (name: string) => name.replace(/\\/g, "/").replace(/^(\.?\/)+/, "");

/**
 * Crea un proyecto a partir de un .zip (p.ej. exportado de Overleaf u otro
 * editor): cada entrada se convierte en un ProjectFile, con el mismo id de
 * fichero que decide su storageKey — así que, a diferencia de un import
 * "plano", no hace falta preservar rutas físicas en disco, solo en BD.
 */
export async function createProjectFromZip(userId: string, name: string, zipBuffer: Buffer): Promise<Project> {
  let zip: AdmZip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    throw new AppError("El fichero no es un ZIP válido", 400);
  }

  const seenPaths = new Set<string>();
  const entries: ImportEntry[] = [];
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const path = normalizeEntryName(entry.entryName);
    if (IGNORED_ENTRY_PATTERNS.some((p) => p.test(path))) continue;
    if (!isSafeProjectPath(path)) throw new AppError(`El ZIP contiene una ruta no válida: "${entry.entryName}"`, 400);
    if (seenPaths.has(path)) continue; // el zip trae rutas duplicadas: nos quedamos con la primera
    seenPaths.add(path);
    entries.push({ path, entry });
  }

  if (entries.length === 0) throw new AppError("El ZIP no contiene ningún fichero utilizable", 400);

  // Se descomprime de una en una (sin acumular en memoria) para saber cuánto ocupará.
  const totalBytes = entries.reduce((total, e) => total + e.entry.getData().byteLength, 0);

  return withOwnerLock(userId, async () => {
    await assertProjectSlot(userId);
    await assertStorage(userId, totalBytes);
    return importEntries(userId, name, entries);
  });
}

async function importEntries(userId: string, name: string, entries: ImportEntry[]): Promise<Project> {
  const project = await prisma.project.create({
    data: { name, ownerId: userId, members: { create: { userId, role: "owner", status: "active" } } }
  });

  // Fichero principal: preferimos un "main.tex" (a cualquier profundidad); si no hay, el primer .tex del zip.
  const texPaths = entries.map((e) => e.path).filter((p) => /\.tex$/i.test(p));
  const mainPath = texPaths.find((p) => /(^|\/)main\.tex$/i.test(p)) ?? texPaths[0];

  for (const { path, entry } of entries) {
    const content = entry.getData();
    const type = inferFileType(path);
    const isMainFile = path === mainPath;

    const file = await prisma.projectFile.create({
      data: { projectId: project.id, path, type, isMainFile, storageKey: "", sizeBytes: content.byteLength }
    });

    const storageKey = storageKeyForProjectFile(project.id, file.id);
    await storage.saveFile(storageKey, content);
    await prisma.projectFile.update({ where: { id: file.id }, data: { storageKey } });

    if (type === "tex" || type === "bib") {
      await seedYjsDocument(project.id, file.id, content.toString("utf-8"));
    }
  }

  return toProject(project);
}
