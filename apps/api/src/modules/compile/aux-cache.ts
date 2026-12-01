import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { AUX_CACHE_MAX_BYTES, isSafeProjectPath, type CompileEngine } from "@localtex/shared-types";
import { storage, storageKeyForAuxCache } from "../../storage/index.js";
import { deleteStoredFiles } from "../../storage/cleanup.js";
import { readWorkspaceFile } from "./workspace-output.js";

/**
 * Ficheros auxiliares (.aux, .bbl, .toc…) de la última compilación correcta de
 * cada proyecto: con ellos la siguiente suele necesitar una sola pasada. Se
 * guardan en el storage, fuera del alcance del compilador, y solo vuelven a un
 * workspace del mismo proyecto. Es una optimización: ningún fallo aquí impide
 * compilar.
 */
interface AuxCache {
  engine: CompileEngine;
  mainFilePath: string;
  files: { path: string; data: string }[]; // data en base64
}

export interface AuxFile {
  path: string; // relativa a out/
  content: Buffer;
}

const compress = promisify(gzip);
const decompress = promisify(gunzip);
// base64 ocupa un tercio más, y quedan las rutas.
const MAX_CACHE_JSON_BYTES = AUX_CACHE_MAX_BYTES * 2;

/**
 * Lee del workspace de un job los ficheros que indica el compilador (no
 * confiable: rutas y tamaños se comprueban). Devuelve null si falta alguno.
 */
export async function collectAuxFiles(jobId: string, paths: string[]): Promise<AuxFile[] | null> {
  if (paths.length === 0 || !paths.every(isSafeProjectPath)) return null;

  const files: AuxFile[] = [];
  let remaining = AUX_CACHE_MAX_BYTES;
  for (const path of paths) {
    const content = await readWorkspaceFile(jobId, join("out", path), { maxBytes: remaining });
    if (!content) return null;
    remaining -= content.length;
    files.push({ path, content });
  }
  return files;
}

export async function saveAuxCache(
  projectId: string,
  { engine, mainFilePath }: Pick<AuxCache, "engine" | "mainFilePath">,
  files: AuxFile[]
): Promise<void> {
  try {
    const cache: AuxCache = {
      engine,
      mainFilePath,
      files: files.map((f) => ({ path: f.path, data: f.content.toString("base64") }))
    };
    await storage.saveFile(storageKeyForAuxCache(projectId), await compress(JSON.stringify(cache)));
  } catch (err) {
    console.error(`[compile] no se pudieron guardar los auxiliares del proyecto ${projectId}:`, err);
  }
}

/**
 * Escribe en out/ los auxiliares guardados, si son del mismo motor y fichero
 * principal. Hay que llamarla antes de abrir el workspace al compilador: luego
 * podría colocar enlaces simbólicos que la API seguiría.
 */
export async function restoreAuxCache(
  workspacePath: string,
  projectId: string,
  engine: CompileEngine,
  mainFilePath: string
): Promise<boolean> {
  const outDir = join(workspacePath, "out");
  try {
    const key = storageKeyForAuxCache(projectId);
    if (!(await storage.exists(key))) return false;
    const json = await decompress(await storage.getFile(key), { maxOutputLength: MAX_CACHE_JSON_BYTES });
    const cache = JSON.parse(json.toString("utf-8")) as AuxCache;
    if (cache.engine !== engine || cache.mainFilePath !== mainFilePath) return false;
    if (!cache.files.every((f) => isSafeProjectPath(f.path))) return false;

    const dirs = new Set([outDir]);
    for (const file of cache.files) {
      const dest = join(outDir, file.path);
      for (let dir = dirname(dest); dir !== outDir; dir = dirname(dir)) dirs.add(dir);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, Buffer.from(file.data, "base64"));
      // El compilador corre con otro usuario y tiene que poder reescribirlos.
      await chmod(dest, 0o666);
    }
    await Promise.all([...dirs].map((dir) => chmod(dir, 0o777)));
    return true;
  } catch (err) {
    console.error(`[compile] no se pudieron restaurar los auxiliares del proyecto ${projectId}:`, err);
    await rm(outDir, { recursive: true, force: true });
    return false;
  }
}

export async function deleteAuxCache(projectId: string): Promise<void> {
  await deleteStoredFiles([storageKeyForAuxCache(projectId)]);
}
