import type {
  AdminUser,
  CreateUserRequest,
  InstanceSettings,
  UpdateAdminUserRequest,
  UpdateInstanceSettingsRequest
} from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export function listUsers(): Promise<AdminUser[]> {
  return apiRequest<AdminUser[]>("/admin/users");
}

export function createUser(input: CreateUserRequest): Promise<AdminUser> {
  return apiRequest<AdminUser>("/admin/users", { method: "POST", body: input });
}

export function updateUser(userId: string, changes: UpdateAdminUserRequest): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/admin/users/${userId}`, { method: "PATCH", body: changes });
}

export function deleteUser(userId: string): Promise<void> {
  return apiRequest<void>(`/admin/users/${userId}`, { method: "DELETE" });
}

/** Todos los proyectos propios de la cuenta como .zip (Blob). */
export function exportUserZip(userId: string): Promise<Blob> {
  return apiRequest<Blob>(`/admin/users/${userId}/export-zip`);
}

export function getSettings(): Promise<InstanceSettings> {
  return apiRequest<InstanceSettings>("/admin/settings");
}

export function updateSettings(changes: UpdateInstanceSettingsRequest): Promise<InstanceSettings> {
  return apiRequest<InstanceSettings>("/admin/settings", { method: "PATCH", body: changes });
}
