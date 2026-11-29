interface EditorStatusBarProps {
  lineWrap: boolean;
  onToggleLineWrap: () => void;
  syncScroll: boolean;
  onToggleSyncScroll: () => void;
  onOpenWordCount: () => void;
  wordCountDisabled: boolean;
}

/**
 * Barra bajo el editor de código con ajustes de presentación (no de
 * contenido) — ajuste de línea y acceso al recuento de palabras. El
 * interruptor de "modo revisión" vive en la cabecera (ver ProjectEditorPage).
 */
export function EditorStatusBar({ lineWrap, onToggleLineWrap, syncScroll, onToggleSyncScroll, onOpenWordCount, wordCountDisabled }: EditorStatusBarProps) {
  return (
    <div className="panel-footer-bar">
      <label className="status-bar-toggle">
        <input type="checkbox" checked={lineWrap} onChange={onToggleLineWrap} />
        Ajustar línea
      </label>
      <label className="status-bar-toggle" title="Al desplazar el código o el PDF, el otro lado sigue la misma posición (usa SyncTeX, requiere una compilación correcta)">
        <input type="checkbox" checked={syncScroll} onChange={onToggleSyncScroll} />
        Scroll sincronizado
      </label>
      <button className="status-bar-word-count" onClick={onOpenWordCount} disabled={wordCountDisabled}>
        Palabras
      </button>
    </div>
  );
}
