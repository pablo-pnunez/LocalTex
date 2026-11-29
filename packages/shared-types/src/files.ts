import { z } from "zod";

export const FILE_TYPES = ["tex", "bib", "image", "pdf", "other"] as const;
export type FileType = (typeof FILE_TYPES)[number];

export const projectFileSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  path: z.string(), // ruta relativa dentro del proyecto, ej. "sections/intro.tex"
  type: z.enum(FILE_TYPES),
  isMainFile: z.boolean(),
  sizeBytes: z.number().int().nonnegative(),
  updatedAt: z.string().datetime()
});
export type ProjectFile = z.infer<typeof projectFileSchema>;

export const createFileRequestSchema = z.object({
  path: z.string().min(1),
  type: z.enum(FILE_TYPES),
  content: z.string().optional() // contenido inicial para ficheros de texto (.tex/.bib)
});
export type CreateFileRequest = z.infer<typeof createFileRequestSchema>;

export const updateFileRequestSchema = z.object({
  content: z.string().optional(),
  path: z.string().min(1).optional(), // renombrar / mover
  isMainFile: z.boolean().optional()
});
export type UpdateFileRequest = z.infer<typeof updateFileRequestSchema>;
