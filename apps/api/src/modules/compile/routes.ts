import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { prisma } from "@localtex/db";
import {
  compileRequestSchema,
  synctexForwardRequestSchema,
  synctexBackwardRequestSchema,
  type CompileJob,
  type CompileLogEntry,
  type CompileRequest,
  type CompileStartResponse,
  type SyncTexJobData,
  type SyncTexJobResult,
  type WordCountJobData,
  type WordCountJobResult
} from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectEditor, requireProjectMember } from "../../plugins/project-access.js";
import { AppError } from "../../errors.js";
import { storage, storageKeyForThumbnail } from "../../storage/index.js";
import { compileQueue, stopCompileJob } from "./queue.js";
import { synctexQueue, synctexQueueEvents } from "./synctex-queue.js";
import { wordcountQueue, wordcountQueueEvents } from "./wordcount-queue.js";
import { readProjectSnapshot, materializeWorkspace, cleanupWorkspace } from "./workspace.js";
import { findPendingCompile, findUpToDateCompile, hashCompileInputs } from "./reuse.js";
import { broadcastCompileEvent } from "./ws.js";
import { assertCompileSlot } from "./limits.js";
import { deleteAuxCache } from "./aux-cache.js";
import { getUserQuota, withOwnerLock } from "../quotas/service.js";

const SYNCTEX_QUERY_TIMEOUT_MS = 8000;
const WORDCOUNT_TIMEOUT_MS = 15000;

function toCompileJob(job: {
  id: string;
  projectId: string;
  status: string;
  logJson: unknown;
  pdfStorageKey: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}): CompileJob {
  return {
    id: job.id,
    projectId: job.projectId,
    status: job.status as CompileJob["status"],
    log: (job.logJson as CompileLogEntry[] | null) ?? [],
    pdfUrl: job.pdfStorageKey ? `/projects/${job.projectId}/compile/${job.id}/pdf` : null,
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null
  };
}

