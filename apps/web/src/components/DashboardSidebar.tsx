interface DashboardSidebarProps {
  userName: string;
  onLogout: () => void;
}

export function DashboardSidebar({ userName, onLogout }: DashboardSidebarProps) {
  return (
    <aside className="dashboard-sidebar">
      <div className="dashboard-sidebar-brand brand">
        <span className="brand-mark">L</span> LocalTex
      </div>

      <nav className="dashboard-nav">
        <span className="dashboard-nav-item active">Tus proyectos</span>
      </nav>

      <div className="dashboard-sidebar-footer">
        <span className="dashboard-sidebar-user">{userName}</span>
        <button onClick={onLogout}>Cerrar sesión</button>
      </div>
    </aside>
  );
}
