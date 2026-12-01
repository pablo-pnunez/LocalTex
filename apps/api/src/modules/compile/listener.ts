import { prisma } from "@localtex/db";
import { compileJobResultSchema } from "@localtex/shared-types";
import { storage, storageKeyForCompiledPdf, storageKeyForThumbnail } from "../../storage/index.js";
import { compileQueue, compileQueueEvents } from "./queue.js";
import { cleanupWorkspace, workspaceDir } from "./workspace.js";
import { readWorkspaceFile } from "./workspace-output.js";
import { broadcastCompileEvent } from "./ws.js";
import { deleteStoredFiles } from "../../storage/cleanup.js";
import { collectAuxFiles, saveAuxCache } from "./aux-cache.js";
import { pruneCompileOutputs } from "./prune.js";

const PDF_LIMITS = { maxBytes: 200 * 1024 * 1024, signature: Buffer.from("%PDF-") };
const THUMBNAIL_LIMITS = { maxBytes: 2 * 1024 * 1024, signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) };
const MAX_LOG_ENTRIES = 2000;
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * apps/compiler no tiene acceso a la BD ni a apps/api (aislamiento de red),
 * así que el único canal de vuelta es Redis/BullMQ: este listener escucha los
 * eventos de finalización del job y es quien persiste el resultado y avisa
 * a los clientes conectados por WS.
 */
export function registerCompileListeners(): void {
  // Un evento inesperado no debe tumbar la API (un rechazo sin capturar lo haría).
  const guard = (jobId: string, task: Promise<void>) =>
    task.catch((err) => handleListenerError(jobId, err));

  compileQueueEvents.on("active", ({ jobId }) => {
    void guard(jobId, handleActive(jobId));
  });

  compileQueueEvents.on("completed", ({ jobId, returnvalue }) => {
    void guard(jobId, handleCompleted(jobId, returnvalue));
  });

  compileQueueEvents.on("failed", ({ jobId, failedReason }) => {
    void guard(jobId, handleFailed(jobId, failedReason));
  });
}

const findJob = (jobId: string) => prisma.compileJob.findUnique({ where: { id: jobId }, select: { status: true } });

/** Sin fila (su proyecto se ha borrado) o cancelado: lo que genere el job no se guarda. */
async function isDiscarded(jobId: string): Promise<boolean> {
  const job = await findJob(jobId);
  return !job || job.status === "cancelled";
}

/**
 * Descarta lo generado por un job cancelado o cuya fila ha desaparecido (el
 * proyecto se borró con la compilación en cola o en curso). El id viene de Redis, que el
 * compilador (no confiable) puede escribir, y con él se componen rutas que se
 * borran: sin la comprobación de formato, un id como ".." borraría fuera.
 */
async function discardJobOutput(jobId: string): Promise<void> {
  if (!JOB_ID.test(jobId)) return;
  await deleteStoredFiles([storageKeyForCompiledPdf(jobId), storageKeyForThumbnail(jobId)]);
  await cleanupWorkspace(jobId);
}

/** Ningún error de un handler debe tumbar el proceso. */
async function handleListenerError(jobId: string, err: unknown) {
  try {
    if (await isDiscarded(jobId)) return await discardJobOutput(jobId);
    console.error(`[compile] fallo al procesar el job ${jobId}:`, err);
  } catch (cleanupErr) {
    console.error(`[compile] fallo al procesar el job ${jobId}:`, err, cleanupErr);
  }
}

async function handleActive(jobId: string) {
  // Un job cancelado (ver routes.ts) ya no vuelve a "running".
  const { count } = await prisma.compileJob.updateMany({
    where: { id: jobId, status: "queued" },
    data: { status: "running", startedAt: new Date() }
  });
  if (count === 0) return;
  const job = await prisma.compileJob.findUniqueOrThrow({ where: { id: jobId }, select: { projectId: true } });
  broadcastCompileEvent(job.projectId, { type: "compile:started", jobId });
}

