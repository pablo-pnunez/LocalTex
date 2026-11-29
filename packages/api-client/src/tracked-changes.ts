import type { CreateTrackedChangeRequest, TrackedChange } from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export const trackedChangesApi = {
  list: (projectId: string, fileId: string): Promise<TrackedChange[]> =>
    apiRequest(`/projects/${projectId}/files/${fileId}/tracked-changes`),
  create: (projectId: string, fileId: string, input: CreateTrackedChangeRequest): Promise<TrackedChange> =>
    apiRequest(`/projects/${projectId}/files/${fileId}/tracked-changes`, { method: "POST", body: input }),
  accept: (id: string): Promise<TrackedChange> => apiRequest(`/tracked-changes/${id}/accept`, { method: "POST" }),
  reject: (id: string): Promise<TrackedChange> => apiRequest(`/tracked-changes/${id}/reject`, { method: "POST" })
};
