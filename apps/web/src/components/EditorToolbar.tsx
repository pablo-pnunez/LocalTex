import { useState, type RefObject } from "react";
import type { CollaborativeEditorHandle } from "./CollaborativeEditor.js";

interface EditorToolbarProps {
  editorRef: RefObject<CollaborativeEditorHandle>;
  disabled?: boolean;
  trackChangesEnabled: boolean;
  onToggleTrackChanges: () => void;
  onCompile: () => void;
  compiling: boolean;
  compileDisabled: boolean;
}

const SYMBOLS: { label: string; insert: string }[] = [
  { label: "α", insert: "\\alpha" },
  { label: "β", insert: "\\beta" },
  { label: "λ", insert: "\\lambda" },
  { label: "π", insert: "\\pi" },
  { label: "Σ", insert: "\\sum" },
  { label: "∫", insert: "\\int" },
  { label: "∞", insert: "\\infty" },
  { label: "±", insert: "\\pm" },
  { label: "≤", insert: "\\leq" },
  { label: "≥", insert: "\\geq" },
  { label: "→", insert: "\\rightarrow" },
  { label: "∈", insert: "\\in" }
];

/** Barra de formato tipo Overleaf: envuelve la selección con comandos LaTeX o inserta snippets/símbolos en el cursor. */
export function EditorToolbar({
  editorRef,
  disabled,
  trackChangesEnabled,
  onToggleTrackChanges,
  onCompile,
  compiling,
  compileDisabled
}: EditorToolbarProps) {
  const [symbolsOpen, setSymbolsOpen] = useState(false);

  function wrap(before: string, after: string) {
    editorRef.current?.wrapSelection(before, after);
  }

  function insertBlock(text: string, cursorOffset: number) {
    editorRef.current?.insertAtCursor(text, cursorOffset);
  }

  return (
    <div className="editor-toolbar" aria-disabled={disabled}>
      <button disabled={disabled} title="Negrita" onClick={() => wrap("\\textbf{", "}")}>
        <strong>B</strong>
      </button>
      <button disabled={disabled} title="Cursiva" onClick={() => wrap("\\textit{", "}")}>
        <em>I</em>
      </button>
      <button disabled={disabled} title="Subrayado" onClick={() => wrap("\\underline{", "}")}>
        <span style={{ textDecoration: "underline" }}>U</span>
      </button>

      <span className="toolbar-divider" />

      <button disabled={disabled} title="Sección" onClick={() => wrap("\\section{", "}")}>
        Sec
      </button>
      <button disabled={disabled} title="Subsección" onClick={() => wrap("\\subsection{", "}")}>
        Sub
      </button>

      <span className="toolbar-divider" />

      <button
        disabled={disabled}
        title="Lista con viñetas"
        onClick={() => insertBlock("\\begin{itemize}\n  \\item \n\\end{itemize}", 22)}
      >
        • Lista
      </button>
      <button
        disabled={disabled}
        title="Lista numerada"
        onClick={() => insertBlock("\\begin{enumerate}\n  \\item \n\\end{enumerate}", 25)}
      >
        1. Lista
      </button>

      <span className="toolbar-divider" />

      <button disabled={disabled} title="Matemáticas en línea" onClick={() => wrap("$", "$")}>
        $x$
      </button>
      <button disabled={disabled} title="Matemáticas en bloque" onClick={() => wrap("\\[\n  ", "\n\\]")}>
        ∑
      </button>

      <span className="toolbar-divider" />

      <div className="toolbar-symbols">
        <button disabled={disabled} title="Símbolos" onClick={() => setSymbolsOpen((v) => !v)}>
          Ω ▾
        </button>
        {symbolsOpen && !disabled && (
          <div className="symbols-dropdown">
            {SYMBOLS.map((s) => (
              <button
                key={s.insert}
                title={s.insert}
                onClick={() => {
                  insertBlock(s.insert, s.insert.length);
                  setSymbolsOpen(false);
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="editor-toolbar-actions">
        <button
          className={trackChangesEnabled ? "toggle-button active" : "toggle-button"}
          onClick={onToggleTrackChanges}
          title="Los cambios se marcan como sugerencias (insertar subrayado, borrar tachado) en vez de aplicarse directamente"
        >
          {trackChangesEnabled && <span className="review-dot" aria-hidden="true" />}
          Modo revisión
        </button>
        <button className="primary-button" onClick={onCompile} disabled={compiling || compileDisabled}>
          {compiling && <span className="spinner" aria-hidden="true" />}
          {compiling ? "Compilando…" : "Recompilar"}
        </button>
      </div>
    </div>
  );
}
