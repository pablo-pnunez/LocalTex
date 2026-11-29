import { join } from "node:path";
import { isSafeProjectPath } from "@localtex/shared-types";
import { mkdir, rm, chmod, writeFile } from "node:fs/promises";
import { prisma } from "@localtex/db";
import { AppError } from "../../errors.js";
import { storage } from "../../storage/index.js";
import { env } from "../../env.js";
import { readYjsDocumentText } from "../files/yjs-sync.js";

/**
 * Copia el estado actual de los ficheros del proyecto a un directorio
 * efímero en el volumen compartido con apps/compiler, identificado por el id
 * del CompileJob. El compiler nunca toca el storage permanente ni la BD
 * directamente (aislamiento de red).
 *
 * Para ficheros de texto (.tex/.bib) que ya se han abierto en el editor
 * colaborativo, la fuente de verdad es el Y.Doc en vivo (yjs_documents), no
 * el StorageAdapter — este último solo tiene el contenido "sembrado" en el
 * momento de crear el fichero. El resto de tipos (imágenes, etc.) siempre
 * viene del StorageAdapter.
 */
export async function materializeWorkspace(
  projectId: string,
  jobId: string,
  mainFileId?: string
): Promise<{ workspacePath: string; mainFilePath: string }> {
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

  const workspacePath = workspaceDir(jobId);
  await mkdir(workspacePath, { recursive: true });

  await Promise.all(
    files.map(async (f) => {
      const destPath = join(workspacePath, f.path);
      const liveText = f.type === "tex" || f.type === "bib" ? await readYjsDocumentText(f.id) : null;

      if (liveText !== null) {
        await mkdir(join(destPath, ".."), { recursive: true });
        await writeFile(destPath, liveText, "utf-8");
      } else {
        await storage.copyTo(f.storageKey, destPath);
      }
    })
  );

  // apps/api corre como root; apps/compiler corre como usuario no-root
  // (uid 10001) en un contenedor distinto y necesita poder crear out/ y
  // escribir el PDF/log en este directorio compartido. Se abre al final: antes,
  // el compilador podría colocar enlaces simbólicos que la API seguiría.
  await chmod(workspacePath, 0o777);

  return { workspacePath, mainFilePath: mainFile.path };
}

export function workspaceDir(jobId: string): string {
  return join(env.WORKSPACES_PATH, jobId);
}

export async function cleanupWorkspace(jobId: string): Promise<void> {
  await rm(workspaceDir(jobId), { recursive: true, force: true });
}
