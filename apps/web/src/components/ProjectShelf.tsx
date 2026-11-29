import { Link } from "react-router-dom";
import type { Project } from "@localtex/shared-types";
import { PencilIcon, TrashIcon } from "./icons.js";
import { ProjectThumbnail } from "./ProjectThumbnail.js";
import { formatRelativeTime } from "../lib/relative-time.js";

export type ShelfView = "grid" | "list";

interface ProjectShelfProps {
  projects: Project[];
  view: ShelfView;
  currentUserId: string | undefined;
  onRename: (project: Project) => void;
  onDelete: (project: Project) => void;
}

/** Los proyectos como miniaturas de documento o como lista compacta. */
export function ProjectShelf({ projects, view, currentUserId, onRename, onDelete }: ProjectShelfProps) {
  const ownerLabel = (p: Project) => (p.ownerId === currentUserId ? "Tuyo" : "Compartido contigo");

  const actions = (p: Project) => (
    <div className="shelf-actions">
      <button type="button" title="Renombrar" aria-label={`Renombrar ${p.name}`} onClick={() => onRename(p)}>
        <PencilIcon width={16} height={16} />
      </button>
      {/* Solo el propietario puede borrar: la API rechaza al resto. */}
      {p.ownerId === currentUserId && (
        <button type="button" title="Eliminar" aria-label={`Eliminar ${p.name}`} onClick={() => onDelete(p)}>
          <TrashIcon width={16} height={16} />
        </button>
      )}
    </div>
  );

  if (view === "list") {
    return (
      <ul className="shelf-list">
        {projects.map((p) => (
          <li key={p.id}>
            <Link to={`/projects/${p.id}`} className="shelf-list-name">
              {p.name}
            </Link>
            <span className="shelf-meta">
              {ownerLabel(p)} · {p.compileEngine} · {formatRelativeTime(p.updatedAt)}
            </span>
            {actions(p)}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul className="shelf-grid">
      {projects.map((p) => (
        <li key={p.id}>
          {/* Duplica el enlace del título, así que se oculta a teclado y lectores. */}
          <Link to={`/projects/${p.id}`} className="shelf-thumb" tabIndex={-1} aria-hidden="true">
            <ProjectThumbnail project={p} />
          </Link>
          <div className="shelf-card-footer">
            <div className="shelf-card-text">
              <h3>
                <Link to={`/projects/${p.id}`}>{p.name}</Link>
              </h3>
              <div className="shelf-meta">
                {formatRelativeTime(p.updatedAt)} · {p.compileEngine}
              </div>
              <div className="shelf-meta">{ownerLabel(p)}</div>
            </div>
            {actions(p)}
          </div>
        </li>
      ))}
    </ul>
  );
}
