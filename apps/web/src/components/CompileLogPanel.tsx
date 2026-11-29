import type { CompileLogEntry } from "@localtex/shared-types";

interface CompileLogPanelProps {
  log: CompileLogEntry[];
  /** Clic en una entrada con fichero y línea: salta a ese punto del editor. */
  onSelect?: (entry: CompileLogEntry) => void;
}

export function CompileLogPanel({ log, onSelect }: CompileLogPanelProps) {
  if (log.length === 0) return null;

  return (
    <div className="compile-log">
      {log.map((entry, i) => {
        const jumpable = Boolean(onSelect && entry.file && entry.line);
        return (
          <div
            key={i}
            className={`compile-log-entry compile-log-${entry.severity}${jumpable ? " compile-log-jumpable" : ""}`}
            {...(jumpable && {
              role: "button",
              tabIndex: 0,
              title: "Ir a la línea",
              onClick: () => onSelect!(entry),
              onKeyDown: (e: React.KeyboardEvent) => e.key === "Enter" && onSelect!(entry)
            })}
          >
            {entry.file && (
              <span className="compile-log-location">
                {entry.file}
                {entry.line ? `:${entry.line}` : ""}
              </span>
            )}
            <span>{entry.message}</span>
          </div>
        );
      })}
    </div>
  );
}
