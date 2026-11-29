import { prisma } from "@localtex/db";
import type { CreateTrackedChangeRequest, TrackedChange, TrackedChangeStatus } from "@localtex/shared-types";
import { AppError } from "../../errors.js";

export class TrackedChangeError extends AppError {
  constructor(message: string, statusCode: 400 | 403 | 404 = 404) {
    super(message, statusCode);
  }
}

const trackedChangeInclude = {
  author: true,
  resolvedBy: true
};

type TrackedChangeWithRelations = Awaited<
  ReturnType<typeof prisma.trackedChange.findFirstOrThrow<{ include: typeof trackedChangeInclude }>>
>;

function toTrackedChange(c: TrackedChangeWithRelations): TrackedChange {
  return {
    id: c.id,
    projectId: c.projectId,
    fileId: c.fileId,
    authorId: c.authorId,
    authorName: c.author.name,
    kind: c.kind,
    anchor: { from: c.anchorFrom, to: c.anchorTo },
    split: c.anchorSplit,
    status: c.status,
    createdAt: c.createdAt.toISOString(),
    resolvedByName: c.resolvedBy?.name ?? null,
    resolvedAt: c.resolvedAt?.toISOString() ?? null
  };
}

export async function listTrackedChanges(projectId: string, fileId: string): Promise<TrackedChange[]> {
  const changes = await prisma.trackedChange.findMany({
    where: { projectId, fileId },
    include: trackedChangeInclude,
    orderBy: { createdAt: "asc" }
  });
  return changes.map(toTrackedChange);
}

export async function createTrackedChange(
  projectId: string,
  fileId: string,
  authorId: string,
  input: CreateTrackedChangeRequest
): Promise<TrackedChange> {
  if (input.kind === "replace" && !input.split) throw new TrackedChangeError("Un reemplazo requiere `split`", 400);
  const change = await prisma.trackedChange.create({
    data: {
      projectId,
      fileId,
      authorId,
      kind: input.kind,
      anchorFrom: input.anchor.from,
      anchorTo: input.anchor.to,
      anchorSplit: input.kind === "replace" ? input.split : null
    },
    include: trackedChangeInclude
  });
  return toTrackedChange(change);
}

/** Carga un cambio con su projectId, para que las rutas no anidadas bajo /projects/:id puedan comprobar acceso. */
export async function getTrackedChangeForAccessCheck(id: string) {
  const change = await prisma.trackedChange.findUnique({ where: { id }, select: { id: true, projectId: true, status: true } });
  if (!change) throw new TrackedChangeError("Cambio no encontrado");
  return change;
}

/**
 * Marca el estado final tras aceptar/rechazar. La mutación real del texto
 * (borrar lo aceptado de un "delete" o lo rechazado de un "insert") la hace
 * el cliente a través de su conexión Yjs en vivo ANTES de llamar aquí — ver
 * el comentario en schema.prisma sobre por qué esto nunca toca el Y.Doc
 * directamente desde apps/api.
 */
export async function resolveTrackedChange(id: string, resolvedById: string, status: TrackedChangeStatus): Promise<TrackedChange> {
  const change = await prisma.trackedChange.update({
    where: { id },
    data: { status, resolvedById, resolvedAt: new Date() },
    include: trackedChangeInclude
  });
  return toTrackedChange(change);
}
