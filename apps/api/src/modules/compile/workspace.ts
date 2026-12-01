import { join } from "node:path";
import { isSafeProjectPath, type CompileEngine } from "@localtex/shared-types";
import { mkdir, rm, chmod, writeFile } from "node:fs/promises";
import { prisma } from "@localtex/db";
import { AppError } from "../../errors.js";
import { storage } from "../../storage/index.js";
import { env } from "../../env.js";
import { readYjsDocumentText } from "../files/yjs-sync.js";
import { restoreAuxCache } from "./aux-cache.js";

export interface ProjectSnapshot {
  projectId: string;
  mainFilePath: string;
  files: {
    path: string;
    storageKey: string;
    sizeBytes: number;
    updatedAt: Date;
    /** Contenido del editor colaborativo; null si manda el StorageAdapter. */
    liveText: string | null;
  }[];
}

/**
 * Estado actual de los ficheros del proyecto, con el que se compila.
 *
 * Para ficheros de texto (.tex/.bib) que ya se han abierto en el editor
 * colaborativo, la fuente de verdad es el Y.Doc en vivo (yjs_documents), no
 * el StorageAdapter — este último solo tiene el contenido "sembrado" en el
 * momento de crear el fichero. El resto de tipos (imágenes, etc.) siempre
 * viene del StorageAdapter.
 */
export async function readProjectSnapshot(projectId: string, mainFileId?: string): Promise<ProjectSnapshot> {
  const files = await prisma.projectFile.findMany({ where: { projectId } });
  if (files.length === 0) throw new AppError("El proyecto no tiene ficheros que compilar", 400);

  const mainFile = mainFileId ? files.find((f) => f.id === mainFileId) : files.find((f) => f.isMainFile);
  if (!mainFile) {
    throw new AppError(
      mainFileId ? "El fichero principal indicado no existe en este proyecto" : "El proyecto no tiene un fichero principal (.tex) marcado",
      400
    );
  }

  // Por si quedan en la base de datos rutas anteriores a la validación.
  const unsafe = files.find((f) => !isSafeProjectPath(f.path));
  if (unsafe) throw new AppError(`El fichero "${unsafe.path}" tiene una ruta no válida: renómbralo o bórralo`, 400);

  return {
    projectId,
    mainFilePath: mainFile.path,
    files: await Promise.all(
      files.map(async ({ id, type, path, storageKey, sizeBytes, updatedAt }) => ({
        path,
        storageKey,
        sizeBytes,
        updatedAt,
        liveText: type === "tex" || type === "bib" ? await readYjsDocumentText(id) : null
      }))
    )
  };
}

/**
 * Copia los ficheros a un directorio efímero en el volumen compartido con
 * apps/compiler, identificado por el id del CompileJob. El compiler nunca toca
 * el storage permanente ni la BD directamente (aislamiento de red).
 *
 * Con `auxEngine` se añaden en out/ los auxiliares de la última compilación
 * correcta con ese motor (`reusesAux` indica si los había).
 */
export async function materializeWorkspace(
  { projectId, mainFilePath, files }: ProjectSnapshot,
  jobId: string,
  auxEngine?: CompileEngine
): Promise<{ workspacePath: string; reusesAux: boolean }> {
  const workspacePath = workspaceDir(jobId);
  await mkdir(workspacePath, { recursive: true });

  await Promise.all(
    files.map(async (f) => {
      const destPath = join(workspacePath, f.path);

      if (f.liveText !== null) {
        await mkdir(join(destPath, ".."), { recursive: true });
        await writeFile(destPath, f.liveText, "utf-8");
      } else {
        await storage.copyTo(f.storageKey, destPath);
      }
    })
  );

  // Un proyecto con su propia carpeta out/ manda sobre la caché.
  const hasOwnOutDir = files.some((f) => f.path === "out" || f.path.startsWith("out/"));
  const reusesAux =
    !!auxEngine && !hasOwnOutDir && (await restoreAuxCache(workspacePath, projectId, auxEngine, mainFilePath));

  // apps/api corre como root; apps/compiler corre como usuario no-root
  // (uid 10001) en un contenedor distinto y necesita poder crear out/ y
  // escribir el PDF/log en este directorio compartido. Se abre al final: antes,
  // el compilador podría colocar enlaces simbólicos que la API seguiría.
  await chmod(workspacePath, 0o777);

  return { workspacePath, reusesAux };
}

export function workspaceDir(jobId: string): string {
  return join(env.WORKSPACES_PATH, jobId);
}

export async function cleanupWorkspace(jobId: string): Promise<void> {
  await rm(workspaceDir(jobId), { recursive: true, force: true });
}
