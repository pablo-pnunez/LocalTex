import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { authApi, ApiError } from "@localtex/api-client";
import { useAuthStore } from "../state/auth-store.js";
import { useAuthConfig } from "../lib/use-auth-config.js";
import { AuthLayout } from "./AuthLayout.js";

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setUser = useAuthStore((s) => s.setUser);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "oidc"
      ? "No se pudo iniciar sesión con Keycloak"
      : searchParams.get("error") === "disabled"
        ? "Esta cuenta está desactivada"
        : null
  );
  const [loading, setLoading] = useState(false);
  const config = useAuthConfig();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { user } = await authApi.login({ email, password });
      setUser(user);
      navigate(searchParams.get("returnTo") ?? "/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo iniciar sesión");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="Iniciar sesión">
      {error && !config?.passwordLoginEnabled && <p className="form-error">{error}</p>}
      {config?.passwordLoginEnabled && (
        <form onSubmit={onSubmit}>
          <label>
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            Contraseña
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="primary-button" disabled={loading}>
            {loading ? "Entrando..." : "Entrar"}
          </button>
        </form>
      )}
      {config?.oidcEnabled && (
        <a className="oidc-button" href={authApi.oidcLoginUrl(searchParams.get("returnTo") ?? undefined)}>
          Entrar con Keycloak
        </a>
      )}
      <p>¿No tienes cuenta? Pídela a quien administra esta instalación.</p>
    </AuthLayout>
  );
}
