import { useQuery } from "@tanstack/react-query";
import { authApi } from "@localtex/api-client";

/** Opciones de acceso de la instalación; undefined mientras carga o si falla. */
export function useAuthConfig() {
  return useQuery({ queryKey: ["auth-config"], queryFn: authApi.getAuthConfig }).data;
}
