import { createSmoothScroller } from "../lib/smooth-scroll.js";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as Y from "yjs";
import { HocuspocusProvider, type WebSocketStatus } from "@hocuspocus/provider";
import { useQueryClient } from "@tanstack/react-query";
import { Compartment, EditorState, Prec, RangeSet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, GutterMarker, gutterLineClass, keymap } from "@codemirror/view";
import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { basicSetup } from "codemirror";
import { indentWithTab } from "@codemirror/commands";
import { latexAutocompletion } from "../lib/latex-completion.js";
import { editorTheme } from "../lib/editor-theme.js";
import { useThemeStore } from "../lib/theme.js";
import { yCollab, yUndoManagerKeymap, ySyncAnnotation } from "y-codemirror.next";
import {
  yjsDocName,
  YJS_TEXT_FIELD,
  type CommentAnchor,
  type Comment as CommentDto,
  type CreateTrackedChangeRequest,
  type TrackedChange as TrackedChangeDto
} from "@localtex/shared-types";
import { getAccessToken, getCollabUrl, trackedChangesApi } from "@localtex/api-client";
import { uint8ToBase64, base64ToUint8 } from "../lib/base64.js";
import { colorForUser } from "../lib/awareness-colors.js";
import { CommentsIcon } from "./icons.js";
import { COLLAB_FLUSH_MESSAGE, COLLAB_FLUSHED_MESSAGE, registerCollabFlusher } from "../lib/collab-flush.js";

export type SyncStatus = "connecting" | "connected" | "disconnected";

export interface CollaborativeEditorHandle {
  /** Selección actual del editor en offsets de carácter, o null si no hay nada seleccionado. */
  getSelection(): { from: number; to: number } | null;
  /** Codifica un rango de offsets como ancla de comentario (posiciones relativas de Yjs en base64). */
  encodeAnchor(from: number, to: number): CommentAnchor;
  /** Decodifica un ancla de comentario a offsets actuales, o null si el rango ya no es resoluble (p.ej. texto borrado). */
  decodeAnchor(anchor: CommentAnchor): { from: number; to: number } | null;
  /** Desplaza el cursor/vista a un offset dado (usado al hacer click en un comentario). */
  scrollToOffset(offset: number): void;
  /** Desplaza el cursor/vista al inicio de una línea (1-based) — usado por la sincronización PDF→código. */
  scrollToLine(line: number): void;
  /** Pone una línea (1-based) arriba del todo, con desplazamiento suave y sin mover el cursor ni el foco — scroll sincronizado con el PDF. */
  scrollLineToTop(line: number, onFrame?: () => void): void;
  /**
   * Restaura al instante la línea superior visible guardada de una sesión anterior (sin mover cursor ni foco).
   * Devuelve false si el documento aún no tiene contenido (Yjs sin sincronizar) y hay que reintentarlo.
   */
  restoreScrollLine(line: number): boolean;
  /** Desplaza la vista y resalta un rango exacto de texto — usado al revisar un comentario concreto. */
  highlightRange(from: number, to: number): void;
  /** Quita el resaltado puesto por highlightRange. */
  clearHighlight(): void;
  /**
   * Envuelve la selección actual con `before`/`after` (p.ej. bold: "\\textbf{", "}").
   * Sin selección, inserta ambos y deja el cursor entre medias, listo para escribir.
   */
  wrapSelection(before: string, after: string): void;
  /** Inserta texto en la posición del cursor (o reemplazando la selección). Si `cursorOffset` se indica, el cursor queda ahí dentro del texto insertado; si no, al final. */
  insertAtCursor(text: string, cursorOffset?: number): void;
  /**
   * Borra directamente del Y.Text en vivo (sin pasar por CodeMirror ni por el
   * interceptor de "modo revisión"), para resolver un cambio del panel de
   * revisión: aceptar un "delete" pendiente, o rechazar un "insert" pendiente.
   * Ver TrackedChangesPanel.
   */
  deleteYjsRange(from: number, to: number): void;
  /** Texto actual del documento entre dos offsets (vacío si no hay editor). */
  getTextRange(from: number, to: number): string;
}

