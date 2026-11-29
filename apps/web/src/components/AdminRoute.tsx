import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuthStore } from "../state/auth-store.js";
import { ProtectedRoute } from "./ProtectedRoute.js";

/** Solo evita mostrar la página: quien autoriza de verdad es la API (requireAdmin). */
export function AdminRoute({ children }: { children: ReactNode }) {
  const role = useAuthStore((s) => s.user?.role);

  return <ProtectedRoute>{role === "admin" ? children : <Navigate to="/" replace />}</ProtectedRoute>;
}
