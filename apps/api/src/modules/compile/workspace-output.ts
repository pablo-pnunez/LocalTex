import { constants } from "node:fs";
import { open, readlink, realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import { env } from "../../env.js";

interface ReadLimits {
  maxBytes: number;
  /** Primeros bytes que debe tener el fichero, si su tipo se conoce. */
  signature?: Buffer;
}

/**
 * Lee un fichero que apps/compiler dejó en el workspace de un job. Ese
 * contenedor ejecuta documentos no confiables: la ruta que indica solo se acepta
 * si, resueltos los enlaces simbólicos, sigue dentro del workspace y el fichero
 * es del tipo y tamaño esperados. Devuelve null en cualquier otro caso.
 */
export async function readWorkspaceFile(jobId: string, relativePath: string, limits: ReadLimits): Promise<Buffer | null> {
  try {
    // La carpeta del job se compone aquí: si el compilador la cambia por un
    // enlace, resolverla movería también el límite.
    const root = join(await realpath(env.WORKSPACES_PATH), jobId);
    // O_NONBLOCK: una tubería con ese nombre no debe dejar la lectura colgada.
    const file = await open(join(root, relativePath), constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      // Se comprueba el fichero ya abierto: mirar la ruta y abrirla después deja
      // un hueco para cambiarla por un enlace.
      const source = await readlink(`/proc/self/fd/${file.fd}`);
      if (!source.startsWith(root + sep)) return null;

      const info = await file.stat();
      if (!info.isFile() || info.size > limits.maxBytes) return null;

      const content = await file.readFile();
      const { signature } = limits;
      return !signature || content.subarray(0, signature.length).equals(signature) ? content : null;
    } finally {
      await file.close();
    }
  } catch (err) {
    console.error(`[compile] no se pudo leer "${relativePath}" del job ${jobId}:`, err);
    return null;
  }
}
