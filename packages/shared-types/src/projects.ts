import { z } from "zod";
import { PROJECT_ROLES } from "./roles.js";

export const COMPILE_ENGINES = ["pdflatex", "xelatex", "lualatex"] as const;
export type CompileEngine = (typeof COMPILE_ENGINES)[number];

export const createProjectRequestSchema = z.object({
  name: z.string().min(1).max(200),
  // Los ids de plantilla son slugs legibles ("article", "thesis"...), no UUIDs
  // — coinciden con el nombre de carpeta en packages/templates/.
  templateId: z.string().min(1).max(100).optional()
});
export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

export const updateProjectRequestSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  compileEngine: z.enum(COMPILE_ENGINES).optional()
});
export type UpdateProjectRequest = z.infer<typeof updateProjectRequestSchema>;

export const projectSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  ownerId: z.string().uuid(),
  compileEngine: z.enum(COMPILE_ENGINES),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  /** Primera página de la última compilación correcta. Solo viene en el listado de proyectos. */
  thumbnailUrl: z.string().nullable().optional()
});
export type Project = z.infer<typeof projectSchema>;

export const projectMemberSchema = z.object({
  projectId: z.string().uuid(),
  userId: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: z.enum(PROJECT_ROLES),
  status: z.enum(["active", "invited"])
});
export type ProjectMember = z.infer<typeof projectMemberSchema>;

export const createInvitationRequestSchema = z.object({
  email: z.string().email().optional(), // opcional: si se omite, se genera solo un enlace compartible
  role: z.enum(PROJECT_ROLES).exclude(["owner"])
});
export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;

export const invitationSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  token: z.string(),
  role: z.enum(PROJECT_ROLES).exclude(["owner"]),
  email: z.string().email().nullable(),
  expiresAt: z.string().datetime()
});
export type Invitation = z.infer<typeof invitationSchema>;
