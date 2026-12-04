import { z } from "zod";
import { USER_ROLES } from "./roles.js";

export const loginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: z.enum(USER_ROLES),
  createdAt: z.string().datetime()
});
export type AuthUser = z.infer<typeof authUserSchema>;

/** Respuesta pública de GET /auth/config: qué opciones de acceso ofrecer. */
export interface AuthConfig {
  oidcEnabled: boolean;
  /** false: solo se entra por Keycloak y no hay que mostrar el formulario de contraseña. */
  passwordLoginEnabled: boolean;
}

export const authResponseSchema = z.object({
  user: authUserSchema,
  accessToken: z.string()
  // El refresh token viaja en una cookie httpOnly, no en el body.
});
export type AuthResponse = z.infer<typeof authResponseSchema>;
