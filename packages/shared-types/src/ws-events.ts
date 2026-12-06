import { z } from "zod";
import { compileJobSchema } from "./compile.js";

/**
 * Eventos del WebSocket ligero de estado de compilación, servido por `apps/api`
 * en `/ws/projects/:id`. No confundir con el WebSocket binario de colaboración
 * Yjs/Hocuspocus servido por `apps/collab`, que usa su propio protocolo.
 */
export const compileWsEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("compile:queued"), jobId: z.string().uuid() }),
  z.object({ type: z.literal("compile:started"), jobId: z.string().uuid() }),
  z.object({ type: z.literal("compile:success"), jobId: z.string().uuid(), job: compileJobSchema }),
  z.object({ type: z.literal("compile:error"), jobId: z.string().uuid(), job: compileJobSchema }),
  z.object({ type: z.literal("compile:cancelled"), jobId: z.string().uuid(), job: compileJobSchema })
]);
export type CompileWsEvent = z.infer<typeof compileWsEventSchema>;

/**
 * apps/collab expone un único endpoint Hocuspocus (no enruta por path); el
 * cliente (HocuspocusProvider) se conecta a esa URL indicando `name` (el
 * nombre del documento) y `token` como opciones, no como segmentos de la URL.
 * El nombre del documento Yjs se compone como `${projectId}:${fileId}`.
 */
export function yjsDocName(projectId: string, fileId: string): string {
  return `${projectId}:${fileId}`;
}

export function parseYjsDocName(docName: string): { projectId: string; fileId: string } | null {
  const [projectId, fileId] = docName.split(":");
  if (!projectId || !fileId) return null;
  return { projectId, fileId };
}

/**
 * Pseudo-fichero del documento de presencia de un proyecto: un Y.Doc vacío
 * que solo sirve de canal de awareness compartido por TODOS los colaboradores
 * del proyecto, estén en el fichero que estén (cada documento de fichero solo
 * ve a quien tiene ese mismo fichero abierto). Nunca se persiste.
 */
export const PRESENCE_DOC_FILE_ID = "__presence__";

export function presenceDocName(projectId: string): string {
  return yjsDocName(projectId, PRESENCE_DOC_FILE_ID);
}

export function isPresenceDocName(docName: string): boolean {
  return parseYjsDocName(docName)?.fileId === PRESENCE_DOC_FILE_ID;
}

/** Nombre del Y.Text compartido dentro de cada Y.Doc de fichero — convención fija entre api, collab y web. */
export const YJS_TEXT_FIELD = "content";
