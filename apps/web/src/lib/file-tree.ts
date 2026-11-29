import type { ProjectFile } from "@localtex/shared-types";

/**
 * El backend no modela carpetas como entidad propia — solo ficheros con una
 * `path` que puede contener "/". Una carpeta "existe" implícitamente por ser
 * prefijo de la ruta de algún fichero. Para poder crear una carpeta vacía
 * desde la UI (como en Overleaf) sin tocar el esquema, se sube un fichero
 * marcador oculto "<carpeta>/.keep" (mismo patrón que .gitkeep) — este árbol
 * construye la estructura de carpetas a partir de esos prefijos y omite el
 * marcador de la lista de ficheros mostrada.
 */
export const FOLDER_MARKER_FILENAME = ".keep";

/**
 * Ficheros auxiliares de LaTeX (generados al compilar) o "de sistema" que
 * pueden colarse en un ZIP importado — se ocultan por defecto en el árbol
 * (ver el botón "⋮" del panel de Ficheros) para no llenarlo de ruido.
 */
const HIDDEN_EXTENSIONS = new Set([
  "aux", "log", "out", "toc", "lof", "lot", "fls", "fdb_latexmk",
  "bbl", "blg", "bcf", "nav", "snm", "vrb", "idx", "ilg", "ind",
  "glo", "gls", "glg", "acn", "acr", "alg", "loe", "xdy", "brf", "dvi", "run.xml"
]);

export function isHiddenFile(path: string): boolean {
  const name = path.split("/").pop() ?? path;
  if (name === FOLDER_MARKER_FILENAME) return false; // los marcadores de carpeta se gestionan aparte
  if (name.startsWith(".")) return true; // dotfiles (.gitignore, .DS_Store residual, etc.)
  const lower = name.toLowerCase();
  if (lower.endsWith(".synctex.gz")) return true;
  const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : "";
  return HIDDEN_EXTENSIONS.has(ext);
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: "folder" | "file";
  file?: ProjectFile;
  children?: FileTreeNode[];
}

export function buildFileTree(files: ProjectFile[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    const isFolderMarker = parts[parts.length - 1] === FOLDER_MARKER_FILENAME;

    let level = root;
    let currentPath = "";

    parts.forEach((part, i) => {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isLast = i === parts.length - 1;

      if (isLast) {
        if (isFolderMarker) return; // solo sirve para que existan sus carpetas padre, no se muestra
        let node = level.find((n) => n.type === "file" && n.name === part);
        if (!node) {
          node = { name: part, path: currentPath, type: "file", file };
          level.push(node);
        } else {
          node.file = file;
        }
        return;
      }

      let folder = level.find((n) => n.type === "folder" && n.name === part);
      if (!folder) {
        folder = { name: part, path: currentPath, type: "folder", children: [] };
        level.push(folder);
      }
      level = folder.children!;
    });
  }

  sortTree(root);
  return root;
}

function sortTree(nodes: FileTreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const node of nodes) {
    if (node.children) sortTree(node.children);
  }
}
