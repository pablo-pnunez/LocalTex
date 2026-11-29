import type { ProjectViewState } from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export const viewStateApi = {
  get: (projectId: string): Promise<ProjectViewState> => apiRequest(`/projects/${projectId}/view-state`),
  /** Mezcla `patch` con lo ya guardado (solo se sobrescriben las claves enviadas). */
  update: (projectId: string, patch: ProjectViewState, options: { keepalive?: boolean } = {}): Promise<ProjectViewState> =>
    apiRequest(`/projects/${projectId}/view-state`, { method: "PUT", body: patch, keepalive: options.keepalive })
};
