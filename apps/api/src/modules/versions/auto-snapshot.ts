import { prisma } from "@localtex/db";
import { storage } from "../../storage/index.js";
import { readYjsDocumentText } from "../files/yjs-sync.js";
import { createVersion } from "./service.js";

/**
 * apps/collab no tiene storage ni sabe nada de "versiones" (solo persiste el
 * estado binario de Yjs) — el histórico legible con nombre/diff se construye
 * aquí, en apps/api, con un barrido periódico simple en vez de un cron
 * dedicado: suficiente para un self-host de este tamaño.
 *
 * Crea un snapshot "auto" por fichero de texto cuyo Y.Doc se haya modificado
 * desde el último snapshot (de cualquier tipo) — evita snapshots vacíos o
 * duplicados cuando nadie ha tocado el fichero en el intervalo.
 */
export async function runAutoSnapshotSweep(): Promise<void> {
  const files = await prisma.projectFile.findMany({
    where: { type: { in: ["tex", "bib"] }, yjsDoc: { isNot: null } },
    include: { yjsDoc: true, versions: { orderBy: { createdAt: "desc" }, take: 1 } }
  });

  for (const file of files) {
    const lastVersion = file.versions[0];
    const docUpdatedAt = file.yjsDoc?.updatedAt;
    if (!docUpdatedAt) continue;
    if (lastVersion && lastVersion.createdAt >= docUpdatedAt) continue; // sin cambios desde el último snapshot

    try {
      const text = await readYjsDocumentText(file.id);
      if (text === null) continue;

      // No crear un snapshot si el contenido es idéntico al último (p.ej. el
      // usuario deshizo sus cambios, o solo se movió el cursor).
      if (lastVersion) {
        const lastText = (await storage.getFile(lastVersion.storageKey)).toString("utf-8");
        if (lastText === text) continue;
      }

      await createVersion(file.projectId, null, { fileId: file.id, kind: "auto" });
    } catch (err) {
      console.error(`[auto-snapshot] fallo al procesar fichero ${file.id}:`, err);
    }
  }
}

export function startAutoSnapshotScheduler(intervalMinutes: number): NodeJS.Timeout {
  const intervalMs = intervalMinutes * 60_000;
  return setInterval(() => {
    runAutoSnapshotSweep().catch((err) => console.error("[auto-snapshot] sweep falló:", err));
  }, intervalMs);
}
