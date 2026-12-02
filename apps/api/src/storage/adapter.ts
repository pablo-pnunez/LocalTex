/**
 * Abstracción de almacenamiento de contenido de ficheros (texto e imágenes de
 * proyectos, PDFs compilados, snapshots de versión). `storageKey` es una ruta
 * relativa opaca para el llamador — quién decide su forma es cada módulo de
 * dominio (files, versions, compile), no el adapter.
 *
 * v1: LocalFsAdapter sobre un volumen Docker. Cambiar a S3/MinIO en el futuro
 * es solo añadir una implementación de esta interfaz y seleccionarla por
 * STORAGE_DRIVER, sin tocar el resto del código.
 */
export interface StorageEntry {
  key: string;
  sizeBytes: number;
}

export interface StorageAdapter {
  saveFile(key: string, content: Buffer | string): Promise<void>;
  getFile(key: string): Promise<Buffer>;
  /** Idempotente: borrar una clave que no existe no es un error. */
  deleteFile(key: string): Promise<void>;
  /** Todos los ficheros almacenados. Solo para tareas de mantenimiento (ver scripts/storage-orphans.ts). */
  list(): Promise<StorageEntry[]>;
  /** Tamaño de cada clave dada; las que no existen se omiten. No recorre el resto del almacenamiento. */
  sizes(keys: string[]): Promise<Map<string, number>>;
  moveFile(fromKey: string, toKey: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** Copia un fichero ya almacenado a una ruta absoluta fuera del storage (p.ej. un workspace de compilación). */
  copyTo(key: string, destAbsolutePath: string): Promise<void>;
}
