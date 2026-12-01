import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { AUX_CACHE_MAX_BYTES, AUX_CACHE_MAX_FILES } from "@localtex/shared-types";

/**
 * Ficheros de out/ que merece la pena heredar en la siguiente compilación
 * (.aux, .bbl, .toc, .fdb_latexmk…), relativos a out/. Se quedan fuera las
 * salidas del documento: sin el .pdf (y el .xdv de XeLaTeX) latexmk ejecuta
 * siempre al menos una pasada, que es de donde sale el registro que ve el
 * usuario. Si superan los límites no se devuelve ninguno: un conjunto a medias
 * podría ser incoherente.
 */
export async function listAuxFiles(outDir: string, jobName: string): Promise<string[]> {
  const outputs = new Set([`${jobName}.pdf`, `${jobName}.xdv`, `${jobName}.synctex.gz`, "thumbnail.png"]);
  const files: string[] = [];
  let totalBytes = 0;

  for (const entry of await readdir(outDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue; // los enlaces simbólicos tampoco
    const path = join(entry.parentPath, entry.name);
    const relativePath = relative(outDir, path);
    if (outputs.has(relativePath)) continue;

    totalBytes += (await stat(path)).size;
    files.push(relativePath);
    if (files.length > AUX_CACHE_MAX_FILES || totalBytes > AUX_CACHE_MAX_BYTES) return [];
  }
  return files;
}
