import { prisma } from "@localtex/db";
import { projectViewStateSchema, type ProjectViewState } from "@localtex/shared-types";

export async function getViewState(projectId: string, userId: string): Promise<ProjectViewState> {
  const row = await prisma.projectViewState.findUnique({ where: { projectId_userId: { projectId, userId } } });
  // Un estado que ya no cumple el esquema (versiones antiguas) se descarta en vez de romper la carga del editor.
  const parsed = projectViewStateSchema.safeParse(row?.state ?? {});
  return parsed.success ? parsed.data : {};
}

/** Mezcla (shallow) `patch` con el estado guardado — cada pestaña/panel puede enviar solo lo suyo. */
export async function updateViewState(projectId: string, userId: string, patch: ProjectViewState): Promise<ProjectViewState> {
  const state = { ...(await getViewState(projectId, userId)), ...patch };
  await prisma.projectViewState.upsert({
    where: { projectId_userId: { projectId, userId } },
    create: { projectId, userId, state },
    update: { state }
  });
  return state;
}
