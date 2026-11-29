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

export function getSettings(): Promise<InstanceSettings> {
  return apiRequest<InstanceSettings>("/admin/settings");
}

export function updateSettings(changes: UpdateInstanceSettingsRequest): Promise<InstanceSettings> {
  return apiRequest<InstanceSettings>("/admin/settings", { method: "PATCH", body: changes });
}
