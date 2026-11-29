import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { authApi, ApiError } from "@localtex/api-client";
import { useAuthStore } from "../state/auth-store.js";
import { AuthLayout } from "./AuthLayout.js";

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setUser = useAuthStore((s) => s.setUser);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "oidc" ? "No se pudo iniciar sesión con Keycloak" : null
  );
  const [loading, setLoading] = useState(false);
  const [oidcEnabled, setOidcEnabled] = useState(false);

  useEffect(() => {
    authApi.getAuthConfig().then((c) => setOidcEnabled(c.oidcEnabled)).catch(() => setOidcEnabled(false));
  }, []);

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
      {oidcEnabled && (
        <a className="oidc-button" href={authApi.oidcLoginUrl(searchParams.get("returnTo") ?? undefined)}>
          Entrar con Keycloak
        </a>
      )}
      <p>
        ¿No tienes cuenta?{" "}
        <Link to={`/register${searchParams.get("returnTo") ? `?returnTo=${encodeURIComponent(searchParams.get("returnTo")!)}` : ""}`}>
          Regístrate
        </Link>
      </p>
    </AuthLayout>
  );
}
