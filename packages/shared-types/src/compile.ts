import { z } from "zod";
import type { CompileEngine } from "./projects.js";

export const COMPILE_JOB_STATUS = ["queued", "running", "success", "error", "timeout"] as const;
export type CompileJobStatus = (typeof COMPILE_JOB_STATUS)[number];

export const compileRequestSchema = z.object({
  mainFileId: z.string().uuid().optional() // si se omite, se usa el fichero marcado isMainFile
});
export type CompileRequest = z.infer<typeof compileRequestSchema>;

export const compileLogEntrySchema = z.object({
  severity: z.enum(["error", "warning", "info"]),
  message: z.string(),
  file: z.string().nullable(),
  line: z.number().int().nullable()
});
export type CompileLogEntry = z.infer<typeof compileLogEntrySchema>;

/**
 * Contrato interno del job en la cola BullMQ "compile" — compartido entre
 * apps/api (productor) y apps/compiler (consumidor). No es API pública, así
 * que son interfaces TS planas, no schemas Zod.
 */
export const COMPILE_QUEUE_NAME = "compile";

export interface CompileJobData {
  jobId: string;
  projectId: string;
  workspacePath: string; // ruta absoluta al workspace en el volumen compartido /workspaces
  mainFilePath: string; // ruta del fichero principal, relativa a workspacePath
  engine: CompileEngine; // motor configurado en los ajustes del proyecto (ver latex.ts)
  timeoutSeconds?: number; // cuota del propietario; si falta, COMPILE_TIMEOUT_SECONDS del compilador
}

/** Respuesta de POST /projects/:id/compile. */
export interface CompileStartResponse {
  jobId: string;
  timeoutSeconds: number | null; // null = límite del servidor
}

export interface CompileJobResult {
  success: boolean;
  timedOut: boolean;
  log: CompileLogEntry[];
  pdfRelativePath?: string; // relativa a workspacePath, p.ej. "out/main.pdf"
  thumbnailRelativePath?: string; // PNG de la primera página; falta si no se pudo generar
}

/** El resultado llega por Redis desde un contenedor no confiable: la API lo valida. */
export const compileJobResultSchema = z.object({
  success: z.boolean(),
  timedOut: z.boolean(),
  log: z.array(compileLogEntrySchema),
  pdfRelativePath: z.string().max(2048).optional(),
  thumbnailRelativePath: z.string().max(2048).optional()
});

export const compileJobSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  status: z.enum(COMPILE_JOB_STATUS),
  log: z.array(compileLogEntrySchema),
  pdfUrl: z.string().nullable(),
  startedAt: z.string().datetime().nullable(),
  finishedAt: z.string().datetime().nullable()
});
export type CompileJob = z.infer<typeof compileJobSchema>;
