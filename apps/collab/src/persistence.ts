import { Database } from "@hocuspocus/extension-database";
import { prisma } from "@localtex/db";

/**
 * Persistencia de documentos Yjs en Postgres (tabla yjs_documents), con
 * upsert por docName. onChange se dispara con debounce interno de Hocuspocus,
 * no en cada keystroke.
 *
 * El nombre de documento es `${projectId}:${fileId}` (ver yjsDocName en
 * @localtex/shared-types). fileId se extrae para relacionar con ProjectFile.
 */
export const databaseExtension = new Database({
  fetch: async ({ documentName }) => {
    const doc = await prisma.yjsDocument.findUnique({ where: { docName: documentName } });
    return doc ? new Uint8Array(doc.state) : null;
  },
  store: async ({ documentName, state }) => {
    const fileId = documentName.split(":")[1];
    if (!fileId) return;

    await prisma.yjsDocument.upsert({
      where: { docName: documentName },
      create: { docName: documentName, fileId, state: Buffer.from(state) },
      update: { state: Buffer.from(state) }
    });
  }
});
