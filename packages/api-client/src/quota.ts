import type { UserQuota } from "@localtex/shared-types";
import { apiRequest } from "./http.js";

/** Consumo y límites del usuario autenticado. */
export function getMine(): Promise<UserQuota> {
  return apiRequest<UserQuota>("/quota");
}
