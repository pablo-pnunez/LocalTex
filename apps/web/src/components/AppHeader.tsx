import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { authApi, quotaApi } from "@localtex/api-client";
import { useAuthStore } from "../state/auth-store.js";
import { useThemeStore, type Theme } from "../lib/theme.js";
import { FEEDBACK_LINKS } from "../lib/feedback.js";
import { useAuthConfig } from "../lib/use-auth-config.js";
import { formatLimit, formatMb, formatSeconds } from "../lib/format-quota.js";
import { ChevronDownIcon, LogoutIcon, MoonIcon, SunIcon } from "./icons.js";
import { Logo } from "./Logo.js";

const THEMES: [Theme, string, typeof SunIcon][] = [
  ["light", "Claro", SunIcon],
  ["dark", "Oscuro", MoonIcon]
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");

/** Menú de la cuenta: cuotas, cambio de contraseña (Keycloak), tema y cierre de sesión. */
function AccountMenu() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const oidcEnabled = useAuthConfig()?.oidcEnabled ?? false;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { data: quota } = useQuery({ queryKey: ["quota"], queryFn: quotaApi.getMine, staleTime: 0, enabled: open });

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function onLogout() {
    await authApi.logout();
    setUser(null);
  }

  const name = user?.name ?? "";
  const storagePercent =
    quota && quota.storage.limitBytes ? Math.min(100, (quota.storage.usedBytes / quota.storage.limitBytes) * 100) : null;

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Menú de usuario"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="account-avatar">{initials(name)}</span>
        <span className="account-name">{name}</span>
        <ChevronDownIcon width={16} height={16} />
      </button>

      {open && (
        <div className="account-popover" role="group" aria-label="Cuenta">
          <div className="account-identity">
            <span className="account-avatar account-avatar-lg">{initials(name)}</span>
            <div>
              <strong>{name}</strong>
              <small>{user?.role === "admin" ? "Administrador" : "Usuario"}</small>
            </div>
          </div>

          {quota && (
            <section className="account-section" aria-label="Tu uso">
              <h2>Tu uso</h2>
              <div className="account-stat">
                <span>Proyectos propios</span>
                <span>
                  <strong>{quota.projects.used}</strong>
                  <small> · {formatLimit(quota.projects.limit, (n) => `máximo ${n}`)}</small>
                </span>
              </div>
              <div className="account-stat">
                <span>Almacenamiento</span>
                <span>
                  <strong>{formatMb(quota.storage.usedBytes)}</strong>
                  <small> · {formatLimit(quota.storage.limitBytes, (b) => `máximo ${formatMb(b)}`)}</small>
                </span>
              </div>
              {storagePercent !== null && (
                <div
                  className="account-meter"
                  role="progressbar"
                  aria-label="Almacenamiento usado"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(storagePercent)}
                >
                  <div style={{ width: `${Math.max(storagePercent, 1)}%` }} />
                </div>
              )}
              <div className="account-stat">
                <span>Compilación</span>
                <span>
                  <strong>{formatLimit(quota.compile.maxConcurrent, (n) => `${n} a la vez`)}</strong>
                  <small> · {formatSeconds(quota.compile.maxSeconds)}</small>
                </span>
              </div>
            </section>
          )}

          {oidcEnabled && (
            <section className="account-section" aria-label="Seguridad">
              <h2>Seguridad</h2>
              {/* Navegación completa: la API redirige a Keycloak con kc_action=UPDATE_PASSWORD. */}
              <a className="account-link" href={authApi.oidcLoginUrl("/", { changePassword: true })}>
                <span>Cambiar contraseña</span>
                <small>En Keycloak</small>
              </a>
            </section>
          )}

          <div className="account-section account-theme">
            <span>Tema</span>
            <div className="account-segmented" role="group" aria-label="Tema">
              {THEMES.map(([id, label, ThemeIcon]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={theme === id}
                  onClick={() => theme !== id && toggleTheme()}
                >
                  <ThemeIcon width={15} height={15} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <section className="account-section" aria-label="Ayuda y comentarios">
            <h2>Ayuda y comentarios</h2>
            {FEEDBACK_LINKS.map(({ label, hint, href }) => (
              <a key={href} className="account-link" href={href} target="_blank" rel="noopener noreferrer">
                <span>{label}</span>
                <small>{hint}</small>
              </a>
            ))}
          </section>

          <button type="button" className="account-logout" onClick={onLogout}>
            <LogoutIcon width={18} height={18} />
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

/** Cabecera común de las páginas de proyectos y administración. `children` va junto a la marca. */
export function AppHeader({ children }: { children?: ReactNode }) {
  const user = useAuthStore((s) => s.user);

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
        <AccountMenu />
      </div>
    </header>
  );
}
