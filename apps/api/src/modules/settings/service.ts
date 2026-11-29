import { prisma } from "@localtex/db";
import type { InstanceSettings, UpdateInstanceSettingsRequest } from "@localtex/shared-types";

const SETTINGS_ID = 1;

function toSettings(row: InstanceSettings | null): InstanceSettings {
  return {
    defaultMaxProjects: row?.defaultMaxProjects ?? null,
    defaultMaxStorageMb: row?.defaultMaxStorageMb ?? null,
    defaultMaxConcurrentCompiles: row?.defaultMaxConcurrentCompiles ?? null,
    defaultMaxCompileSeconds: row?.defaultMaxCompileSeconds ?? null
  };
}

export async function getInstanceSettings(): Promise<InstanceSettings> {
  return toSettings(await prisma.instanceSettings.findUnique({ where: { id: SETTINGS_ID } }));
}

export async function updateInstanceSettings(input: UpdateInstanceSettingsRequest): Promise<InstanceSettings> {
  const row = await prisma.instanceSettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, ...input },
    update: input
  });
  return toSettings(row);
}
