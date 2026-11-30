import * as Y from "yjs";
import { prisma } from "@localtex/db";
import { yjsDocName, YJS_TEXT_FIELD } from "@localtex/shared-types";

/**
 * El editor (CodeMirror) cuenta "\r\n" como un solo carácter y el Y.Doc como
 * dos: con finales de línea de Windows las posiciones se desajustan al editar.
 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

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
  doc.getText(YJS_TEXT_FIELD).insert(0, normalizeLineEndings(initialText));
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

/**
 * Pone al día ProjectFile.sizeBytes de los ficheros de texto (de él depende la
 * cuota). apps/collab lo mantiene al guardar; esto corrige los editados antes
 * de que lo hiciera. SQL directo para no alterar updatedAt.
 */
export async function syncTextFileSizes(): Promise<void> {
  const files = await prisma.projectFile.findMany({
    where: { type: { in: ["tex", "bib"] }, yjsDoc: { isNot: null } },
    select: { id: true, sizeBytes: true }
  });
  for (const file of files) {
    const text = await readYjsDocumentText(file.id);
    if (text === null) continue;
    const size = Buffer.byteLength(text);
    if (size !== file.sizeBytes) {
      await prisma.$executeRaw`UPDATE project_files SET "sizeBytes" = ${size} WHERE id = ${file.id}`;
    }
  }
}
