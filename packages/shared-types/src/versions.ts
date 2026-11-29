import { z } from "zod";

export const VERSION_KIND = ["auto", "manual"] as const;
export type VersionKind = (typeof VERSION_KIND)[number];

export const createVersionRequestSchema = z.object({
  fileId: z.string().uuid(),
  label: z.string().min(1).max(200).optional() // sin label => snapshot automático
});
export type CreateVersionRequest = z.infer<typeof createVersionRequestSchema>;

export const versionSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  fileId: z.string().uuid(),
  label: z.string().nullable(),
  kind: z.enum(VERSION_KIND),
  createdById: z.string().uuid().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.string().datetime()
});
export type Version = z.infer<typeof versionSchema>;

export const versionDiffSchema = z.object({
  fromVersionId: z.string().uuid(),
  toVersionId: z.string().uuid(),
  // Formato compatible con diff-match-patch: [operación (-1,0,1), texto][]
  ops: z.array(z.tuple([z.union([z.literal(-1), z.literal(0), z.literal(1)]), z.string()]))
});
export type VersionDiff = z.infer<typeof versionDiffSchema>;