export async function compileRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.post("/projects/:id/compile", { preHandler: requireProjectEditor }, async (req: any, reply) => {
    const body = compileRequestSchema.parse(req.body ?? {});
    const response = await startCompile(req.params.id, req.userId, body);
    return reply.status(202).send(response);
  });

  app.post("/projects/:id/compile/:jobId/cancel", { preHandler: requireProjectEditor }, async (req: any) =>
    cancelCompile(req.params.id, req.params.jobId)
  );

  app.get("/projects/:id/compile/:jobId", { preHandler: requireProjectMember }, async (req: any) => {
    const job = await prisma.compileJob.findFirst({ where: { id: req.params.jobId, projectId: req.params.id } });
    if (!job) throw new AppError("Job de compilación no encontrado", 404);
    return toCompileJob(job);
  });

  app.get("/projects/:id/compile/:jobId/pdf", { preHandler: requireProjectMember }, async (req: any, reply) => {
    const job = await prisma.compileJob.findFirst({ where: { id: req.params.jobId, projectId: req.params.id } });
    if (!job?.pdfStorageKey) throw new AppError("El PDF no está disponible para este job", 404);

    const pdf = await storage.getFile(job.pdfStorageKey);
    reply.header("Content-Type", "application/pdf");
    return reply.send(pdf);
  });

  app.get("/projects/:id/compile/:jobId/thumbnail", { preHandler: requireProjectMember }, async (req: any, reply) => {
    const job = await prisma.compileJob.findFirst({ where: { id: req.params.jobId, projectId: req.params.id } });
    const key = job && storageKeyForThumbnail(job.id);
    if (!key || !(await storage.exists(key))) throw new AppError("La miniatura no está disponible", 404);

    reply.header("Content-Type", "image/png");
    // La de un job concreto no cambia nunca; "private" porque requiere sesión.
    reply.header("Cache-Control", "private, max-age=31536000, immutable");
    return reply.send(await storage.getFile(key));
  });

  app.get("/projects/:id/compile/:jobId/log", { preHandler: requireProjectMember }, async (req: any) => {
    const job = await prisma.compileJob.findFirst({ where: { id: req.params.jobId, projectId: req.params.id } });
    if (!job) throw new AppError("Job de compilación no encontrado", 404);
    return job.logJson ?? [];
  });

  // Sincronización código→PDF ("forward"): dada una línea del editor, dónde
  // aparece en el PDF ya compilado. Requiere el workspace conservado de ESE
  // job (ver listener.ts) — si ya se limpió (se lanzó otra compilación desde
  // entonces), no hay nada que resolver.
  app.get("/projects/:id/compile/:jobId/synctex/forward", { preHandler: requireProjectMember }, async (req: any) => {
    const query = synctexForwardRequestSchema.parse(req.query ?? {});
    const job = await prisma.compileJob.findFirst({ where: { id: req.params.jobId, projectId: req.params.id } });
    if (!job?.workspacePath || !job.pdfRelativePath) {
      return { found: false };
    }

    const result = await runSynctexJob({
      workspacePath: job.workspacePath,
      pdfRelativePath: job.pdfRelativePath,
      query: { mode: "forward", file: query.file, line: query.line, column: query.column }
    });
    return result;
  });

  // Sincronización PDF→código ("backward"): dado un punto (página+coords) del
  // PDF, a qué fichero/línea del proyecto corresponde. Devuelve el fichero
  // como ruta de proyecto (no fileId) — el llamador la resuelve, ya que este
  // módulo no depende de la tabla de ficheros.
  app.get("/projects/:id/compile/:jobId/synctex/backward", { preHandler: requireProjectMember }, async (req: any) => {
    const query = synctexBackwardRequestSchema.parse(req.query ?? {});
    const job = await prisma.compileJob.findFirst({ where: { id: req.params.jobId, projectId: req.params.id } });
    if (!job?.workspacePath || !job.pdfRelativePath) {
      return { found: false };
    }

    const result = await runSynctexJob({
      workspacePath: job.workspacePath,
      pdfRelativePath: job.pdfRelativePath,
      query: { mode: "backward", page: query.page, x: query.x, y: query.y }
    });
    return result;
  });

  // Recuento de palabras (texcount): a diferencia de compilar, no requiere rol
  // de editor (es de solo lectura) ni depende de que el proyecto ya tenga un
  // PDF — materializa su propio workspace efímero sobre el contenido en vivo.
  app.post("/projects/:id/wordcount", { preHandler: requireProjectMember }, async (req: any) => {
    const projectId = req.params.id;
    const body = compileRequestSchema.parse(req.body ?? {});

    const jobId = `wc-${randomUUID()}`;
    const snapshot = await readProjectSnapshot(projectId, body.mainFileId);
    const { mainFilePath } = snapshot;
    const { workspacePath } = await materializeWorkspace(snapshot, jobId);
    try {
      return await runWordCountJob({ workspacePath, mainFilePath });
    } finally {
      await cleanupWorkspace(jobId);
    }
  });
}

