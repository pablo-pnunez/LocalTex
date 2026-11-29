import type { ReactNode } from "react";
import { FileTreeIcon, CommentsIcon, HistoryIcon, ReviewIcon, SettingsIcon } from "./icons.js";

export type RailPanel = "files" | "comments" | "history" | "review" | null;

interface IconRailProps {
  active: RailPanel;
  onSelect: (panel: RailPanel) => void;
  onOpenSettings: () => void;
}

function RailButton({
  active,
  label,
  ariaLabel,
  onClick,
  children
}: {
  /** Sin definir en los botones que no alternan un panel. */
  active?: boolean;
  label: string;
  ariaLabel?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={active ? "rail-button active" : "rail-button"}
      onClick={onClick}
      title={ariaLabel ?? label}
      aria-label={ariaLabel}
      aria-pressed={active}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

/** Barra vertical de iconos (como la de Overleaf) que alterna qué panel secundario se muestra a su derecha. */
export function IconRail({ active, onSelect, onOpenSettings }: IconRailProps) {
  function toggle(panel: RailPanel) {
    onSelect(active === panel ? null : panel);
  }

  return (
    <nav className="icon-rail" aria-label="Paneles del proyecto">
      <RailButton active={active === "files"} label="Ficheros" onClick={() => toggle("files")}>
        <FileTreeIcon />
      </RailButton>
      <RailButton active={active === "comments"} label="Comentarios" onClick={() => toggle("comments")}>
        <CommentsIcon />
      </RailButton>
      <RailButton active={active === "history"} label="Historial" onClick={() => toggle("history")}>
        <HistoryIcon />
      </RailButton>
      <RailButton active={active === "review"} label="Revisión" onClick={() => toggle("review")}>
        <ReviewIcon />
      </RailButton>
      <div className="rail-spacer" />
      <RailButton label="Ajustes" ariaLabel="Ajustes del proyecto" onClick={onOpenSettings}>
        <SettingsIcon />
      </RailButton>
    </nav>
  );
}
