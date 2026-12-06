import { randomBytes } from "node:crypto";
import { prisma } from "@localtex/db";
import type {
  CompileEngine,
  CreateProjectRequest,
  Invitation,
  Project,
  ProjectMember,
  ProjectRole,
  UpdateProjectRequest
} from "@localtex/shared-types";
import { AppError } from "../../errors.js";
import {
  storage,
  storageKeyForCompiledPdf,
  storageKeyForAuxCache,
  storageKeyForProjectFile,
  storageKeyForThumbnail,
  storageKeyForVersionSnapshot
} from "../../storage/index.js";
import { deleteStoredFiles } from "../../storage/cleanup.js";
import { cleanupWorkspace } from "../compile/workspace.js";
import { instantiateTemplate, templateSizeBytes } from "../templates/service.js";
import { seedYjsDocument } from "../files/yjs-sync.js";
import { assertProjectSlot, assertStorage, withOwnerLock } from "../quotas/service.js";

export class ProjectError extends AppError {
  constructor(message: string, statusCode: 400 | 404 | 409 = 400) {
    super(message, statusCode);
  }
}

function toProject(p: {
  id: string;
  name: string;
  ownerId: string;
  compileEngine: CompileEngine;
  createdAt: Date;
  updatedAt: Date;
}): Project {
  return {
    id: p.id,
    name: p.name,
    ownerId: p.ownerId,
    compileEngine: p.compileEngine,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString()
  };
}

export async function listProjectsForUser(userId: string): Promise<Project[]> {
  const memberships = await prisma.projectMember.findMany({
    where: { userId, status: "active" },
    include: {
      project: {
        include: {
          compileJobs: { where: { status: "success" }, orderBy: { finishedAt: "desc" }, take: 1, select: { id: true } }
        }
      }
    },
    orderBy: { project: { updatedAt: "desc" } }
  });
  return Promise.all(
    memberships.map(async ({ project }) => ({
      ...toProject(project),
      thumbnailUrl: await thumbnailUrl(project.id, project.compileJobs[0]?.id)
    }))
  );
}

async function thumbnailUrl(projectId: string, jobId: string | undefined): Promise<string | null> {
  if (!jobId || !(await storage.exists(storageKeyForThumbnail(jobId)))) return null;
  return `/projects/${projectId}/compile/${jobId}/thumbnail`;
}

export async function createProject(userId: string, input: CreateProjectRequest): Promise<Project> {
  return withOwnerLock(userId, () => createProjectLocked(userId, input));
}

/** Contenido del main.tex de un proyecto en blanco. */
const BLANK_MAIN_TEX = `\\documentclass{article}

\\begin{document}

Escribe aquí tu documento.

\\end{document}
`;

/** Crea el main.tex mínimo de un proyecto en blanco. */
async function createBlankMainFile(projectId: string): Promise<void> {
  const file = await prisma.projectFile.create({
    data: {
      projectId,
      path: "main.tex",
      type: "tex",
      isMainFile: true,
      storageKey: "",
      sizeBytes: Buffer.byteLength(BLANK_MAIN_TEX)
    }
  });
  const storageKey = storageKeyForProjectFile(projectId, file.id);
  await storage.saveFile(storageKey, BLANK_MAIN_TEX);
  await prisma.projectFile.update({ where: { id: file.id }, data: { storageKey } });
  await seedYjsDocument(projectId, file.id, BLANK_MAIN_TEX);
}

async function createProjectLocked(userId: string, input: CreateProjectRequest): Promise<Project> {
  await assertProjectSlot(userId);
  if (input.templateId) {
    const template = await prisma.template.findUnique({ where: { id: input.templateId } });
    if (!template) throw new ProjectError("Plantilla no encontrada", 404);
    await assertStorage(userId, await templateSizeBytes(input.templateId));
  } else {
    await assertStorage(userId, Buffer.byteLength(BLANK_MAIN_TEX));
  }

  const project = await prisma.project.create({
    data: {
      name: input.name,
      ownerId: userId,
      members: {
        create: { userId, role: "owner", status: "active" }
      }
    }
  });

  if (input.templateId) await instantiateTemplate(project.id, input.templateId);
  else await createBlankMainFile(project.id);

  return toProject(project);
}

export async function getProject(projectId: string): Promise<Project> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new ProjectError("Proyecto no encontrado", 404);
  return toProject(project);
}

export async function updateProject(projectId: string, input: UpdateProjectRequest): Promise<Project> {
  const project = await prisma.project.update({
    where: { id: projectId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.compileEngine !== undefined ? { compileEngine: input.compileEngine } : {})
    }
  });
  return toProject(project);
}

