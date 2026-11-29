import { useEffect, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { commentsApi } from "@localtex/api-client";
import type { CollaborativeEditorHandle } from "./CollaborativeEditor.js";
import { AddIcon } from "./icons.js";

interface CommentsPanelProps {
  projectId: string;
  fileId: string;
  currentUserId: string;
  editorRef: RefObject<CollaborativeEditorHandle>;
  /**
   * Borrador iniciado fuera del panel — desde el botón flotante "Comentar"
   * que aparece sobre una selección en el editor (ver CollaborativeEditor).
   * Se aplica una vez y se avisa al padre para que lo limpie, así no se
   * reabre solo si el usuario cierra el formulario y vuelve a este panel.
   */
  externalDraft?: { from: number; to: number } | null;
  onExternalDraftConsumed?: () => void;
}

export function CommentsPanel({ projectId, fileId, currentUserId, editorRef, externalDraft, onExternalDraftConsumed }: CommentsPanelProps) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<{ from: number; to: number } | null>(null);
  const [draftText, setDraftText] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [selectionHint, setSelectionHint] = useState(false);

  useEffect(() => {
    if (!externalDraft) return;
    setSelectionHint(false);
    setDraft(externalDraft);
    onExternalDraftConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onExternalDraftConsumed no debe re-disparar esto, solo el propio draft
  }, [externalDraft]);

  const { data: comments } = useQuery({
    queryKey: ["comments", projectId, fileId],
    queryFn: () => commentsApi.list(projectId, fileId)
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["comments", projectId, fileId] });

  const createComment = useMutation({
    mutationFn: () => {
      const anchor = editorRef.current!.encodeAnchor(draft!.from, draft!.to);
      return commentsApi.create(projectId, fileId, { anchor, content: draftText });
    },
    onSuccess: () => {
      setDraft(null);
      setDraftText("");
      invalidate();
    }
  });

  const toggleResolved = useMutation({
    mutationFn: ({ id, resolved }: { id: string; resolved: boolean }) => commentsApi.setResolved(id, resolved),
    onSuccess: invalidate
  });

  const removeComment = useMutation({
    mutationFn: (id: string) => commentsApi.remove(id),
    onSuccess: invalidate
  });

  const reply = useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) => commentsApi.reply(id, content),
    onSuccess: (_data, vars) => {
      setReplyDrafts((d) => ({ ...d, [vars.id]: "" }));
      invalidate();
    }
  });

  function onStartComment() {
    const selection = editorRef.current?.getSelection();
    if (!selection) {
      setSelectionHint(true);
      return;
    }
    setSelectionHint(false);
    setDraft(selection);
  }

  // Resalta en el editor el texto exacto sobre el que está anclado un
  // comentario (no solo su línea) — al pasar el ratón por la tarjeta, o al
  // pulsar "ir al texto".
  function highlightComment(c: NonNullable<typeof comments>[number]) {
    const range = editorRef.current?.decodeAnchor(c.anchor);
    if (range) editorRef.current?.highlightRange(range.from, range.to);
  }
  function clearCommentHighlight() {
    editorRef.current?.clearHighlight();
  }

  return (
    <div className="comments-panel">
      <div className="comments-panel-header">
        <h3>Comentarios</h3>
        <button className="panel-action-button" onClick={onStartComment} title="Comentar la selección actual del editor">
          <AddIcon width={14} height={14} />
          Comentar
        </button>
      </div>

      {selectionHint && !draft && (
        <p className="form-error">Selecciona primero el texto que quieres comentar en el editor.</p>
      )}

      {draft && (
        <form
          className="comment-draft-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (draftText.trim()) createComment.mutate();
          }}
        >
          <textarea
            autoFocus
            placeholder="Escribe tu comentario..."
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
          />
          <div className="comment-draft-actions">
            <button type="button" onClick={() => setDraft(null)}>
              Cancelar
            </button>
            <button type="submit" disabled={createComment.isPending}>
              Publicar
            </button>
          </div>
        </form>
      )}

      <ul className="comment-list">
        {comments?.map((c) => (
          <li
            key={c.id}
            className={c.resolved ? "comment-item resolved" : "comment-item"}
            onMouseEnter={() => highlightComment(c)}
            onMouseLeave={clearCommentHighlight}
          >
            <div className="comment-meta">
              <strong>{c.authorName}</strong>
              <button className="link-button" onClick={() => highlightComment(c)}>
                ir al texto
              </button>
            </div>
            <p>{c.content}</p>

            {c.replies.map((r) => (
              <div key={r.id} className="comment-reply">
                <strong>{r.authorName}:</strong> {r.content}
              </div>
            ))}

            <div className="comment-actions">
              <button onClick={() => toggleResolved.mutate({ id: c.id, resolved: !c.resolved })}>
                {c.resolved ? "Reabrir" : "Resolver"}
              </button>
              {c.authorId === currentUserId && (
                <button onClick={() => removeComment.mutate(c.id)}>Borrar</button>
              )}
            </div>

            <form
              className="comment-reply-form"
              onSubmit={(e) => {
                e.preventDefault();
                const content = replyDrafts[c.id]?.trim();
                if (content) reply.mutate({ id: c.id, content });
              }}
            >
              <input
                placeholder="Responder..."
                value={replyDrafts[c.id] ?? ""}
                onChange={(e) => setReplyDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
              />
            </form>
          </li>
        ))}
        {comments?.length === 0 && <p className="comments-empty">Sin comentarios en este fichero.</p>}
      </ul>
    </div>
  );
}
