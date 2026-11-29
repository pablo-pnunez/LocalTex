import { storage } from "./index.js";

/**
 * Borra las claves cuyas filas ya no existen en la BD. Best-effort: el borrado
 * en BD ya está hecho, así que un fallo aquí se registra y no se propaga; lo
 * que quede lo detecta scripts/storage-orphans.ts. Ignora claves vacías (filas
 * a medio crear) y repetidas.
 */
export async function deleteStoredFiles(keys: Iterable<string | null>): Promise<void> {
  const unique = [...new Set(keys)].filter((key): key is string => !!key);
  await Promise.all(
    unique.map(async (key) => {
      try {
        await storage.deleteFile(key);
      } catch (err) {
        console.error(`[storage] no se pudo borrar "${key}":`, err);
      }
    })
  );
}
