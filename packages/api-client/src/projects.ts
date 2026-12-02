import type {
  CreateInvitationRequest,
  CreateProjectRequest,
  Invitation,
  Project,
  ProjectMember,
  UpdateProjectRequest
} from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export const projectsApi = {
  list: (): Promise<Project[]> => apiRequest("/projects"),
  create: (input: CreateProjectRequest): Promise<Project> => apiRequest("/projects", { method: "POST", body: input }),
  get: (id: string): Promise<Project> => apiRequest(`/projects/${id}`),
  update: (id: string, input: UpdateProjectRequest): Promise<Project> =>
    apiRequest(`/projects/${id}`, { method: "PATCH", body: input }),
  remove: (id: string): Promise<void> => apiRequest(`/projects/${id}`, { method: "DELETE" }),
  /** PNG de `Project.thumbnailUrl` (se pide así porque necesita la cabecera de sesión). */
  thumbnailBlob: (thumbnailUrl: string): Promise<Blob> => apiRequest(thumbnailUrl),
  /** Todo el proyecto como .zip (Blob). */
  downloadZip: (id: string): Promise<Blob> => apiRequest(`/projects/${id}/download-zip`),
  /** Todos los proyectos propios del usuario como .zip, una carpeta por proyecto (Blob). */
  exportAllZip: (): Promise<Blob> => apiRequest("/projects/export-zip"),
  members: (id: string): Promise<ProjectMember[]> => apiRequest(`/projects/${id}/members`),
  invite: (id: string, input: CreateInvitationRequest): Promise<Invitation> =>
    apiRequest(`/projects/${id}/invitations`, { method: "POST", body: input }),
  updateMemberRole: (id: string, userId: string, role: "editor" | "viewer"): Promise<void> =>
    apiRequest(`/projects/${id}/members/${userId}`, { method: "PATCH", body: { role } }),
  removeMember: (id: string, userId: string): Promise<void> =>
    apiRequest(`/projects/${id}/members/${userId}`, { method: "DELETE" }),
  acceptInvitation: (token: string): Promise<Project> => apiRequest(`/invitations/${token}/accept`, { method: "POST" }),
  createFromZip: (name: string, zipFile: File): Promise<Project> => {
    const form = new FormData();
    form.append("name", name);
    form.append("file", zipFile, zipFile.name);
    return apiRequest("/projects/from-zip", { method: "POST", body: form, isFormData: true });
  }
};

export const foldersApi = {
  rename: (projectId: string, path: string, newPath: string): Promise<void> =>
    apiRequest(`/projects/${projectId}/folders/rename`, { method: "POST", body: { path, newPath } }),
  remove: (projectId: string, path: string): Promise<void> =>
    apiRequest(`/projects/${projectId}/folders/delete`, { method: "POST", body: { path } }),
  /** Mueve el contenido de la carpeta a su nivel superior y la borra, sin tocar ningún fichero. */
  unwrap: (projectId: string, path: string): Promise<void> =>
    apiRequest(`/projects/${projectId}/folders/unwrap`, { method: "POST", body: { path } })
};
