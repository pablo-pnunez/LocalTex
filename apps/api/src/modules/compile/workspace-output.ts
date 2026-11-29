import { readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { workspaceDir } from "./workspace.js";

interface ReadLimits {
  maxBytes: number;
  /** Primeros bytes que debe tener el fichero. */
  signature: Buffer;
}

/**
 * Lee un fichero que apps/compiler dejó en el workspace de un job. Ese
 * contenedor ejecuta documentos no confiables: la ruta que indica solo se acepta
 * si, resueltos los enlaces simbólicos, sigue dentro del workspace y el fichero
 * es del tipo y tamaño esperados. Devuelve null en cualquier otro caso.
 */
export async function readWorkspaceFile(jobId: string, relativePath: string, limits: ReadLimits): Promise<Buffer | null> {
  try {
    const root = await realpath(workspaceDir(jobId));
    const source = await realpath(join(root, relativePath));
    if (!source.startsWith(root + sep)) return null;

    const info = await stat(source);
    if (!info.isFile() || info.size > limits.maxBytes) return null;

    const content = await readFile(source);
    return content.subarray(0, limits.signature.length).equals(limits.signature) ? content : null;
  } catch (err) {
    console.error(`[compile] no se pudo leer "${relativePath}" del job ${jobId}:`, err);
    return null;
  }
}
