import type { PresenceUser } from "../lib/project-presence.js";

interface OnlineUsersProps {
  users: PresenceUser[];
  /** Ruta actual de un fichero por id (puede haberse renombrado desde que el colaborador la reportó). */
  pathForFile: (fileId: string) => string | undefined;
  /** Clic en un colaborador: llevar al fichero y línea donde está ahora mismo. */
  onSelect: (user: PresenceUser) => void;
}

/** Todos los colaboradores conectados al proyecto, estén en el fichero que estén. */
export function OnlineUsers({ users, pathForFile, onSelect }: OnlineUsersProps) {
  if (users.length === 0) return null;

  return (
    <div className="online-users">
      {users.map((u) => {
        const path = u.location ? (pathForFile(u.location.fileId) ?? u.location.filePath) : null;
        const where = path ? (u.location?.line ? `${path}, línea ${u.location.line}` : path) : "sin ningún fichero abierto";
        const label = u.isSelf ? `${u.name} (tú) — ${where}` : `${u.name} — ${where}`;
        const canJump = !u.isSelf && !!u.location;
        return (
          <button
            key={u.userId}
            type="button"
            className="online-user-badge"
            style={{ backgroundColor: u.color }}
            title={canJump ? `${label}\nClic para ir allí` : label}
            aria-label={label}
            disabled={!canJump}
            onClick={() => onSelect(u)}
          >
            {u.name.slice(0, 1).toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
