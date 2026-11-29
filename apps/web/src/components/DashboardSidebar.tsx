import { NavLink } from "react-router-dom";
import { useAuthStore } from "../state/auth-store.js";

interface DashboardSidebarProps {
  userName: string;
  onLogout: () => void;
}

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? "dashboard-nav-item active" : "dashboard-nav-item");

export function DashboardSidebar({ userName, onLogout }: DashboardSidebarProps) {
  const isAdmin = useAuthStore((s) => s.user?.role === "admin");

  return (
    <aside className="dashboard-sidebar">
      <div className="dashboard-sidebar-brand brand">
        <span className="brand-mark">L</span> LocalTex
      </div>

      <nav className="dashboard-nav">
        <NavLink to="/" end className={navClass}>
          Tus proyectos
        </NavLink>
        {isAdmin && (
          <NavLink to="/admin" className={navClass}>
            Administración
          </NavLink>
        )}
      </nav>

      <div className="dashboard-sidebar-footer">
        <span className="dashboard-sidebar-user">{userName}</span>
        <button onClick={onLogout}>Cerrar sesión</button>
      </div>
    </aside>
  );
}
