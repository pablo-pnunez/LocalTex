import type { AwarenessUser } from "./CollaborativeEditor.js";

export function OnlineUsers({ users }: { users: AwarenessUser[] }) {
  if (users.length === 0) return null;

  // Puede haber varias pestañas/conexiones del mismo usuario; se deduplica por userId para el recuento visible.
  const byUser = new Map(users.map((u) => [u.userId, u]));

  return (
    <div className="online-users" title={[...byUser.values()].map((u) => u.name).join(", ")}>
      {[...byUser.values()].map((u) => (
        <span key={u.userId} className="online-user-badge" style={{ backgroundColor: u.color }}>
          {u.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
    </div>
  );
}
