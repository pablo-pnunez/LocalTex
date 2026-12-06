import { Database } from "@hocuspocus/extension-database";
import { prisma } from "@localtex/db";
import { isPresenceDocName, YJS_TEXT_FIELD } from "@localtex/shared-types";

/**
 * Persistencia de documentos Yjs en Postgres (tabla yjs_documents), con
 * upsert por docName. onChange se dispara con debounce interno de Hocuspocus,
 * no en cada keystroke.
 *
 * El nombre de documento es `${projectId}:${fileId}` (ver yjsDocName en
 * @localtex/shared-types). fileId se extrae para relacionar con ProjectFile.
 * El documento de presencia del proyecto (ver presenceDocName) es solo un
 * canal de awareness: no tiene contenido y nunca se lee ni se guarda.
 */
export const databaseExtension = new Database({
  fetch: async ({ documentName }) => {
    if (isPresenceDocName(documentName)) return null;
    const doc = await prisma.yjsDocument.findUnique({ where: { docName: documentName } });
    return doc ? new Uint8Array(doc.state) : null;
  },
  store: async ({ documentName, state, document }) => {
    if (isPresenceDocName(documentName)) return;
    const fileId = documentName.split(":")[1];
    if (!fileId) return;

    await prisma.yjsDocument.upsert({
      where: { docName: documentName },
      create: { docName: documentName, fileId, state: Buffer.from(state) },
      update: { state: Buffer.from(state) }
    });

    // Tamaño real del texto, para la cuota de almacenamiento del propietario.
    const sizeBytes = Buffer.byteLength(document.getText(YJS_TEXT_FIELD).toString());
    await prisma.projectFile.updateMany({ where: { id: fileId, NOT: { sizeBytes } }, data: { sizeBytes } });
  }
});
