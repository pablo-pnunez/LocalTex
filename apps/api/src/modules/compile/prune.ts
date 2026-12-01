import { prisma } from "@localtex/db";
import { storageKeyForThumbnail } from "../../storage/index.js";
import { deleteStoredFiles } from "../../storage/cleanup.js";

// La anterior a la última se conserva porque aún puede haber alguien descargándola.
const KEPT_OUTPUTS = 2;

/**
 * Borra el PDF y la miniatura de las compilaciones antiguas de un proyecto (la
 * fila y su registro se quedan): solo se muestran los de las más recientes y,
 * sin esto, ocupan cada vez más disco. Nunca lanza.
 */
export async function pruneCompileOutputs(projectId: string): Promise<void> {
  try {
    const old = await prisma.compileJob.findMany({
      where: { projectId, pdfStorageKey: { not: null } },
      // El mismo orden que la miniatura del listado de proyectos.
      orderBy: { finishedAt: "desc" },
      skip: KEPT_OUTPUTS,
      select: { id: true, pdfStorageKey: true }
    });
    if (old.length === 0) return;

    // Primero los ficheros: si algo se interrumpe, la próxima vez se reintenta.
    await deleteStoredFiles(old.flatMap((job) => [job.pdfStorageKey, storageKeyForThumbnail(job.id)]));
    await prisma.compileJob.updateMany({
      where: { id: { in: old.map((job) => job.id) } },
      data: { pdfStorageKey: null }
    });
  } catch (err) {
    console.error(`[compile] no se pudieron borrar salidas antiguas del proyecto ${projectId}:`, err);
  }
}
