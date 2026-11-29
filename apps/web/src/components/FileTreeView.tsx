import { useEffect, useState, type DragEvent } from "react";
import type { ProjectFile } from "@localtex/shared-types";
import { buildFileTree, isHiddenFile, type FileTreeNode } from "../lib/file-tree.js";
import { PencilIcon, TrashIcon, FolderGlyph, FileGlyph, ChevronIcon, StarOutlineIcon, UnwrapIcon, MoreIcon, DownloadArrowIcon } from "./icons.js";

export interface RenameTarget {
  kind: "file" | "folder";
  path: string;
  currentName: string;
  fileId?: string;
}

export interface DeleteTarget {
  kind: "file" | "folder";
  path: string;
  name: string;
  fileId?: string;
}

export interface UnwrapTarget {
  path: string;
  name: string;
}

interface FileTreeViewProps {
  files: ProjectFile[];
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onUploadFiles: (files: File[], folderPath?: string) => void;
  onRequestRename: (target: RenameTarget) => void;
  onRequestDelete: (target: DeleteTarget) => void;
  onSetMainFile: (fileId: string) => void;
  onRequestUnwrap: (target: UnwrapTarget) => void;
  onDownloadFile: (file: ProjectFile) => void;
  /** Ficheros auxiliares/de sistema (.aux, .log, dotfiles...) — ocultos salvo que se active desde el menú "⋮" del panel. */
  showHiddenFiles?: boolean;
  readOnly?: boolean;
}

