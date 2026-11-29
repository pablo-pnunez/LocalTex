import type { CreateFileRequest, ProjectFile, UpdateFileRequest } from "@localtex/shared-types";
import { apiRequest, getAccessToken, getApiBaseUrl } from "./http.js";

export const filesApi = {
  list: (projectId: string): Promise<ProjectFile[]> => apiRequest(`/projects/${projectId}/files`),
  create: (projectId: string, input: CreateFileRequest): Promise<ProjectFile> =>
    apiRequest(`/projects/${projectId}/files`, { method: "POST", body: input }),
  update: (projectId: string, fileId: string, input: UpdateFileRequest): Promise<ProjectFile> =>
    apiRequest(`/projects/${projectId}/files/${fileId}`, { method: "PUT", body: input }),
  remove: (projectId: string, fileId: string): Promise<void> =>
    apiRequest(`/projects/${projectId}/files/${fileId}`, { method: "DELETE" }),

  async getTextContent(projectId: string, fileId: string): Promise<string> {
    const blob = await apiRequest<Blob>(`/projects/${projectId}/files/${fileId}/download`);
    return blob.text();
  },

  /** Contenido binario (PDF/imagen/otros) para previsualizar en el editor — ver FileViewer. */
  download: (projectId: string, fileId: string): Promise<Blob> =>
    apiRequest(`/projects/${projectId}/files/${fileId}/download`),

  /** URL directa (con token embebido) para <img>/<a>, no pasa por apiRequest. */
  downloadUrl(projectId: string, fileId: string): string {
    return `${getApiBaseUrl()}/projects/${projectId}/files/${fileId}/download`;
  },

  async upload(projectId: string, path: string, file: File, overwrite = false): Promise<ProjectFile> {
    const form = new FormData();
    form.append("file", file, file.name);
    const url = `${getApiBaseUrl()}/projects/${projectId}/files/upload?path=${encodeURIComponent(path)}${overwrite ? "&overwrite=true" : ""}`;
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: getAccessToken() ? { Authorization: `Bearer ${getAccessToken()}` } : undefined,
      body: form
    });
    if (!res.ok) throw new Error(`Error subiendo fichero: ${res.status}`);
    return res.json();
  }
};