interface CollaborativeEditorProps {
  projectId: string;
  fileId: string;
  /** Ruta del fichero dentro del proyecto (p.ej. "secciones/intro.tex") — se reporta tal cual en onForwardSync, para consultar SyncTeX. */
  filePath: string;
  userId: string;
  userName: string;
  readOnly?: boolean;
  /** Ajuste de línea (word wrap) — ver la barra de ajustes bajo el editor. */
  lineWrap?: boolean;
  /** Comentarios del fichero — se usan solo para marcar en el margen qué líneas tienen comentarios, incluso con el panel de Comentarios cerrado. */
  comments?: CommentDto[];
  /** "Modo revisión" activo en esta sesión — ver el interruptor en la cabecera (ProjectEditorPage). Cuando está apagado, editar funciona como siempre. */
  trackChangesEnabled?: boolean;
  /** Cambios pendientes/resueltos del fichero, para decorarlos inline (subrayado = inserción, tachado = borrado). */
  trackedChanges?: TrackedChangeDto[];
  /** Errores de la última compilación en este fichero (línea 1-based + mensaje) — se marcan en la línea y en el margen. */
  errorLines?: { line: number; message: string }[];
  /** Se llama en cada scroll con la primera línea visible (1-based) — scroll sincronizado con el PDF. */
  onScrollLine?: (line: number) => void;
  /** Línea (1-based) del cursor propio, cada vez que cambia — presencia a nivel de proyecto (ver useProjectPresence). */
  onCursorLine?: (line: number) => void;
  /** El contenido del fichero está (true) o deja de estar (false, p.ej. al desmontar) sincronizado con el servidor — saltos a una línea. */
  onSyncedChange?: (synced: boolean) => void;
  onSyncStatusChange?: (status: SyncStatus) => void;
  /** Ctrl/Cmd + doble clic sobre una palabra: sincronización código→PDF. */
  onForwardSync?: (filePath: string, line: number, column: number) => void;
  /** Clic sobre el número de una línea con comentarios. */
  onCommentGutterClick?: () => void;
  /** Botón flotante "Comentar" tras seleccionar texto — reporta el rango seleccionado (offsets). */
  onRequestComment?: (from: number, to: number) => void;
}

// --- Marcado de líneas con comentarios, directamente sobre el número de
// línea ------------------------------------------------------------------
// `gutterLineClass` es el mecanismo nativo de CodeMirror para añadir una
// clase CSS a la celda de TODOS los márgenes (incluido el de números de
// línea) de una línea concreta — es el mismo mecanismo que usa CodeMirror
// para resaltar la línea activa, así que el número de línea en sí cambia de
// aspecto en vez de añadir una columna/punto aparte al lado.
const setCommentLinesEffect = StateEffect.define<RangeSet<GutterMarker>>();
const commentLinesField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setCommentLinesEffect)) value = effect.value;
    }
    return value;
  },
  provide: (f) => gutterLineClass.from(f)
});

class CommentLineMarker extends GutterMarker {
  elementClass: string;
  constructor(active: boolean) {
    super();
    this.elementClass = active ? "cm-comment-line-active" : "cm-comment-line-resolved";
  }
}
const activeLineMarker = new CommentLineMarker(true);
const resolvedLineMarker = new CommentLineMarker(false);

// --- Líneas con error de compilación --------------------------------------
// Decoración de línea (fondo + subrayado ondulado, mensaje en el tooltip) más
// una clase en el margen. Se mapea con los cambios para seguir a la línea
// mientras se edita hasta la siguiente compilación.
const setErrorLinesEffect = StateEffect.define<{ line: number; message: string }[]>();
class ErrorLineMarker extends GutterMarker {
  elementClass = "cm-compile-error-gutter";
}
const errorLineMarker = new ErrorLineMarker();
const errorLinesField = StateField.define<{ deco: DecorationSet; gutter: RangeSet<GutterMarker> }>({
  create: () => ({ deco: Decoration.none, gutter: RangeSet.empty }),
  update(value, tr) {
    if (tr.docChanged) value = { deco: value.deco.map(tr.changes), gutter: value.gutter.map(tr.changes) };
    for (const effect of tr.effects) {
      if (!effect.is(setErrorLinesEffect)) continue;
      const seen = new Set<number>();
      const deco = [];
      const gutter = [];
      for (const { line, message } of effect.value) {
        if (line < 1 || line > tr.state.doc.lines || seen.has(line)) continue;
        seen.add(line);
        const from = tr.state.doc.line(line).from;
        deco.push(Decoration.line({ class: "cm-compile-error-line", attributes: { title: message } }).range(from));
        gutter.push(errorLineMarker.range(from));
      }
      value = { deco: Decoration.set(deco, true), gutter: RangeSet.of(gutter, true) };
    }
    return value;
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    gutterLineClass.from(f, (v) => v.gutter)
  ]
});

// --- Resaltado del texto exacto de un comentario al revisarlo ------------
const setHighlightRangeEffect = StateEffect.define<{ from: number; to: number } | null>();
const highlightRangeField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    // Cualquier edición del documento limpia el resaltado — un rango exacto
    // de texto puede dejar de tener sentido en cuanto cambia el contenido.
    if (tr.docChanged) return Decoration.none;
    for (const effect of tr.effects) {
      if (effect.is(setHighlightRangeEffect)) {
        return effect.value
          ? Decoration.set([Decoration.mark({ class: "cm-comment-highlight" }).range(effect.value.from, effect.value.to)])
          : Decoration.none;
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f)
});

// --- Decoración inline de "modo revisión": subrayado para inserciones
// pendientes, tachado para borrados pendientes (el texto NUNCA se borra
// realmente hasta que se acepta, ver el transactionFilter más abajo) --------
const setTrackedChangeDecorationsEffect = StateEffect.define<DecorationSet>();
const trackedChangeDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setTrackedChangeDecorationsEffect)) deco = effect.value;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f)
});

/**
 * Efecto "de paso": el transactionFilter (más abajo) calcula, en coordenadas
 * del documento ya resultante, qué rangos ha insertado o bloqueado de borrar
 * en esta transacción local — y lo adjunta aquí para que el updateListener
 * (que corre después, cuando ytextRef ya refleja el cambio) cree los
 * TrackedChange correspondientes vía la API.
 */
