/**
 * Contrato interno del job en la cola BullMQ "wordcount" — compartido entre
 * apps/api (productor) y apps/compiler (consumidor), igual que "compile" y
 * "synctex". No es API pública, así que son interfaces TS planas, no schemas
 * Zod.
 *
 * A diferencia de synctex (que reutiliza el workspace conservado de un
 * CompileJob ya terminado), el recuento de palabras materializa su propio
 * workspace efímero bajo demanda (ver apps/api/src/modules/compile/routes.ts)
 * para poder calcularse sobre el contenido en vivo sin depender de que el
 * proyecto ya se haya compilado con éxito.
 */
export const WORDCOUNT_QUEUE_NAME = "wordcount";

export interface WordCountJobData {
  workspacePath: string;
  mainFilePath: string;
}

export interface WordCountStats {
  words: number;
  headerWords: number;
  captionWords: number;
  headers: number;
  floats: number;
  mathInline: number;
  mathDisplay: number;
}

export type WordCountJobResult = { success: true; stats: WordCountStats } | { success: false; error: string };
