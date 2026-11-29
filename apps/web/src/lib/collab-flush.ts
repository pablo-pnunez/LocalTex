/**
 * Registro de los editores colaborativos abiertos para poder forzar su
 * guardado en el servidor antes de compilar. apps/collab persiste el Y.Doc en
 * Postgres con debounce (2 s, máx. 10 s) y la compilación lee de ahí, así que
 * sin esto una compilación lanzada justo después de teclear ve texto antiguo.
 */
export const COLLAB_FLUSH_MESSAGE = "flush";
export const COLLAB_FLUSHED_MESSAGE = "flushed";

type Flusher = () => Promise<void>;
const flushers = new Set<Flusher>();

export function registerCollabFlusher(flusher: Flusher): () => void {
  flushers.add(flusher);
  return () => flushers.delete(flusher);
}

/** Espera a que todos los documentos abiertos estén persistidos (con tope de tiempo, para no bloquear la compilación). */
export async function flushCollabDocs(): Promise<void> {
  await Promise.all([...flushers].map((f) => f().catch(() => undefined)));
}