async function handleCompleted(jobId: string, returnvalue: unknown) {
  // Solo jobs que esta API creó: de aquí en adelante `jobId` es un id propio y
  // se puede usar para componer rutas.
  if (await isDiscarded(jobId)) return discardJobOutput(jobId);

  const parsed = compileJobResultSchema.safeParse(typeof returnvalue === "string" ? JSON.parse(returnvalue) : returnvalue);
  if (!parsed.success) return handleFailed(jobId, "El compilador devolvió un resultado no válido");
  const result = { ...parsed.data, log: parsed.data.log.slice(0, MAX_LOG_ENTRIES) };

  let pdfStorageKey: string | null = null;
  if (result.success && result.pdfRelativePath) {
    const pdf = await readWorkspaceFile(jobId, result.pdfRelativePath, PDF_LIMITS);
    if (!pdf) return handleFailed(jobId, "No se pudo recoger el PDF generado");
    pdfStorageKey = storageKeyForCompiledPdf(jobId);
    await storage.saveFile(pdfStorageKey, pdf);
  }
  // Antes de marcar el job como terminado, para que el listado ya la encuentre.
  // Sin miniatura, la compilación sigue siendo válida.
  if (result.success && result.thumbnailRelativePath) {
    const thumbnail = await readWorkspaceFile(jobId, result.thumbnailRelativePath, THUMBNAIL_LIMITS);
    if (thumbnail) await storage.saveFile(storageKeyForThumbnail(jobId), thumbnail);
  }

  const status = result.timedOut ? "timeout" : result.success ? "success" : "error";
  // El workspace ya NO se borra aquí en caso de éxito: se mantiene vivo (ver
  // workspacePath/pdfRelativePath persistidos) para poder resolver consultas
  // SyncTeX contra él más tarde — se limpia cuando el proyecto lanza su
  // siguiente compilación (ver routes.ts). Si falló, no hay nada que
  // sincronizar y se limpia de inmediato como antes.
  const keepWorkspace = status === "success" && !!pdfStorageKey;
  // Se leen antes de dar el job por terminado: a partir de ahí, la siguiente
  // compilación ya puede borrar el workspace.
  const auxFiles = keepWorkspace ? await collectAuxFiles(jobId, result.auxFiles ?? []) : null;

  const { count } = await prisma.compileJob.updateMany({
    where: { id: jobId, status: { not: "cancelled" } },
    data: {
      status,
      logJson: result.log as unknown as object,
      pdfStorageKey,
      workspacePath: keepWorkspace ? workspaceDir(jobId) : null,
      pdfRelativePath: keepWorkspace ? result.pdfRelativePath : null,
      finishedAt: new Date()
    }
  });
  // Cancelado mientras se recogía el resultado.
  if (count === 0) return discardJobOutput(jobId);
  const updated = await prisma.compileJob.findUniqueOrThrow({ where: { id: jobId } });

  if (!keepWorkspace) await cleanupWorkspace(jobId);
  // Antes de avisar, para que una recompilación inmediata ya los encuentre.
  const queued = auxFiles && (await compileQueue.getJob(jobId).catch(() => undefined));
  if (auxFiles && queued) await saveAuxCache(updated.projectId, queued.data, auxFiles);

  broadcastCompileEvent(updated.projectId, {
    type: status === "success" ? "compile:success" : "compile:error",
    jobId,
    job: {
      id: updated.id,
      projectId: updated.projectId,
      status: updated.status,
      log: result.log,
      pdfUrl: pdfStorageKey ? `/projects/${updated.projectId}/compile/${jobId}/pdf` : null,
      startedAt: updated.startedAt?.toISOString() ?? null,
      finishedAt: updated.finishedAt?.toISOString() ?? null
    }
  });

  if (status === "success") await pruneCompileOutputs(updated.projectId);
}

async function handleFailed(jobId: string, failedReason: string) {
  const { count } = await prisma.compileJob.updateMany({
    where: { id: jobId, status: { not: "cancelled" } },
    data: {
      status: "error",
      logJson: [{ severity: "error", message: failedReason, file: null, line: null }],
      finishedAt: new Date()
    }
  });
  if (count === 0) return discardJobOutput(jobId);
  const updated = await prisma.compileJob.findUniqueOrThrow({ where: { id: jobId } });

  await cleanupWorkspace(jobId);

  broadcastCompileEvent(updated.projectId, {
    type: "compile:error",
    jobId,
    job: {
      id: updated.id,
      projectId: updated.projectId,
      status: updated.status,
      log: [{ severity: "error", message: failedReason, file: null, line: null }],
      pdfUrl: null,
      startedAt: updated.startedAt?.toISOString() ?? null,
      finishedAt: updated.finishedAt?.toISOString() ?? null
    }
  });
}
