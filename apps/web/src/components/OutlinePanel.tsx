import { useEffect, useState, type RefObject } from "react";
import type { CollaborativeEditorHandle } from "./CollaborativeEditor.js";

interface OutlineEntry {
  line: number;
  level: number;
  title: string;
}

const SECTION_RE = /\\(part|chapter|section|subsection|subsubsection|paragraph)\*?(?:\[[^\]]*\])?\{([^}]*)\}/;
const LEVELS: Record<string, number> = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 };

function parseOutline(text: string): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.split(/(?<!\\)%/)[0] ?? "";
    const m = SECTION_RE.exec(line);
    if (!m) return;
    // Los dos grupos de SECTION_RE son obligatorios: los valores por defecto son solo para el tipado.
    const [, command = "", title = ""] = m;
    entries.push({ line: i + 1, level: LEVELS[command] ?? 0, title: title.trim() || command });
  });
  return entries;
}

interface OutlinePanelProps {
  editorRef: RefObject<CollaborativeEditorHandle>;
  onGoToLine: (line: number) => void;
}

/** Índice de secciones del fichero abierto (\section, \subsection…), se refresca mientras se edita. */
export function OutlinePanel({ editorRef, onGoToLine }: OutlinePanelProps) {
  const [entries, setEntries] = useState<OutlineEntry[]>([]);

  useEffect(() => {
    function refresh() {
      const text = editorRef.current?.getTextRange(0, Number.MAX_SAFE_INTEGER) ?? "";
      const next = parseOutline(text);
      setEntries((prev) =>
        prev.length === next.length && prev.every((e, i) => e.line === next[i]?.line && e.title === next[i]?.title && e.level === next[i]?.level)
          ? prev
          : next
      );
    }
    refresh();
    const id = window.setInterval(refresh, 1000);
    return () => window.clearInterval(id);
  }, [editorRef]);

  const minLevel = entries.length ? Math.min(...entries.map((e) => e.level)) : 0;

  return (
    <div className="outline-panel">
      <div className="outline-panel-title">Índice</div>
      {entries.length === 0 ? (
        <p className="outline-empty">Este fichero no tiene secciones.</p>
      ) : (
        <ul>
          {entries.map((e) => (
            <li key={`${e.line}-${e.title}`}>
              <button className="outline-entry" style={{ paddingLeft: `${0.375 + (e.level - minLevel) * 0.8}rem` }} onClick={() => onGoToLine(e.line)} title={e.title}>
                {e.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
