import { prisma } from "@localtex/db";
import type { CompileJobResult } from "@localtex/shared-types";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { storage, storageKeyForCompiledPdf } from "../../storage/index.js";
import { compileQueue, compileQueueEvents } from "./queue.js";
import { cleanupWorkspace } from "./workspace.js";
import { broadcastCompileEvent } from "./ws.js";
import { saveThumbnail } from "./thumbnail.js";

/**
 * apps/compiler no tiene acceso a la BD ni a apps/api (aislamiento de red),
 * así que el único canal de vuelta es Redis/BullMQ: este listener escucha los
 * eventos de finalización del job y es quien persiste el resultado y avisa
 * a los clientes conectados por WS.
 */
export function registerCompileListeners(): void {
  compileQueueEvents.on("active", ({ jobId }) => {
    void handleActive(jobId);
  });

  compileQueueEvents.on("completed", ({ jobId, returnvalue }) => {
    const result: CompileJobResult = typeof returnvalue === "string" ? JSON.parse(returnvalue) : returnvalue;
    void handleCompleted(jobId, result);
  });

  compileQueueEvents.on("failed", ({ jobId, failedReason }) => {
    void handleFailed(jobId, failedReason);
  });
}

async function handleActive(jobId: string) {
  const job = await prisma.compileJob.update({
    where: { id: jobId },
    data: { status: "running", startedAt: new Date() },
    select: { projectId: true }
  });
  broadcastCompileEvent(job.projectId, { type: "compile:started", jobId });
}

async function handleCompleted(jobId: string, result: CompileJobResult) {
  const job = await compileQueue.getJob(jobId);
  const workspacePath = job?.data.workspacePath;

  let pdfStorageKey: string | null = null;
  if (result.success && result.pdfRelativePath && workspacePath) {
    const pdfBuffer = await readFile(join(workspacePath, result.pdfRelativePath));
    pdfStorageKey = storageKeyForCompiledPdf(jobId);
    await storage.saveFile(pdfStorageKey, pdfBuffer);
  }
  // Antes de marcar el job como terminado, para que el listado ya la encuentre.
  if (result.success && result.thumbnailRelativePath && workspacePath) {
    await saveThumbnail(jobId, workspacePath, result.thumbnailRelativePath);
  }

  const status = result.timedOut ? "timeout" : result.success ? "success" : "error";
  // El workspace ya NO se borra aquí en caso de éxito: se mantiene vivo (ver
  // workspacePath/pdfRelativePath persistidos) para poder resolver consultas
  // SyncTeX contra él más tarde — se limpia cuando el proyecto lanza su
  // siguiente compilación (ver routes.ts). Si falló, no hay nada que
  // sincronizar y se limpia de inmediato como antes.
  const keepWorkspace = status === "success" && !!workspacePath && !!result.pdfRelativePath;

  const updated = await prisma.compileJob.update({
    where: { id: jobId },
    data: {
      status,
      logJson: result.log as unknown as object,
      pdfStorageKey,
      workspacePath: keepWorkspace ? workspacePath : null,
      pdfRelativePath: keepWorkspace ? result.pdfRelativePath : null,
      finishedAt: new Date()
    }
  });

  if (workspacePath && !keepWorkspace) await cleanupWorkspace(jobId);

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
}

async function handleFailed(jobId: string, failedReason: string) {
  const updated = await prisma.compileJob.update({
    where: { id: jobId },
    data: {
      status: "error",
      logJson: [{ severity: "error", message: failedReason, file: null, line: null }],
      finishedAt: new Date()
    }
  });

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
