import { mkdir, readFile, writeFile, rm, rmdir, rename, readdir, stat, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";
import type { StorageAdapter, StorageEntry } from "./adapter.js";

export class LocalFsAdapter implements StorageAdapter {
  constructor(private readonly basePath: string) {}

  private resolveKey(key: string): string {
    const full = resolve(this.basePath, key);
    // Evita path traversal: la clave nunca debe poder salir de basePath.
    if (relative(this.basePath, full).startsWith("..")) {
      throw new Error(`storageKey inválida (fuera de basePath): ${key}`);
    }
    return full;
  }

  async saveFile(key: string, content: Buffer | string): Promise<void> {
    const full = this.resolveKey(key);
    // Un borrado simultáneo puede eliminar el directorio (vacío) entre el
    // mkdir y la escritura (ver removeEmptyParents): se reintenta.
    for (let attempt = 1; ; attempt++) {
      try {
        await mkdir(dirname(full), { recursive: true });
        await writeFile(full, content);
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT" || attempt >= 5) throw err;
      }
    }
  }

  async getFile(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async deleteFile(key: string): Promise<void> {
    const full = this.resolveKey(key);
    await rm(full, { force: true });
    await this.removeEmptyParents(full);
  }

  async list(): Promise<StorageEntry[]> {
    const root = resolve(this.basePath);
    const entries: StorageEntry[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const item of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, item.name);
        if (item.isDirectory()) await walk(full);
        else if (item.isFile()) entries.push({ key: relative(root, full), sizeBytes: (await stat(full)).size });
      }
    };
    await walk(root);
    return entries;
  }

  async sizes(keys: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    for (const key of keys) {
      try {
        result.set(key, (await stat(this.resolveKey(key))).size);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }
    return result;
  }

  async moveFile(fromKey: string, toKey: string): Promise<void> {
    const from = this.resolveKey(fromKey);
    const to = this.resolveKey(toKey);
    await mkdir(dirname(to), { recursive: true });
    await rename(from, to);
    await this.removeEmptyParents(from);
  }

  /** Quita los directorios que quedan vacíos por encima de `full`, sin llegar a basePath. */
  private async removeEmptyParents(full: string): Promise<void> {
    const root = resolve(this.basePath);
    for (let dir = dirname(full); dir.startsWith(root + sep); dir = dirname(dir)) {
      try {
        await rmdir(dir); // falla si no está vacío
      } catch {
        return;
      }
    }
  }

  async exists(key: string): Promise<boolean> {
    return existsSync(this.resolveKey(key));
  }

  async copyTo(key: string, destAbsolutePath: string): Promise<void> {
    await mkdir(dirname(destAbsolutePath), { recursive: true });
    await copyFile(this.resolveKey(key), destAbsolutePath);
  }
}

export function storageKeyForProjectFile(projectId: string, fileId: string): string {
  return join("projects", projectId, "files", fileId);
}

export function storageKeyForCompiledPdf(jobId: string): string {
  return join("compile-jobs", jobId, "output.pdf");
}

export function storageKeyForThumbnail(jobId: string): string {
  return join("compile-jobs", jobId, "thumbnail.png");
}

export function storageKeyForAuxCache(projectId: string): string {
  return join("compile-cache", projectId, "aux.json.gz");
}

export function storageKeyForVersionSnapshot(versionId: string): string {
  return join("versions", versionId, "snapshot.txt");
}
