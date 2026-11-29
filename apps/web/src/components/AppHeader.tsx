import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { authApi } from "@localtex/api-client";
import { useAuthStore } from "../state/auth-store.js";
import { ThemeToggle } from "./ThemeToggle.js";
import { Logo } from "./Logo.js";

/** Cabecera común de las páginas de proyectos y administración. `children` va junto a la marca. */
export function AppHeader({ children }: { children?: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  async function onLogout() {
    await authApi.logout();
    setUser(null);
  }

  return (
    <header className="shelf-header">
      <div className="shelf-container shelf-header-body">
        <Link to="/" className="shelf-brand">
          <Logo height={32} />
        </Link>
        {user?.role === "admin" && (
          <nav className="shelf-nav" aria-label="Principal">
            <NavLink to="/" end>
              Proyectos
            </NavLink>
            <NavLink to="/admin">Administración</NavLink>
          </nav>
        )}
        {children}
        <div className="shelf-account">
          <ThemeToggle />
          <span>{user?.name}</span>
          <button type="button" onClick={onLogout}>
            Cerrar sesión
          </button>
        </div>
      </div>
    </header>
  );
}
