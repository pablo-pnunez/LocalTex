import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuthStore } from "../state/auth-store.js";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status);

  if (status === "loading") return null; // main.tsx ya esperó el bootstrap, esto no debería pasar en la práctica
  if (status === "anonymous") return <Navigate to="/login" replace />;

  return <>{children}</>;
}
