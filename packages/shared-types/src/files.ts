import { z } from "zod";

export const FILE_TYPES = ["tex", "bib", "image", "pdf", "other"] as const;
export type FileType = (typeof FILE_TYPES)[number];

/**
 * Ruta relativa y sin escapatoria dentro de un proyecto. La API la usa para
 * escribir ficheros en disco al compilar, así que no admite rutas absolutas,
 * segmentos "." o "..", barras invertidas ni caracteres de control.
 */
export function isSafeProjectPath(path: string): boolean {
  if (path.length === 0 || path.length > 1024 || /[\\\u0000-\u001f\u007f]/.test(path)) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== ".." && segment.length <= 255);
}

export const projectPathSchema = z.string().refine(isSafeProjectPath, "Ruta de fichero no válida");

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
  path: projectPathSchema,
  type: z.enum(FILE_TYPES),
  content: z.string().optional() // contenido inicial para ficheros de texto (.tex/.bib)
});
export type CreateFileRequest = z.infer<typeof createFileRequestSchema>;

export const updateFileRequestSchema = z.object({
  content: z.string().optional(),
  path: projectPathSchema.optional(), // renombrar / mover
  isMainFile: z.boolean().optional()
});
export type UpdateFileRequest = z.infer<typeof updateFileRequestSchema>;
