import { env } from "../env.js";
import type { StorageAdapter } from "./adapter.js";
import { LocalFsAdapter } from "./local-fs-adapter.js";

export type { StorageAdapter, StorageEntry } from "./adapter.js";
export * from "./local-fs-adapter.js";

function createStorage(): StorageAdapter {
  switch (env.STORAGE_DRIVER) {
    case "local":
      return new LocalFsAdapter(env.STORAGE_PATH);
    case "s3":
      // TODO: implementación futura (S3Adapter / MinIO), ver README.
      throw new Error("STORAGE_DRIVER=s3 aún no implementado");
    default:
      throw new Error(`STORAGE_DRIVER desconocido: ${env.STORAGE_DRIVER}`);
  }
}

export const storage = createStorage();
