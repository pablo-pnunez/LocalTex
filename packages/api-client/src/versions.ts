import type { CreateVersionRequest, Version, VersionDiff } from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export const versionsApi = {
  list: (projectId: string, fileId?: string): Promise<Version[]> =>
    apiRequest(`/projects/${projectId}/versions${fileId ? `?fileId=${fileId}` : ""}`),
  create: (projectId: string, input: CreateVersionRequest): Promise<Version> =>
    apiRequest(`/projects/${projectId}/versions`, { method: "POST", body: input }),
  diff: (from: string, to: string): Promise<VersionDiff> =>
    apiRequest(`/versions/diff?from=${from}&to=${to}`),
  restore: (versionId: string): Promise<Version> => apiRequest(`/versions/${versionId}/restore`, { method: "POST" })
};
