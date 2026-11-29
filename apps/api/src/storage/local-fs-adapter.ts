import { mkdir, readFile, writeFile, rm, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import type { StorageAdapter } from "./adapter.js";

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
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }

  async getFile(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async deleteFile(key: string): Promise<void> {
    await rm(this.resolveKey(key), { force: true });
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

export function storageKeyForVersionSnapshot(versionId: string): string {
  return join("versions", versionId, "snapshot.txt");
}
