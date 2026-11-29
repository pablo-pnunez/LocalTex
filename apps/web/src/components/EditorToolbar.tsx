import { useState, type RefObject } from "react";
import type { CollaborativeEditorHandle } from "./CollaborativeEditor.js";
import { BulletListIcon, NumberedListIcon } from "./icons.js";

interface EditorToolbarProps {
  editorRef: RefObject<CollaborativeEditorHandle>;
  disabled?: boolean;
  trackChangesEnabled: boolean;
  onTrackChangesChange: (enabled: boolean) => void;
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
  onTrackChangesChange
}: EditorToolbarProps) {
  const [symbolsOpen, setSymbolsOpen] = useState(false);

  function wrap(before: string, after: string) {
    editorRef.current?.wrapSelection(before, after);
  }

  function insertBlock(text: string, cursorOffset: number) {
    editorRef.current?.insertAtCursor(text, cursorOffset);
  }

  return (
    <>
      <div className="editor-toolbar" aria-disabled={disabled}>
        <button disabled={disabled} title="Negrita" aria-label="Negrita" onClick={() => wrap("\\textbf{", "}")}>
          <strong>B</strong>
        </button>
        <button disabled={disabled} title="Cursiva" aria-label="Cursiva" onClick={() => wrap("\\textit{", "}")}>
          <em>I</em>
        </button>
        <button disabled={disabled} title="Subrayado" aria-label="Subrayado" onClick={() => wrap("\\underline{", "}")}>
          <span style={{ textDecoration: "underline" }}>U</span>
        </button>

        <span className="toolbar-divider" />

        <button disabled={disabled} title="Sección" aria-label="Sección" onClick={() => wrap("\\section{", "}")}>
          Sec
        </button>
        <button disabled={disabled} title="Subsección" aria-label="Subsección" onClick={() => wrap("\\subsection{", "}")}>
          Sub
        </button>

        <span className="toolbar-divider" />

        <button
          disabled={disabled}
          title="Lista con viñetas" aria-label="Lista con viñetas"
          onClick={() => insertBlock("\\begin{itemize}\n  \\item \n\\end{itemize}", 22)}
        >
          <BulletListIcon aria-hidden="true" />
        </button>
        <button
          disabled={disabled}
          title="Lista numerada" aria-label="Lista numerada"
          onClick={() => insertBlock("\\begin{enumerate}\n  \\item \n\\end{enumerate}", 25)}
        >
          <NumberedListIcon aria-hidden="true" />
        </button>

        <span className="toolbar-divider" />

        <button disabled={disabled} title="Matemáticas en línea" aria-label="Matemáticas en línea" onClick={() => wrap("$", "$")}>
          $x$
        </button>
        <button disabled={disabled} title="Matemáticas en bloque" aria-label="Matemáticas en bloque" onClick={() => wrap("\\[\n  ", "\n\\]")}>
          ∑
        </button>

        <span className="toolbar-divider" />

        <div className="toolbar-symbols">
          <button disabled={disabled} title="Símbolos" aria-label="Símbolos" onClick={() => setSymbolsOpen((v) => !v)}>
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

        <div className="editor-mode" role="group" aria-label="Modo de edición">
          <button type="button" aria-pressed={!trackChangesEnabled} onClick={() => onTrackChangesChange(false)}>
            Editar
          </button>
          <button
            type="button"
            aria-pressed={trackChangesEnabled}
            onClick={() => onTrackChangesChange(true)}
            title="Los cambios se marcan como sugerencias (insertar subrayado, borrar tachado) en vez de aplicarse directamente"
          >
            Revisar
          </button>
        </div>
      </div>
      {trackChangesEnabled && (
        <p className="review-banner" role="status">
          Modo revisión: tus cambios se guardan como sugerencias.
        </p>
      )}
    </>
  );
}
