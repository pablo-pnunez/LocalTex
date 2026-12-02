import { z } from "zod";
import { USER_ROLES } from "./roles.js";
import { compileSecondsSchema, defaultQuotaSchema, userQuotaOverrideSchema } from "./quotas.js";

/** Usuario tal y como lo ve un administrador (sin datos de sus proyectos, solo el recuento). */
export const adminUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: z.enum(USER_ROLES),
  createdAt: z.string().datetime(),
  disabledAt: z.string().datetime().nullable(),
  projectCount: z.number().int(),
  storageBytes: z.number().int(),
  /** Lo que ocupa fuera de la cuota: caché de compilación, historial de versiones y PDF/miniaturas. */
  extraStorage: z.object({ cacheBytes: z.number().int(), versionsBytes: z.number().int(), resultsBytes: z.number().int() }),
  maxProjects: userQuotaOverrideSchema,
  maxStorageMb: userQuotaOverrideSchema,
  maxConcurrentCompiles: userQuotaOverrideSchema,
  maxCompileSeconds: compileSecondsSchema
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const updateAdminUserRequestSchema = z
  .object({
    disabled: z.boolean(),
    maxProjects: userQuotaOverrideSchema,
    maxStorageMb: userQuotaOverrideSchema,
    maxConcurrentCompiles: userQuotaOverrideSchema,
    maxCompileSeconds: compileSecondsSchema
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, "No hay nada que cambiar");
export type UpdateAdminUserRequest = z.infer<typeof updateAdminUserRequestSchema>;

export const createUserRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email(),
  /** Sin contraseña, la cuenta solo puede entrar por Keycloak (se vincula por email). */
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").optional()
});
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const instanceSettingsSchema = z.object({
  defaultMaxProjects: defaultQuotaSchema,
  defaultMaxStorageMb: defaultQuotaSchema,
  defaultMaxConcurrentCompiles: defaultQuotaSchema,
  defaultMaxCompileSeconds: compileSecondsSchema
});
export type InstanceSettings = z.infer<typeof instanceSettingsSchema>;

export const updateInstanceSettingsRequestSchema = instanceSettingsSchema.partial();
export type UpdateInstanceSettingsRequest = z.infer<typeof updateInstanceSettingsRequestSchema>;