interface TrackedEditPayload {
  inserts: { from: number; to: number }[];
  deletes: { from: number; to: number }[];
  /** Texto original tachado [from, split) seguido del nuevo [split, to) — un solo cambio. */
  replaces: { from: number; split: number; to: number }[];
}
const trackedEditEffect = StateEffect.define<TrackedEditPayload>();

interface SelectionBubbleState {
  x: number;
  y: number;
  from: number;
  to: number;
}

/**
 * Editor colaborativo en tiempo real: cada instancia abre su propia conexión
 * Hocuspocus (un Y.Doc por fichero, nombrado "${projectId}:${fileId}"), con
 * cursores en vivo vía el protocolo de awareness de Yjs (yCollab se encarga
 * de renderizarlos dentro de CodeMirror) y undo/redo colaborativo (cada
 * usuario deshace solo sus propios cambios).
 */
export const CollaborativeEditor = forwardRef<CollaborativeEditorHandle, CollaborativeEditorProps>(
  function CollaborativeEditor(
    {
      projectId,
      fileId,
      filePath,
      userId,
      userName,
      readOnly,
      lineWrap = true,
      comments,
      trackChangesEnabled = false,
      trackedChanges,
      errorLines,
      onScrollLine,
      onCursorLine,
      onSyncedChange,
      onSyncStatusChange,
      onForwardSync,
      onCommentGutterClick,
      onRequestComment
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const ydocRef = useRef<Y.Doc | null>(null);
    const ytextRef = useRef<Y.Text | null>(null);
    const [selectionBubble, setSelectionBubble] = useState<SelectionBubbleState | null>(null);
    const queryClient = useQueryClient();

    // Compartments de CodeMirror: permiten reconfigurar ajuste de línea y
    // editable/solo-lectura sin desmontar el editor (perdería la conexión
    // Yjs/undo). Ver los efectos más abajo que reaccionan a `lineWrap`/`readOnly`.
    // editableCompartmentRef es necesario porque `readOnly` depende de
    // `members`, que carga async — si se fijara solo al montar (como una
    // extensión estática), un editor/owner que entrara antes de que esa
    // consulta resolviera se quedaría en solo-lectura para siempre en ese
    // fichero, aunque el rol real ya hubiera llegado.
    const lineWrapCompartmentRef = useRef(new Compartment());
    const editableCompartmentRef = useRef(new Compartment());
    const themeCompartmentRef = useRef(new Compartment());
    const theme = useThemeStore((s) => s.theme);
    // Refs para leer siempre la última versión de props/estado desde dentro
    // de manejadores nativos de CodeMirror registrados una sola vez al montar
    // (evita cerrar sobre versiones obsoletas si el prop cambia de identidad).
    const smoothScrollerRef = useRef(createSmoothScroller());
    useEffect(() => () => smoothScrollerRef.current.cancel(), []);
    const onScrollLineRef = useRef(onScrollLine);
    onScrollLineRef.current = onScrollLine;
    const onCursorLineRef = useRef(onCursorLine);
    onCursorLineRef.current = onCursorLine;
    const onSyncedChangeRef = useRef(onSyncedChange);
    onSyncedChangeRef.current = onSyncedChange;
    const onForwardSyncRef = useRef(onForwardSync);
    onForwardSyncRef.current = onForwardSync;
    const onCommentGutterClickRef = useRef(onCommentGutterClick);
    onCommentGutterClickRef.current = onCommentGutterClick;
    const commentsRef = useRef(comments);
    commentsRef.current = comments;
    const trackChangesEnabledRef = useRef(trackChangesEnabled);
    trackChangesEnabledRef.current = trackChangesEnabled;
    const errorLinesRef = useRef(errorLines);
    errorLinesRef.current = errorLines;
    const trackedChangesRef = useRef(trackedChanges);
    trackedChangesRef.current = trackedChanges;
    // Qué líneas tienen comentario, calculado en recomputeCommentLines junto
    // con el RangeSet visual — se consulta al hacer clic en el margen, más
    // barato que iterar el RangeSet.
    const commentLinesByNumberRef = useRef<Map<number, boolean>>(new Map());

    // Recalcula qué líneas tienen comentarios (activos/resueltos) resolviendo
    // el ancla (posición relativa de Yjs) de cada uno contra el documento
    // actual, y lo publica al StateField del margen. Se llama tanto al
    // cambiar `comments` (prop) como en cada edición del documento.
    function recomputeCommentLines() {
      const view = viewRef.current;
      const ydoc = ydocRef.current;
      if (!view || !ydoc) return;
      const perLine = new Map<number, boolean>();
      for (const c of commentsRef.current ?? []) {
        try {
          const rel = Y.decodeRelativePosition(base64ToUint8(c.anchor.from));
          const abs = Y.createAbsolutePositionFromRelativePosition(rel, ydoc);
          if (!abs) continue;
          const index = Math.min(Math.max(abs.index, 0), view.state.doc.length);
          const lineNo = view.state.doc.lineAt(index).number;
          perLine.set(lineNo, perLine.get(lineNo) === true || !c.resolved);
        } catch {
          // ancla no resoluble (p.ej. texto borrado) — se ignora
        }
      }
      commentLinesByNumberRef.current = perLine;
      const ranges = [...perLine.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([lineNo, active]) => (active ? activeLineMarker : resolvedLineMarker).range(view.state.doc.line(lineNo).from));
      view.dispatch({ effects: setCommentLinesEffect.of(RangeSet.of(ranges)) });
    }
    const recomputeCommentLinesRef = useRef(recomputeCommentLines);
    recomputeCommentLinesRef.current = recomputeCommentLines;

    // Recalcula las decoraciones inline de "modo revisión" (subrayado en
    // inserciones pendientes, tachado en borrados pendientes) resolviendo el
    // ancla de cada TrackedChange contra el documento actual — mismo patrón
    // que recomputeCommentLines. Solo decora los pendientes: los ya
    // aceptados/rechazados no necesitan marca (el texto ya refleja la
    // decisión final).
    function recomputeTrackedChangeDecorations() {
      const view = viewRef.current;
      const ydoc = ydocRef.current;
      if (!view || !ydoc) return;
      const found: { from: number; to: number; kind: "insert" | "delete" }[] = [];
      for (const c of trackedChangesRef.current ?? []) {
        if (c.status !== "pending") continue;
        try {
          const relFrom = Y.decodeRelativePosition(base64ToUint8(c.anchor.from));
          const relTo = Y.decodeRelativePosition(base64ToUint8(c.anchor.to));
          const absFrom = Y.createAbsolutePositionFromRelativePosition(relFrom, ydoc);
          const absTo = Y.createAbsolutePositionFromRelativePosition(relTo, ydoc);
          if (absFrom && absTo && absTo.index <= absFrom.index && c.kind === "insert" && c.authorId === userId) {
            // Borré todo lo que había escrito en este cambio: ya no queda nada que revisar.
            if (!rejectingEmptyRef.current.has(c.id)) {
              rejectingEmptyRef.current.add(c.id);
              void trackedChangesApi
                .reject(c.id)
                .then(() => queryClient.invalidateQueries({ queryKey: ["tracked-changes", projectId, fileId] }));
            }
          }
          if (!absFrom || !absTo || absTo.index <= absFrom.index) continue;
          const from = Math.min(Math.max(absFrom.index, 0), view.state.doc.length);
          const to = Math.min(Math.max(absTo.index, from), view.state.doc.length);
          if (to <= from) continue;
          if (c.kind === "replace" && c.split) {
            const absSplit = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(base64ToUint8(c.split)), ydoc);
            const split = absSplit ? Math.min(Math.max(absSplit.index, from), to) : from;
            if (split > from) found.push({ from, to: split, kind: "delete" });
            if (to > split) found.push({ from: split, to, kind: "insert" });
          } else if (c.kind !== "replace") {
            found.push({ from, to, kind: c.kind });
          }
        } catch {
          // ancla no resoluble — se ignora
        }
      }
      // Decoration.set exige que los rangos estén ordenados por posición.
      found.sort((a, b) => a.from - b.from);
      const decorations = found.map((r) =>
        Decoration.mark({ class: r.kind === "insert" ? "cm-tracked-insert" : "cm-tracked-delete" }).range(r.from, r.to)
      );
      view.dispatch({ effects: setTrackedChangeDecorationsEffect.of(Decoration.set(decorations, true)) });
    }
    const recomputeTrackedChangeDecorationsRef = useRef(recomputeTrackedChangeDecorations);
    recomputeTrackedChangeDecorationsRef.current = recomputeTrackedChangeDecorations;

    // Inserciones propias aún sin reflejar en `trackedChanges` (la petición
    // de creación está en vuelo o el refetch no ha llegado). Sin esto, al
    // teclear rápido cada letra crearía su propio cambio antes de que el
    // primero aparezca en la lista.
    const localInsertsRef = useRef<{ anchor: CommentAnchor; id?: string }[]>([]);
    const rejectingEmptyRef = useRef<Set<string>>(new Set());

    function resolveAnchor(anchor: CommentAnchor): { from: number; to: number } | null {
      const ydoc = ydocRef.current;
      if (!ydoc) return null;
      try {
        const absFrom = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(base64ToUint8(anchor.from)), ydoc);
        const absTo = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(base64ToUint8(anchor.to)), ydoc);
        if (!absFrom || !absTo) return null;
        return { from: absFrom.index, to: absTo.index };
      } catch {
        return null;
      }
    }

    // Rangos (en el documento actual) de mis inserciones pendientes, ya
    // fusionados si se solapan o tocan. Escribir dentro o justo al final de
    // uno de ellos amplía ese mismo cambio; borrar dentro de uno borra de
    // verdad (solo se "protege" con tachado el texto que no es mío).
    function ownInsertRanges(): { from: number; to: number }[] {
      const list = trackedChangesRef.current ?? [];
      const serverIds = new Set(list.map((c) => c.id));
      localInsertsRef.current = localInsertsRef.current.filter((l) => !(l.id && serverIds.has(l.id)));
      // Solo cuenta la parte nueva: en un "replace" es [split, to).
      const anchors = list
        .filter((c) => (c.kind === "insert" || c.kind === "replace") && c.status === "pending" && c.authorId === userId)
        .map((c) => (c.kind === "replace" && c.split ? { from: c.split, to: c.anchor.to } : c.anchor));
      for (const l of localInsertsRef.current) anchors.push(l.anchor);
      const ranges = anchors
        .map(resolveAnchor)
        .filter((r): r is { from: number; to: number } => r !== null && r.to > r.from)
        .sort((a, b) => a.from - b.from);
      const merged: { from: number; to: number }[] = [];
      for (const r of ranges) {
        const last = merged[merged.length - 1];
        if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
        else merged.push({ ...r });
      }
      return merged;
    }
    const ownInsertRangesRef = useRef(ownInsertRanges);
    ownInsertRangesRef.current = ownInsertRanges;

    // Crea en el backend los TrackedChange resultantes de una edición local
    // en modo revisión (ver el transactionFilter, que calcula estos rangos
    // ya en coordenadas del documento resultante). "Disparar y olvidar": no
    // debe bloquear la escritura, y react-query ya deduplica/reordena.
    function handleTrackedEdit(payload: TrackedEditPayload) {
      const ytext = ytextRef.current;
      if (!ytext) return;
      const encode = (from: number, to: number): CommentAnchor => ({
        from: uint8ToBase64(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(ytext, from))),
        to: uint8ToBase64(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(ytext, to)))
      });
      const creations: (CreateTrackedChangeRequest & { localAnchor?: CommentAnchor })[] = [
        ...payload.inserts.map((r) => ({ kind: "insert" as const, anchor: encode(r.from, r.to) })),
        ...payload.deletes.map((r) => ({ kind: "delete" as const, anchor: encode(r.from, r.to) })),
        ...payload.replaces.map((r) => ({
          kind: "replace" as const,
          anchor: encode(r.from, r.to),
          split: encode(r.split, r.split).from,
          localAnchor: encode(r.split, r.to)
        }))
      ];
      if (creations.length === 0) return;
      void Promise.all(
        creations.map((input) => {
          const localAnchor = input.kind === "insert" ? input.anchor : input.localAnchor;
          const local = localAnchor ? { anchor: localAnchor } : null;
          if (local) localInsertsRef.current.push(local);
          const { localAnchor: _omit, ...body } = input;
          return trackedChangesApi.create(projectId, fileId, body).then((created) => {
            if (local) (local as { id?: string }).id = created.id;
          });
        })
      ).then(() => {
        void queryClient.invalidateQueries({ queryKey: ["tracked-changes", projectId, fileId] });
      });
    }
    const handleTrackedEditRef = useRef(handleTrackedEdit);
    handleTrackedEditRef.current = handleTrackedEdit;

    // Botón flotante "Comentar" sobre la selección actual — posición en
    // coordenadas de viewport (las mismas que devuelve coordsAtPos), para
    // poder renderizarlo con position:fixed sin depender de ningún offset.
    function updateSelectionBubble(view: EditorView) {
      const sel = view.state.selection.main;
      if (sel.empty) {
        setSelectionBubble(null);
        return;
      }
      const coords = view.coordsAtPos(sel.from);
      if (!coords) {
        setSelectionBubble(null);
        return;
      }
      setSelectionBubble({ x: coords.left, y: coords.top, from: sel.from, to: sel.to });
    }
    const updateSelectionBubbleRef = useRef(updateSelectionBubble);
    updateSelectionBubbleRef.current = updateSelectionBubble;

    useImperativeHandle(
      ref,
      () => ({
        getSelection() {
          const sel = viewRef.current?.state.selection.main;
          if (!sel || sel.empty) return null;
          return { from: sel.from, to: sel.to };
        },
        encodeAnchor(from, to) {
          const ytext = ytextRef.current!;
          const relFrom = Y.createRelativePositionFromTypeIndex(ytext, from);
          const relTo = Y.createRelativePositionFromTypeIndex(ytext, to);
          return {
            from: uint8ToBase64(Y.encodeRelativePosition(relFrom)),
            to: uint8ToBase64(Y.encodeRelativePosition(relTo))
          };
        },
        decodeAnchor(anchor) {
          const ydoc = ydocRef.current!;
          const relFrom = Y.decodeRelativePosition(base64ToUint8(anchor.from));
          const relTo = Y.decodeRelativePosition(base64ToUint8(anchor.to));
          const absFrom = Y.createAbsolutePositionFromRelativePosition(relFrom, ydoc);
          const absTo = Y.createAbsolutePositionFromRelativePosition(relTo, ydoc);
          if (!absFrom || !absTo) return null;
          return { from: absFrom.index, to: absTo.index };
        },
        scrollToOffset(offset) {
          const view = viewRef.current;
          if (!view) return;
          view.dispatch({
            selection: { anchor: offset },
            effects: EditorView.scrollIntoView(offset, { y: "center" })
          });
          view.focus();
        },
        scrollToLine(line) {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.min(Math.max(1, line), view.state.doc.lines);
          const offset = view.state.doc.line(clamped).from;
          view.dispatch({
            selection: { anchor: offset },
            effects: EditorView.scrollIntoView(offset, { y: "center" })
          });
          view.focus();
        },
        scrollLineToTop(line, onFrame) {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.min(Math.max(1, line), view.state.doc.lines);
          const block = view.lineBlockAt(view.state.doc.line(clamped).from);
          smoothScrollerRef.current.scrollTo(view.scrollDOM, block.top, onFrame);
        },
        restoreScrollLine(line) {
          const view = viewRef.current;
          if (!view || view.state.doc.length === 0) return false;
          const clamped = Math.min(Math.max(1, line), view.state.doc.lines);
          view.scrollDOM.scrollTop = view.lineBlockAt(view.state.doc.line(clamped).from).top;
          return true;
        },
        highlightRange(from, to) {
          const view = viewRef.current;
          if (!view) return;
          const clampedFrom = Math.min(Math.max(0, from), view.state.doc.length);
          const clampedTo = Math.min(Math.max(clampedFrom, to), view.state.doc.length);
          view.dispatch({
            effects: [
              setHighlightRangeEffect.of({ from: clampedFrom, to: clampedTo }),
              EditorView.scrollIntoView(clampedFrom, { y: "center" })
            ]
          });
        },
        clearHighlight() {
          viewRef.current?.dispatch({ effects: setHighlightRangeEffect.of(null) });
        },
        wrapSelection(before, after) {
          const view = viewRef.current;
          if (!view) return;
          const sel = view.state.selection.main;
          const selected = view.state.sliceDoc(sel.from, sel.to);
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: `${before}${selected}${after}` },
            selection: { anchor: sel.empty ? sel.from + before.length : sel.from + before.length + selected.length + after.length }
          });
          view.focus();
        },
        insertAtCursor(text, cursorOffset) {
          const view = viewRef.current;
          if (!view) return;
          const sel = view.state.selection.main;
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: text },
            selection: { anchor: sel.from + (cursorOffset ?? text.length) }
          });
          view.focus();
        },
        deleteYjsRange(from, to) {
          const ytext = ytextRef.current;
          if (!ytext || to <= from) return;
          ytext.delete(from, to - from);
        },
        getTextRange(from, to) {
          return ytextRef.current?.toString().slice(from, to) ?? "";
        }
      }),
      []
    );

    useEffect(() => {
      if (!containerRef.current) return;

      let lastCursorLine = 0;
      const reportCursorLine = (editorState: EditorState) => {
        const line = editorState.doc.lineAt(editorState.selection.main.head).number;
        if (line === lastCursorLine) return;
        lastCursorLine = line;
        onCursorLineRef.current?.(line);
      };

      const ydoc = new Y.Doc();
      ydocRef.current = ydoc;
      const ytext = ydoc.getText(YJS_TEXT_FIELD);
      ytextRef.current = ytext;

      let flushResolvers: Array<() => void> = [];
      const provider = new HocuspocusProvider({
        url: getCollabUrl(),
        name: yjsDocName(projectId, fileId),
        document: ydoc,
        token: getAccessToken() ?? "",
        // Por defecto Hocuspocus comparte una única conexión/identidad entre
        // pestañas del mismo origen vía BroadcastChannel (pensado para "el
        // mismo usuario con varias pestañas"). Aquí cada pestaña puede ser
        // una cuenta distinta (navegador compartido), así que cada una debe
        // abrir su propia conexión con su propia identidad de awareness.
        broadcast: false,
        onStateless: ({ payload }: { payload: string }) => {
          if (payload !== COLLAB_FLUSHED_MESSAGE) return;
          const resolvers = flushResolvers;
          flushResolvers = [];
          resolvers.forEach((resolve) => resolve());
        },
        onSynced: ({ state }: { state: boolean }) => {
          onSyncedChangeRef.current?.(state);
        },
        onStatus: ({ status }: { status: WebSocketStatus }) => {
          onSyncStatusChange?.(status === "connected" ? "connected" : status === "connecting" ? "connecting" : "disconnected");
        },
        // No debería ocurrir en uso normal (implica token expirado o
        // permisos revocados a media sesión) — vale la pena que quede en
        // consola para poder diagnosticarlo en un despliegue self-hosted.
        onAuthenticationFailed: (data: { reason: string }) => console.error("[collab] autenticación fallida:", data.reason)
      });

      // El mensaje viaja por el mismo WebSocket, en orden, detrás de las
      // actualizaciones pendientes: cuando el servidor responde "flushed", ya
      // ha guardado todo lo escrito hasta este momento.
      const unregisterFlusher = registerCollabFlusher(
        () =>
          new Promise<void>((resolve) => {
            if (!provider.isAuthenticated) return resolve();
            const timer = window.setTimeout(resolve, 3000);
            flushResolvers.push(() => {
              window.clearTimeout(timer);
              resolve();
            });
            provider.sendStateless(COLLAB_FLUSH_MESSAGE);
          })
      );

      // Nombre y color de los cursores remotos que pinta yCollab.
      provider.setAwarenessField("user", { userId, name: userName, color: colorForUser(userId) });

      // Deshacer/rehacer colaborativo: por defecto Y.UndoManager solo deshace
      // transacciones locales (no las de otros colaboradores sincronizadas por red).
      const undoManager = new Y.UndoManager(ytext);

      const state = EditorState.create({
        doc: ytext.toString(),
        extensions: [
          basicSetup,
          // basicSetup no enlaza Tab por accesibilidad; Tab/Shift+Tab indentan y
          // desindentan (la selección completa si hay varias líneas).
          keymap.of([indentWithTab]),
          themeCompartmentRef.current.of(editorTheme(useThemeStore.getState().theme)),
          StreamLanguage.define(stex),
          latexAutocompletion,
          lineWrapCompartmentRef.current.of(lineWrap ? EditorView.lineWrapping : []),
          editableCompartmentRef.current.of(EditorView.editable.of(!readOnly)),
          commentLinesField,
          highlightRangeField,
          trackedChangeDecorationsField,
          errorLinesField,
          // "Modo revisión": intercepta cada transacción LOCAL (nunca las que
          // yCollab genera para reflejar un cambio remoto — se distinguen por
          // ySyncAnnotation) ANTES de que le llegue a yCollab. Un borrado se
          // reescribe para no borrar nada (el texto original se conserva,
          // decorado como tachado); si además había texto escrito encima de
          // la selección, se inserta tal cual justo después del tramo
          // conservado. yCollab, que corre después en el pipeline, solo llega
          // a ver la transacción ya reescrita — así nunca llega a borrar nada
          // en el Y.Text mientras el modo esté activo.
          EditorState.transactionFilter.of((tr) => {
            if (!tr.docChanged || !trackChangesEnabledRef.current) return tr;
            if (tr.annotation(ySyncAnnotation) !== undefined) return tr; // reflejo de un cambio remoto — no tocar

            const own = ownInsertRangesRef.current();
            const newChanges: { from: number; to: number; insert?: string }[] = [];
            const blocked: { from: number; to: number }[] = [];
            const typed: { pos: number; len: number; merged: boolean }[] = [];
            let lastFrom = 0;
            let lastTo = 0;

            tr.changes.iterChanges((fromA, toA, _fromB, _toB, insertedText) => {
              const insertStr = insertedText.toString();
              lastFrom = fromA;
              lastTo = toA;
              if (toA > fromA) {
                // Lo que caiga dentro de mis inserciones pendientes se borra de
                // verdad (acorta el cambio); el resto se conserva, tachado.
                let cursor = fromA;
                for (const r of own) {
                  const s = Math.max(r.from, fromA);
                  const e = Math.min(r.to, toA);
                  if (e <= s) continue;
                  if (s > cursor) blocked.push({ from: cursor, to: s });
                  newChanges.push({ from: s, to: e });
                  cursor = e;
                }
                if (cursor < toA) blocked.push({ from: cursor, to: toA });
              }
              if (insertStr.length > 0) {
                newChanges.push({ from: toA, to: toA, insert: insertStr });
                // Dentro de (o justo al final de) una inserción propia el texto
                // ya forma parte de ese cambio: no se crea otro.
                const merged = toA === fromA && own.some((r) => toA > r.from && toA <= r.to);
                typed.push({ pos: toA, len: insertStr.length, merged });
              }
            });

            const map = tr.startState.changes(newChanges);
            // Texto escrito justo detrás de texto protegido (seleccionar y
            // escribir encima) = un único cambio "reemplazo", no dos.
            const inserts: { from: number; to: number }[] = [];
            const replaces: { from: number; split: number; to: number }[] = [];
            const usedBlocked = new Set<number>();
            for (const t of typed) {
              if (t.merged) continue;
              const from = map.mapPos(t.pos, -1);
              const bi = blocked.findIndex((b) => b.to === t.pos);
              if (bi !== -1) {
                usedBlocked.add(bi);
                replaces.push({ from: map.mapPos(blocked[bi]!.from, 1), split: from, to: from + t.len });
              } else {
                inserts.push({ from, to: from + t.len });
              }
            }
            const deletes = blocked
              .filter((_, i) => !usedBlocked.has(i))
              .map((r) => ({ from: map.mapPos(r.from, 1), to: map.mapPos(r.to, -1) }));

            let cursorPos: number;
            if (typed.length > 0) {
              cursorPos = map.mapPos(typed[typed.length - 1]!.pos, 1);
            } else {
              const sel = tr.startState.selection.main;
              const backwards = sel.empty && sel.head === lastTo;
              cursorPos = backwards ? map.mapPos(lastFrom, -1) : map.mapPos(lastTo, 1);
            }

            return {
              changes: newChanges,
              selection: { anchor: cursorPos },
              effects: [...tr.effects, trackedEditEffect.of({ inserts, deletes, replaces })]
            };
          }),
          yCollab(ytext, provider.awareness, { undoManager }),
          // Prioridad máxima: sin esto, basicSetup capturaría Ctrl+Z/Ctrl+Y
          // con su propio historial local (no colaborativo, incompatible
          // con el Y.Doc compartido). yUndoManagerKeymap opera sobre el
          // undoManager real de Yjs (deshace solo los cambios propios).
          Prec.highest(keymap.of(yUndoManagerKeymap)),
          EditorView.domEventHandlers({
            // Ctrl/Cmd + doble clic sobre una palabra: sincronización
            // código→PDF (ver PdfPreview.tsx para la dirección inversa).
            dblclick(event, view) {
              if (!(event.ctrlKey || event.metaKey) || !onForwardSyncRef.current) return;
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos === null) return;
              const line = view.state.doc.lineAt(pos);
              onForwardSyncRef.current(filePath, line.number, pos - line.from + 1);
            }
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              recomputeCommentLinesRef.current();
              recomputeTrackedChangeDecorationsRef.current();
              // El texto puede llegar de Yjs después del montaje: si hay
              // errores pendientes y aún no se pudo marcar ninguno, reintenta.
              if (errorLinesRef.current?.length && update.state.field(errorLinesField).deco.size === 0) {
                queueMicrotask(() => view.dispatch({ effects: setErrorLinesEffect.of(errorLinesRef.current ?? []) }));
              }
            }
            if (update.selectionSet || update.docChanged || update.geometryChanged) {
              updateSelectionBubbleRef.current(update.view);
            }
            if (update.selectionSet || update.docChanged) reportCursorLine(update.state);
            for (const tr of update.transactions) {
              for (const effect of tr.effects) {
                if (effect.is(trackedEditEffect)) handleTrackedEditRef.current(effect.value);
              }
            }
          })
        ]
      });

      const view = new EditorView({ state, parent: containerRef.current });
      viewRef.current = view;
      reportCursorLine(view.state);
      recomputeCommentLinesRef.current();
      recomputeTrackedChangeDecorationsRef.current();
      view.dispatch({ effects: setErrorLinesEffect.of(errorLinesRef.current ?? []) });

      // El botón flotante debe seguir a la selección (o desaparecer) también
      // al hacer scroll, que no siempre dispara un update de CodeMirror.
      const scroller = view.scrollDOM;
      const onScroll = () => {
        updateSelectionBubbleRef.current(view);
        if (onScrollLineRef.current) {
          const block = view.lineBlockAtHeight(scroller.scrollTop);
          onScrollLineRef.current(view.state.doc.lineAt(block.from).number);
        }
      };
      scroller.addEventListener("scroll", onScroll, { passive: true });

      // Clic en el número de una línea marcada (ver commentLinesField): abre
      // el panel de Comentarios. Listener nativo en fase de CAPTURA (no la
      // extensión domEventHandlers de CodeMirror, que se registra en fase de
      // burbuja): el manejador interno del propio margen de números detiene
      // la propagación del mousedown al seleccionar la línea, así que un
      // handler en fase de burbuja nunca llega a verlo — uno en captura sí,
      // porque se ejecuta antes de que el evento alcance ese elemento interno.
      const onGutterMouseDown = (event: MouseEvent) => {
        if (!onCommentGutterClickRef.current) return;
        const target = event.target as HTMLElement;
        if (!target.closest(".cm-gutterElement")) return;
        const contentRect = view.contentDOM.getBoundingClientRect();
        const pos = view.posAtCoords({ x: contentRect.left + 2, y: event.clientY });
        if (pos === null) return;
        const lineNo = view.state.doc.lineAt(pos).number;
        if (commentLinesByNumberRef.current.has(lineNo)) onCommentGutterClickRef.current();
      };
      view.dom.addEventListener("mousedown", onGutterMouseDown, { capture: true });

      return () => {
        scroller.removeEventListener("scroll", onScroll);
        view.dom.removeEventListener("mousedown", onGutterMouseDown, { capture: true });
        view.destroy();
        undoManager.destroy();
        unregisterFlusher();
        onSyncedChangeRef.current?.(false);
        provider.destroy();
        ydoc.destroy();
        viewRef.current = null;
        ydocRef.current = null;
        ytextRef.current = null;
        setSelectionBubble(null);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- se remonta explícitamente vía key={fileId} en el padre
    }, [projectId, fileId]);

    useEffect(() => {
      viewRef.current?.dispatch({
        effects: lineWrapCompartmentRef.current.reconfigure(lineWrap ? EditorView.lineWrapping : [])
      });
    }, [lineWrap]);

    useEffect(() => {
      viewRef.current?.dispatch({
        effects: editableCompartmentRef.current.reconfigure(EditorView.editable.of(!readOnly))
      });
    }, [readOnly]);

    useEffect(() => {
      viewRef.current?.dispatch({
        effects: themeCompartmentRef.current.reconfigure(editorTheme(theme))
      });
    }, [theme]);

    useEffect(() => {
      recomputeCommentLinesRef.current();
    }, [comments]);

    useEffect(() => {
      recomputeTrackedChangeDecorationsRef.current();
    }, [trackedChanges]);

    useEffect(() => {
      viewRef.current?.dispatch({ effects: setErrorLinesEffect.of(errorLines ?? []) });
    }, [errorLines]);

    return (
      <>
        <div ref={containerRef} className="code-editor" />
        {selectionBubble && (
          <button
            className="comment-selection-bubble"
            style={{ left: selectionBubble.x, top: selectionBubble.y }}
            // Evita que el mousedown sobre el botón quite el foco del editor
            // y colapse la selección antes de que el clic llegue a dispararse.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onRequestComment?.(selectionBubble.from, selectionBubble.to);
              setSelectionBubble(null);
            }}
          >
            <CommentsIcon width={14} height={14} />
            Comentar
          </button>
        )}
      </>
    );
  }
);
