import { prisma } from "@localtex/db";
import type { AdminUser } from "@localtex/shared-types";
import {
  storage,
  storageKeyForAuxCache,
  storageKeyForCompiledPdf,
  storageKeyForThumbnail,
  storageKeyForVersionSnapshot
} from "../../storage/index.js";

export type ExtraStorage = AdminUser["extraStorage"];

export const NO_EXTRA_STORAGE: ExtraStorage = { cacheBytes: 0, versionsBytes: 0, resultsBytes: 0 };

/**
 * Lo que cada propietario ocupa en el almacenamiento SIN contar para su cuota:
 * caché de compilación, snapshots de versiones, PDF y miniaturas. Solo mira las
 * claves de sus proyectos (un stat por fichero), sin recorrer todo el volumen.
 * Sin `ownerIds` calcula todos los propietarios.
 */
export async function extraStorageByOwner(ownerIds?: string[]): Promise<Map<string, ExtraStorage>> {
  const projects = await prisma.project.findMany({
    where: ownerIds ? { ownerId: { in: ownerIds } } : undefined,
    select: {
      id: true,
      ownerId: true,
      versions: { select: { id: true, storageKey: true } },
      compileJobs: { select: { id: true, pdfStorageKey: true } }
    }
  });

  const keys = new Set<string>();
  const perProject = projects.map((project) => {
    const cache = [storageKeyForAuxCache(project.id)];
    const versions = project.versions.flatMap((v) => [v.storageKey, storageKeyForVersionSnapshot(v.id)]);
    const results = project.compileJobs.flatMap((j) => [
      j.pdfStorageKey ?? storageKeyForCompiledPdf(j.id),
      storageKeyForThumbnail(j.id)
    ]);
    for (const key of [...cache, ...versions, ...results]) keys.add(key);
    return { ownerId: project.ownerId, cache, versions, results };
  });

  const sizes = await storage.sizes([...keys]);
  // Una clave repetida (storageKey == clave canónica) solo se cuenta una vez.
  const total = (list: string[]) => [...new Set(list)].reduce((sum, key) => sum + (sizes.get(key) ?? 0), 0);

  const byOwner = new Map<string, ExtraStorage>();
  for (const p of perProject) {
    const acc = byOwner.get(p.ownerId) ?? { ...NO_EXTRA_STORAGE };
    acc.cacheBytes += total(p.cache);
    acc.versionsBytes += total(p.versions);
    acc.resultsBytes += total(p.results);
    byOwner.set(p.ownerId, acc);
  }
  return byOwner;
}
