import * as Y from "yjs";
import { prisma } from "@localtex/db";
import { yjsDocName, YJS_TEXT_FIELD } from "@localtex/shared-types";

/**
 * apps/api nunca mantiene una sesión Yjs en vivo (eso es cosa de
 * apps/collab) — solo lee/escribe el estado binario persistido en
 * `yjs_documents` de forma puntual, para dos casos:
 *  1) sembrar el Y.Doc con el contenido inicial al crear un fichero, para
 *     que el primer `fetch` de Hocuspocus no encuentre el documento vacío.
 *  2) sobreescribir el contenido si se edita por REST (fuera del canal de
 *     colaboración en vivo) — un colaborador con el fichero ya abierto no
 *     verá el cambio hasta reconectar; caso de uso secundario, no el flujo
 *     principal de edición.
 */
export async function seedYjsDocument(projectId: string, fileId: string, initialText: string): Promise<void> {
  const doc = new Y.Doc();
  doc.getText(YJS_TEXT_FIELD).insert(0, initialText);
  const state = Buffer.from(Y.encodeStateAsUpdate(doc));

  await prisma.yjsDocument.upsert({
    where: { fileId },
    create: { fileId, docName: yjsDocName(projectId, fileId), state },
    update: { state, docName: yjsDocName(projectId, fileId) }
  });
  doc.destroy();
}

/** Devuelve el texto actual del Y.Doc de un fichero, o null si aún no existe (nunca se abrió colaborativamente). */
export async function readYjsDocumentText(fileId: string): Promise<string | null> {
  const row = await prisma.yjsDocument.findUnique({ where: { fileId } });
  if (!row) return null;

  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(row.state));
  const text = doc.getText(YJS_TEXT_FIELD).toString();
  doc.destroy();
  return text;
}
