import { readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { storage, storageKeyForThumbnail } from "../../storage/index.js";

const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Guarda la miniatura que dejó apps/compiler en el workspace. Ese contenedor
 * ejecuta documentos no confiables, así que no se sigue ningún enlace fuera del
 * workspace y solo se acepta un PNG de tamaño razonable. Nunca lanza: sin
 * miniatura, la compilación sigue siendo válida.
 */
export async function saveThumbnail(jobId: string, workspacePath: string, relativePath: string): Promise<void> {
  try {
    const root = await realpath(workspacePath);
    const source = await realpath(join(workspacePath, relativePath));
    if (!source.startsWith(root + sep)) return;

    const info = await stat(source);
    if (!info.isFile() || info.size > MAX_THUMBNAIL_BYTES) return;

    const png = await readFile(source);
    if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return;

    await storage.saveFile(storageKeyForThumbnail(jobId), png);
  } catch (err) {
    console.error(`[compile] no se pudo guardar la miniatura del job ${jobId}:`, err);
  }
}
