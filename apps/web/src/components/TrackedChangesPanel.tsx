import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { trackedChangesApi } from "@localtex/api-client";
import type { TrackedChange } from "@localtex/shared-types";
import type { CollaborativeEditorHandle } from "./CollaborativeEditor.js";
import { useEffect, useState, type RefObject } from "react";

const KIND_LABEL: Record<TrackedChange["kind"], string> = { insert: "Añadido", delete: "Eliminado", replace: "Reemplazado" };
const MAX_PREVIEW = 120;

interface TrackedChangesPanelProps {
  projectId: string;
  fileId: string;
  editorRef: RefObject<CollaborativeEditorHandle>;
}

export function TrackedChangesPanel({ projectId, fileId, editorRef }: TrackedChangesPanelProps) {
  const queryClient = useQueryClient();

  // El texto de un cambio puede crecer/encogerse mientras se escribe sin que
  // cambie la lista del servidor — se refresca la vista previa periódicamente.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(t);
  }, []);

  const { data: changes } = useQuery({
    queryKey: ["tracked-changes", projectId, fileId],
    queryFn: () => trackedChangesApi.list(projectId, fileId)
  });
  const pending = changes?.filter((c) => c.status === "pending") ?? [];

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["tracked-changes", projectId, fileId] });

  // Aceptar un "insert" o rechazar un "delete" no toca el texto (ya está tal
  // cual debe quedar) — solo marca el estado. Aceptar un "delete" o rechazar
  // un "insert" sí requiere borrar ahora mismo ese rango del Y.Doc en vivo
  // (ver CollaborativeEditor.deleteYjsRange y el porqué en schema.prisma).
  function applyToDoc(change: TrackedChange, decision: "accepted" | "rejected") {
    const editor = editorRef.current;
    if (!editor) return;
    // Aceptar borra lo tachado (y un "replace" deja el texto nuevo); rechazar
    // borra lo añadido (y un "replace" recupera el texto original).
    const range =
      change.kind === "replace" && change.split
        ? decision === "accepted"
          ? editor.decodeAnchor({ from: change.anchor.from, to: change.split })
          : editor.decodeAnchor({ from: change.split, to: change.anchor.to })
        : (change.kind === "delete") === (decision === "accepted")
          ? editor.decodeAnchor(change.anchor)
          : null;
    if (range) editor.deleteYjsRange(range.from, range.to);
  }

  const accept = useMutation({
    mutationFn: (change: TrackedChange) => {
      applyToDoc(change, "accepted");
      return trackedChangesApi.accept(change.id);
    },
    onSuccess: invalidate
  });

  const reject = useMutation({
    mutationFn: (change: TrackedChange) => {
      applyToDoc(change, "rejected");
      return trackedChangesApi.reject(change.id);
    },
    onSuccess: invalidate
  });

  async function acceptAll() {
    for (const c of pending) {
      applyToDoc(c, "accepted");
      await trackedChangesApi.accept(c.id);
    }
    invalidate();
  }
  async function rejectAll() {
    for (const c of pending) {
      applyToDoc(c, "rejected");
      await trackedChangesApi.reject(c.id);
    }
    invalidate();
  }

  function highlight(c: TrackedChange) {
    const range = editorRef.current?.decodeAnchor(c.anchor);
    if (range) editorRef.current?.highlightRange(range.from, range.to);
  }
  function textOf(anchor: TrackedChange["anchor"]): string {
    const range = editorRef.current?.decodeAnchor(anchor);
    if (!range) return "";
    const text = editorRef.current?.getTextRange(range.from, range.to) ?? "";
    return text.length > MAX_PREVIEW ? `${text.slice(0, MAX_PREVIEW)}…` : text;
  }
  function previewOf(c: TrackedChange) {
    if (c.kind === "replace" && c.split) {
      return (
        <p className="track-change-text">
          <span className="track-change-text-delete">{textOf({ from: c.anchor.from, to: c.split }) || "…"}</span>
          {" → "}
          <span className="track-change-text-insert">{textOf({ from: c.split, to: c.anchor.to }) || "…"}</span>
        </p>
      );
    }
    return <p className={`track-change-text track-change-text-${c.kind}`}>{textOf(c.anchor) || "…"}</p>;
  }
  function clearHighlight() {
    editorRef.current?.clearHighlight();
  }

  return (
    <div className="comments-panel">
      <div className="comments-panel-header">
        <h3>Revisión</h3>
        {pending.length > 1 && (
          <div className="track-changes-bulk-actions">
            <button className="panel-action-button" onClick={() => void acceptAll()}>
              Aceptar todo
            </button>
            <button className="panel-action-button" onClick={() => void rejectAll()}>
              Rechazar todo
            </button>
          </div>
        )}
      </div>

      <ul className="comment-list">
        {pending.map((c) => (
          <li key={c.id} className="comment-item" onMouseEnter={() => highlight(c)} onMouseLeave={clearHighlight}>
            <div className="comment-meta">
              <strong>{c.authorName}</strong>
              <span className={`track-change-kind track-change-kind-${c.kind}`}>{KIND_LABEL[c.kind]}</span>
            </div>
            {previewOf(c)}
            <div className="comment-meta">
              <span>{new Date(c.createdAt).toLocaleString()}</span>
            </div>
            <div className="comment-actions track-change-actions">
              <button onClick={() => accept.mutate(c)} disabled={accept.isPending || reject.isPending}>
                Aceptar
              </button>
              <button onClick={() => reject.mutate(c)} disabled={accept.isPending || reject.isPending}>
                Rechazar
              </button>
            </div>
          </li>
        ))}
        {pending.length === 0 && <p className="comments-empty">Sin cambios pendientes de revisar en este fichero.</p>}
      </ul>
    </div>
  );
}
