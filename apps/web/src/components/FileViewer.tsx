import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { filesApi } from "@localtex/api-client";
import type { ProjectFile } from "@localtex/shared-types";

interface FileViewerProps {
  projectId: string;
  file: ProjectFile;
}

function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Visor de ficheros que no son de texto (imagen/PDF/otros) — CollaborativeEditor solo sabe abrir .tex/.bib vía Yjs. */
export function FileViewer({ projectId, file }: FileViewerProps) {
  const { data: blob, isLoading, isError } = useQuery({
    queryKey: ["file-content", projectId, file.id, file.updatedAt],
    queryFn: () => filesApi.download(projectId, file.id)
  });

  // Un solo object URL por blob descargado, liberado en cuanto cambia o se desmonta.
  const objectUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  if (isLoading) {
    return (
      <div className="file-viewer file-viewer-message">
        <p>Cargando...</p>
      </div>
    );
  }

  if (isError || !objectUrl) {
    return (
      <div className="file-viewer file-viewer-message">
        <p>No se pudo cargar el fichero.</p>
      </div>
    );
  }

  if (file.type === "image") {
    return (
      <div className="file-viewer file-viewer-image">
        <img src={objectUrl} alt={file.path} />
      </div>
    );
  }

  if (file.type === "pdf") {
    return (
      <div className="file-viewer file-viewer-pdf">
        <embed src={objectUrl} type="application/pdf" />
      </div>
    );
  }

  return (
    <div className="file-viewer file-viewer-message">
      <p>No hay vista previa disponible para este fichero ({formatBytes(file.sizeBytes)}).</p>
      <a className="primary-button" href={objectUrl} download={basename(file.path)}>
        Descargar
      </a>
    </div>
  );
}