export async function deleteProject(projectId: string): Promise<void> {
  // La cascada elimina las filas hijas: hay que saber qué borrar antes.
  const [files, versions, compileJobs] = await Promise.all([
    prisma.projectFile.findMany({ where: { projectId }, select: { id: true, storageKey: true } }),
    prisma.version.findMany({
      where: { OR: [{ projectId }, { file: { projectId } }] },
      select: { id: true, storageKey: true }
    }),
    prisma.compileJob.findMany({ where: { projectId }, select: { id: true, pdfStorageKey: true } })
  ]);

  await prisma.project.delete({ where: { id: projectId } });

  // Además de las claves guardadas, las canónicas: cubren filas a medio crear.
  await deleteStoredFiles([
    storageKeyForAuxCache(projectId),
    ...files.flatMap((f) => [f.storageKey, storageKeyForProjectFile(projectId, f.id)]),
    ...versions.flatMap((v) => [v.storageKey, storageKeyForVersionSnapshot(v.id)]),
    ...compileJobs.flatMap((j) => [j.pdfStorageKey, storageKeyForCompiledPdf(j.id), storageKeyForThumbnail(j.id)])
  ]);

  // El workspace conservado para SyncTeX (y el de una compilación en curso).
  // Si el compiler aún escribe en él, listener.ts lo limpia al terminar el job.
  const cleanups = await Promise.allSettled(compileJobs.map((j) => cleanupWorkspace(j.id)));
  for (const result of cleanups) {
    if (result.status === "rejected") console.error("[projects] no se pudo borrar un workspace:", result.reason);
  }
}

export async function listMembers(projectId: string): Promise<ProjectMember[]> {
  const members = await prisma.projectMember.findMany({
    where: { projectId },
    include: { user: true }
  });
  return members.map((m) => ({
    projectId: m.projectId,
    userId: m.userId,
    email: m.user.email,
    name: m.user.name,
    role: m.role,
    status: m.status
  }));
}

export async function updateMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<void> {
  if (role === "owner") throw new ProjectError("No se puede transferir la propiedad por esta vía");
  await prisma.projectMember.update({
    where: { projectId_userId: { projectId, userId } },
    data: { role }
  });
}

export async function removeMember(projectId: string, userId: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (project?.ownerId === userId) throw new ProjectError("El owner no puede ser eliminado del proyecto", 409);
  await prisma.projectMember.delete({ where: { projectId_userId: { projectId, userId } } });
}

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

function toInvitation(i: {
  id: string;
  projectId: string;
  token: string;
  role: ProjectRole;
  email: string | null;
  expiresAt: Date;
}): Invitation {
  return {
    id: i.id,
    projectId: i.projectId,
    token: i.token,
    // createInvitation nunca permite crear una invitación con role "owner"
    // (ver su firma más abajo); Prisma solo no puede expresar esa restricción.
    role: i.role as Exclude<ProjectRole, "owner">,
    email: i.email,
    expiresAt: i.expiresAt.toISOString()
  };
}

export async function createInvitation(
  projectId: string,
  input: { email?: string; role: Exclude<ProjectRole, "owner"> }
): Promise<Invitation> {
  const invitation = await prisma.invitation.create({
    data: {
      projectId,
      token: randomBytes(24).toString("base64url"),
      role: input.role,
      email: input.email ?? null,
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS)
    }
  });
  return toInvitation(invitation);
}

export async function acceptInvitation(token: string, userId: string): Promise<Project> {
  const invitation = await prisma.invitation.findUnique({ where: { token } });
  if (!invitation || invitation.acceptedAt || invitation.expiresAt < new Date()) {
    throw new ProjectError("Invitación inválida o expirada", 404);
  }

  const existingMembership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId: invitation.projectId, userId } }
  });

  await prisma.$transaction([
    prisma.invitation.update({ where: { token }, data: { acceptedAt: new Date() } }),
    // Si ya eres miembro (p.ej. el propio owner usa su enlace, o un editor
    // reutiliza una invitación de viewer), la invitación NUNCA degrada tu
    // rol actual — solo se aplica el rol de la invitación al unirte por
    // primera vez.
    existingMembership
      ? prisma.projectMember.update({
          where: { projectId_userId: { projectId: invitation.projectId, userId } },
          data: { status: "active" }
        })
      : prisma.projectMember.create({
          data: { projectId: invitation.projectId, userId, role: invitation.role, status: "active" }
        })
  ]);

  return getProject(invitation.projectId);
}
