import { z } from "zod";

/**
 * Contrato interno del job en la cola BullMQ "synctex" — compartido entre
 * apps/api (productor) y apps/compiler (consumidor), igual que "compile".
 * No es API pública, así que son interfaces TS planas, no schemas Zod.
 *
 * Reutiliza el workspace ya materializado de un CompileJob (que ahora se
 * mantiene vivo tras compilar, ver CompileJob.workspacePath en el schema de
 * Prisma) para invocar el binario `synctex` de TeX Live, disponible en
 * apps/compiler pero no en apps/api.
 */
export const SYNCTEX_QUEUE_NAME = "synctex";

export interface SyncTexForwardQuery {
  mode: "forward";
  /** Ruta del fichero .tex, relativa al workspace (p.ej. "secciones/intro.tex"). */
  file: string;
  line: number;
  column: number;
}

export interface SyncTexBackwardQuery {
  mode: "backward";
  page: number;
  /** Coordenadas en puntos (72dpi), relativas a la esquina superior izquierda de la página. */
  x: number;
  y: number;
}

export interface SyncTexJobData {
  workspacePath: string; // ruta absoluta al workspace conservado, en el volumen compartido
  pdfRelativePath: string; // p.ej. "out/main.pdf" — el .synctex.gz se busca junto a él
  query: SyncTexForwardQuery | SyncTexBackwardQuery;
}

export interface SyncTexForwardResult {
  found: true;
  page: number;
  x: number;
  y: number;
  h: number;
  v: number;
  width: number;
  height: number;
}

export interface SyncTexBackwardResult {
  found: true;
  /** Ruta del fichero .tex, relativa al workspace — el llamador la resuelve contra ProjectFile.path. */
  file: string;
  line: number;
}

export type SyncTexJobResult = { found: false } | SyncTexForwardResult | SyncTexBackwardResult;

export const synctexForwardRequestSchema = z.object({
  file: z.string().min(1),
  line: z.coerce.number().int().min(1),
  column: z.coerce.number().int().min(0).default(0)
});

export const synctexBackwardRequestSchema = z.object({
  page: z.coerce.number().int().min(1),
  x: z.coerce.number(),
  y: z.coerce.number()
});
