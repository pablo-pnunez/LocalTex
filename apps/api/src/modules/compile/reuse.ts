import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@localtex/db";
import type { CompileEngine } from "@localtex/shared-types";
import { storage } from "../../storage/index.js";
import { findActiveCompiles } from "./limits.js";
import type { ProjectSnapshot } from "./workspace.js";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * Resumen de todo lo que determina el PDF. El texto se compara por contenido
 * (deshacer un cambio no obliga a compilar); el resto de ficheros, por sus
 * datos en la BD, para no tener que leerlos. Incluye el día, por \today.
 */
export function hashCompileInputs({ mainFilePath, files }: ProjectSnapshot, engine: CompileEngine): string {
  const entries = files
    .map((f) =>
      f.liveText !== null
        ? [f.path, sha256(f.liveText)]
        : [f.path, f.storageKey, f.sizeBytes, f.updatedAt.toISOString()]
    )
    .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
  const today = new Date().toISOString().slice(0, 10); // el compilador va en UTC
  return sha256(JSON.stringify([engine, mainFilePath, today, entries]));
}

/** La última compilación correcta, si partió de lo mismo y aún se conserva entera. */
export async function findUpToDateCompile(projectId: string, inputHash: string) {
  // Solo conserva el workspace (del que depende SyncTeX) la compilación tras la
  // que no se ha lanzado otra.
  const job = await prisma.compileJob.findFirst({
    where: { projectId, inputHash, status: "success", workspacePath: { not: null } },
    orderBy: { createdAt: "desc" }
  });
  if (!job?.pdfStorageKey || !job.workspacePath || !job.pdfRelativePath) return null;
  const complete =
    (await storage.exists(job.pdfStorageKey)) && existsSync(join(job.workspacePath, job.pdfRelativePath));
  return complete ? job : null;
}

/** Id de una compilación en cola o en curso de exactamente lo mismo. */
export async function findPendingCompile(projectId: string, inputHash: string): Promise<string | undefined> {
  const active = await findActiveCompiles({ projectId });
  return active.find((job) => job.inputHash === inputHash)?.id;
}
