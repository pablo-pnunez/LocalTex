import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { versionsApi } from "@localtex/api-client";
import type { Version } from "@localtex/shared-types";
import { PromptDialog } from "./PromptDialog.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { AddIcon } from "./icons.js";

const KIND_LABEL: Record<Version["kind"], string> = { auto: "automático", manual: "manual" };

export function versionLabel(v: Version): string {
  return `${v.label ?? `Snapshot ${KIND_LABEL[v.kind]}`} (${new Date(v.createdAt).toLocaleString()})`;
}

interface VersionsPanelProps {
  projectId: string;
  fileId: string;
  /** Abre la comparación entre dos versiones como pestaña en el editor central (ver ProjectEditorPage). */
  onOpenDiff: (params: { fileId: string; from: Version; to: Version }) => void;
}

export function VersionsPanel({ projectId, fileId, onOpenDiff }: VersionsPanelProps) {
  const queryClient = useQueryClient();
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<Version | null>(null);

  const { data: versions } = useQuery({
    queryKey: ["versions", projectId, fileId],
    queryFn: () => versionsApi.list(projectId, fileId)
  });

  const saveVersion = useMutation({
    mutationFn: (label: string) => versionsApi.create(projectId, { fileId, label }),
    onSuccess: () => {
      setShowSaveDialog(false);
      void queryClient.invalidateQueries({ queryKey: ["versions", projectId, fileId] });
    }
  });

  const restore = useMutation({
    mutationFn: (versionId: string) => versionsApi.restore(versionId),
    // La restauración reescribe el Y.Doc en BD directamente (ver apps/api);
    // recargar es la forma más simple de que el editor colaborativo ya
    // abierto reconecte y recoja el contenido restaurado.
    onSuccess: () => window.location.reload(),
    onError: () => setRestoreCandidate(null)
  });

  return (
    <div className="versions-panel">
      <div className="versions-panel-header">
        <h3>Historial</h3>
        <button
          className="panel-action-button"
          onClick={() => setShowSaveDialog(true)}
          disabled={saveVersion.isPending}
          title="Guardar el estado actual como una nueva versión"
        >
          <AddIcon width={14} height={14} />
          Guardar
        </button>
      </div>

      {restore.error && <p className="form-error">{restore.error.message}</p>}

      <ul className="version-list">
        {versions?.map((v, i) => {
          const hasPrevious = i + 1 < versions.length;
          return (
            <li key={v.id} className={`version-item version-item-${v.kind}`}>
              <div className="version-meta">
                <strong>{v.label ?? `Snapshot ${KIND_LABEL[v.kind]}`}</strong>
                <span className={`version-badge version-badge-${v.kind}`}>{KIND_LABEL[v.kind]}</span>
              </div>
              <div className="version-sub">
                {v.createdByName ?? "Sistema"} · {new Date(v.createdAt).toLocaleString()}
              </div>
              <div className="version-actions">
                {hasPrevious && (
                  <button onClick={() => onOpenDiff({ fileId, from: versions[i + 1]!, to: v })}>Ver cambios</button>
                )}
                <button onClick={() => setRestoreCandidate(v)}>Restaurar</button>
              </div>
            </li>
          );
        })}
        {versions?.length === 0 && <p className="comments-empty">Sin versiones guardadas todavía.</p>}
      </ul>

      {showSaveDialog && (
        <PromptDialog
          title="Guardar versión"
          label="Nombre para esta versión"
          placeholder='p.ej. "Borrador enviado al director"'
          confirmLabel="Guardar"
          onSubmit={(label) => saveVersion.mutate(label)}
          onCancel={() => setShowSaveDialog(false)}
        />
      )}

      {restoreCandidate && (
        <ConfirmDialog
          title="Restaurar versión"
          message={`¿Restaurar el fichero al estado de "${restoreCandidate.label ?? "este snapshot"}"? Se creará una nueva versión con el estado actual antes de sobreescribir — no se pierde nada del historial.`}
          confirmLabel="Restaurar"
          onConfirm={() => restore.mutate(restoreCandidate.id)}
          onCancel={() => setRestoreCandidate(null)}
        />
      )}
    </div>
  );
}
