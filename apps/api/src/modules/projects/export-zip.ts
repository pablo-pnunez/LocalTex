import AdmZip from "adm-zip";
import { prisma } from "@localtex/db";
import * as files from "../files/service.js";

/** Añade los ficheros de un proyecto al zip, bajo `prefix` (vacío o acabado en «/»). */
export async function addProjectToZip(zip: AdmZip, projectId: string, prefix = ""): Promise<void> {
  for (const file of await files.listFiles(projectId)) {
    // Los .keep son marcadores de carpeta vacía: se exportan como entrada de directorio.
    if (file.path.endsWith("/.keep")) {
      zip.addFile(prefix + file.path.slice(0, -".keep".length), Buffer.alloc(0));
      continue;
    }
    zip.addFile(prefix + file.path, await files.getFileContent(projectId, file.id));
  }
}

/** Un nombre de proyecto no es un nombre de carpeta válido tal cual (barras, caracteres de control...). */
function folderName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim().replace(/^\.+/, "");
  return clean || "proyecto";
}

/**
 * Todos los proyectos de los que el usuario es propietario, en un solo .zip con
 * una carpeta por proyecto. Se va añadiendo proyecto a proyecto, pero adm-zip
 * mantiene el resultado en memoria: el tamaño máximo lo acota la cuota de
 * almacenamiento del usuario.
 */
export async function exportUserProjectsZip(userId: string): Promise<Buffer> {
  const owned = await prisma.project.findMany({
    where: { ownerId: userId },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" }
  });

  const zip = new AdmZip();
  const used = new Set<string>();
  for (const project of owned) {
    // Dos proyectos pueden llamarse igual: se numera la carpeta repetida.
    const base = folderName(project.name);
    let folder = base;
    for (let n = 2; used.has(folder.toLowerCase()); n++) folder = `${base} (${n})`;
    used.add(folder.toLowerCase());

    // Una carpeta vacía también cuenta, para que un proyecto sin ficheros no desaparezca.
    zip.addFile(`${folder}/`, Buffer.alloc(0));
    await addProjectToZip(zip, project.id, `${folder}/`);
  }
  return zip.toBuffer();
}
