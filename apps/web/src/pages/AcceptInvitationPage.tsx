import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { projectsApi, ApiError } from "@localtex/api-client";
import { useAuthStore } from "../state/auth-store.js";
import { AuthLayout } from "./AuthLayout.js";

export function AcceptInvitationPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const status = useAuthStore((s) => s.status);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "loading" || !token) return;

    if (status === "anonymous") {
      navigate(`/login?returnTo=${encodeURIComponent(`/join/${token}`)}`, { replace: true });
      return;
    }

    projectsApi
      .acceptInvitation(token)
      .then((project) => navigate(`/projects/${project.id}`, { replace: true }))
      .catch((err) => setError(err instanceof ApiError ? err.message : "No se pudo aceptar la invitación"));
  }, [status, token, navigate]);

  return (
    <AuthLayout title="Invitación a proyecto">
      {error ? <p className="form-error">{error}</p> : <p>Uniéndote al proyecto...</p>}
    </AuthLayout>
  );
}