export function FileTreeView({
  files,
  selectedFileId,
  onSelectFile,
  onUploadFiles,
  onRequestRename,
  onRequestDelete,
  onSetMainFile,
  onRequestUnwrap,
  onDownloadFile,
  showHiddenFiles,
  readOnly
}: FileTreeViewProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragOverPath, setDragOverPath] = useState<string | "root" | null>(null);
  // Menú "⋮" abierto (identificado por la ruta de su fila); se cierra al hacer clic fuera.
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  useEffect(() => {
    if (!openMenu) return;
    function onDocClick(e: MouseEvent) {
      if (!(e.target as HTMLElement).closest(".row-menu")) setOpenMenu(null);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [openMenu]);
  const visibleFiles = showHiddenFiles ? files : files.filter((f) => !isHiddenFile(f.path));
  const tree = buildFileTree(visibleFiles);

  function toggleCollapse(path: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function makeDropHandlers(folderPath: string | undefined, dragKey: string | "root") {
    if (readOnly) return {};
    return {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOverPath(dragKey);
      },
      onDragLeave: (e: DragEvent) => {
        e.stopPropagation();
        setDragOverPath((current) => (current === dragKey ? null : current));
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOverPath(null);
        const dropped = Array.from(e.dataTransfer.files);
        if (dropped.length > 0) onUploadFiles(dropped, folderPath);
      }
    };
  }

  function renderNode(node: FileTreeNode, depth: number) {
    // 6px de base: alinea la fila con el título del panel (ver .file-tree en styles.css).
    const indent = { paddingLeft: `${depth * 14 + 6}px` };

    if (node.type === "file") {
      return (
        <li key={node.path} className="file-row">
          <button
            className={node.file!.id === selectedFileId ? "file-item active" : "file-item"}
            style={indent}
            onClick={() => onSelectFile(node.file!.id)}
          >
            <span className="folder-caret" aria-hidden="true" />
            <FileGlyph type={node.file!.type} className={`file-icon file-icon-${node.file!.type}`} aria-hidden="true" />
            <span className="file-item-label">{node.name}</span>
            {node.file!.isMainFile && (
              <span className="file-main-mark" title="Fichero principal" role="img" aria-label="Fichero principal">
                <StarOutlineIcon width={13} height={13} fill="currentColor" aria-hidden="true" />
              </span>
            )}
          </button>
          <span className={openMenu === node.path ? "row-actions open" : "row-actions"}>
            <div className="row-menu">
              <button
                className="row-action-button"
                title="Más opciones"
                aria-label="Más opciones del fichero"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenu((cur) => (cur === node.path ? null : node.path));
                }}
              >
                <MoreIcon width={14} height={14} />
              </button>
              {openMenu === node.path && (
                <div className="file-tree-menu-dropdown row-menu-dropdown">
                  {!readOnly && node.file!.type === "tex" && !node.file!.isMainFile && (
                    <button
                      className="file-tree-menu-item"
                      onClick={() => {
                        setOpenMenu(null);
                        onSetMainFile(node.file!.id);
                      }}
                    >
                      <StarOutlineIcon width={14} height={14} />
                      Marcar como principal
                    </button>
                  )}
                  <button
                    className="file-tree-menu-item"
                    onClick={() => {
                      setOpenMenu(null);
                      onDownloadFile(node.file!);
                    }}
                  >
                    <DownloadArrowIcon width={14} height={14} />
                    Descargar
                  </button>
                  {!readOnly && (
                    <>
                      <button
                        className="file-tree-menu-item"
                        onClick={() => {
                          setOpenMenu(null);
                          onRequestRename({ kind: "file", path: node.path, currentName: node.name, fileId: node.file!.id });
                        }}
                      >
                        <PencilIcon width={14} height={14} />
                        Renombrar
                      </button>
                      <button
                        className="file-tree-menu-item danger"
                        onClick={() => {
                          setOpenMenu(null);
                          onRequestDelete({ kind: "file", path: node.path, name: node.name, fileId: node.file!.id });
                        }}
                      >
                        <TrashIcon width={14} height={14} />
                        Borrar
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </span>
        </li>
      );
    }

    const isCollapsed = collapsed.has(node.path);
    return (
      <li key={node.path} className="folder-row">
        <button
          className={dragOverPath === node.path ? "folder-item drag-over" : "folder-item"}
          style={indent}
          onClick={() => toggleCollapse(node.path)}
          {...makeDropHandlers(node.path, node.path)}
        >
          <span className={isCollapsed ? "folder-caret" : "folder-caret open"} aria-hidden="true">
            <ChevronIcon />
          </span>
          <FolderGlyph open={!isCollapsed} className="file-icon" aria-hidden="true" />
          <span className="file-item-label">{node.name}</span>
        </button>
        {!readOnly && (
          <span className="row-actions">
            <button
              className="row-action-button"
              title="Extraer contenido a la carpeta superior"
              aria-label="Extraer contenido a la carpeta superior"
              onClick={(e) => {
                e.stopPropagation();
                onRequestUnwrap({ path: node.path, name: node.name });
              }}
            >
              <UnwrapIcon width={13} height={13} />
            </button>
            <button
              className="row-action-button"
              title="Renombrar carpeta"
              aria-label="Renombrar carpeta"
              onClick={(e) => {
                e.stopPropagation();
                onRequestRename({ kind: "folder", path: node.path, currentName: node.name });
              }}
            >
              <PencilIcon width={13} height={13} />
            </button>
            <button
              className="row-action-button"
              title="Borrar carpeta"
              aria-label="Borrar carpeta"
              onClick={(e) => {
                e.stopPropagation();
                onRequestDelete({ kind: "folder", path: node.path, name: node.name });
              }}
            >
              <TrashIcon width={13} height={13} />
            </button>
          </span>
        )}
        {!isCollapsed && <ul>{node.children!.map((child) => renderNode(child, depth + 1))}</ul>}
      </li>
    );
  }

  return (
    <div className={dragOverPath === "root" ? "file-tree drag-over" : "file-tree"} {...makeDropHandlers(undefined, "root")}>
      <ul>{tree.map((node) => renderNode(node, 0))}</ul>
      {files.length === 0 && <p className="file-tree-empty">Arrastra ficheros aquí o crea uno nuevo.</p>}
      {files.length > 0 && visibleFiles.length === 0 && (
        <p className="file-tree-empty">Todos los ficheros están ocultos — actívalos desde el menú "⋮".</p>
      )}
    </div>
  );
}