async function startCompile(
  projectId: string,
  userId: string,
  { mainFileId, fromScratch }: CompileRequest
): Promise<CompileStartResponse> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { compileEngine: true, ownerId: true }
  });
  if (!project) throw new AppError("Proyecto no encontrado", 404);

  // Con cerrojo hasta que el trabajo está en la cola: así la siguiente
  // petición ya lo cuenta.
  return withOwnerLock(`compile:${project.ownerId}`, async () => {
    const snapshot = await readProjectSnapshot(projectId, mainFileId);
    const inputHash = hashCompileInputs(snapshot, project.compileEngine);
    // Sin cambios no hay nada que compilar: vale el resultado que ya existe, o
    // el que está por llegar. No ocupa hueco en el límite de compilaciones.
    if (!fromScratch) {
      const done = await findUpToDateCompile(projectId, inputHash);
      if (done) return { jobId: done.id, job: toCompileJob(done) };
      const pendingId = await findPendingCompile(projectId, inputHash);
      if (pendingId) return { jobId: pendingId };
    }

    const { compile: limits } = await getUserQuota(project.ownerId);
    // Antes de tocar nada: una petición rechazada no debe borrar el workspace anterior.
    await assertCompileSlot(project.ownerId, limits.maxConcurrent);

    // Libera el workspace conservado (para SyncTeX) de compilaciones previas
    // de este proyecto antes de lanzar una nueva — solo hace falta el más
    // reciente, ver handleCompleted en listener.ts.
    const staleJobs = await prisma.compileJob.findMany({
      where: { projectId, workspacePath: { not: null } },
      select: { id: true }
    });
    await Promise.all(staleJobs.map((j) => cleanupWorkspace(j.id)));
    if (staleJobs.length > 0) {
      await prisma.compileJob.updateMany({
        where: { id: { in: staleJobs.map((j) => j.id) } },
        data: { workspacePath: null, pdfRelativePath: null }
      });
    }

    // Se borra, no solo se ignora: si esta compilación falla, la siguiente
    // tampoco debe heredar nada.
    if (fromScratch) await deleteAuxCache(projectId);

    const job = await prisma.compileJob.create({
      data: { projectId, status: "queued", requestedById: userId, inputHash }
    });

    try {
      const { workspacePath, reusesAux } = await materializeWorkspace(
        snapshot,
        job.id,
        fromScratch ? undefined : project.compileEngine
      );
      await compileQueue.add(
        "compile",
        {
          jobId: job.id,
          projectId,
          workspacePath,
          mainFilePath: snapshot.mainFilePath,
          engine: project.compileEngine,
          timeoutSeconds: limits.maxSeconds ?? undefined,
          reusesAux
        },
        { jobId: job.id, removeOnComplete: 100, removeOnFail: 100 }
      );
    } catch (err) {
      await prisma.compileJob.update({
        where: { id: job.id },
        data: {
          status: "error",
          logJson: [{ severity: "error", message: err instanceof Error ? err.message : String(err), file: null, line: null }],
          finishedAt: new Date()
        }
      });
      await cleanupWorkspace(job.id);
      throw err;
    }

    broadcastCompileEvent(projectId, { type: "compile:queued", jobId: job.id });
    return { jobId: job.id };
  });
}

async function cancelCompile(projectId: string, jobId: string): Promise<CompileJob> {
  // Condicionado al estado: si el job termina a la vez, solo uno de los dos
  // (esta ruta o listener.ts) lo cierra.
  const { count } = await prisma.compileJob.updateMany({
    where: { id: jobId, projectId, status: { in: ["queued", "running"] } },
    data: { status: "cancelled", finishedAt: new Date() }
  });
  const job = await prisma.compileJob.findFirst({ where: { id: jobId, projectId } });
  if (!job) throw new AppError("Job de compilación no encontrado", 404);
  const response = toCompileJob(job);
  if (job.status !== "cancelled") return response;

  if (count > 0) broadcastCompileEvent(projectId, { type: "compile:cancelled", jobId, job: response });

  // También al repetir la petición, por si el primer aviso falló. Si lo está
  // ejecutando el compilador, el workspace lo limpia listener.ts cuando el
  // proceso ha terminado de verdad.
  if (await stopCompileJob(jobId)) await cleanupWorkspace(jobId);

  return response;
}

async function runSynctexJob(data: SyncTexJobData): Promise<SyncTexJobResult> {
  const job = await synctexQueue.add("synctex", data);
  try {
    return await job.waitUntilFinished(synctexQueueEvents, SYNCTEX_QUERY_TIMEOUT_MS);
  } catch {
    return { found: false };
  }
}

async function runWordCountJob(data: WordCountJobData): Promise<WordCountJobResult> {
  const job = await wordcountQueue.add("wordcount", data);
  try {
    return await job.waitUntilFinished(wordcountQueueEvents, WORDCOUNT_TIMEOUT_MS);
  } catch {
    return { success: false, error: "Tiempo de espera agotado al calcular el recuento de palabras" };
  }
}
