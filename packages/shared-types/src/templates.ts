import { z } from "zod";

export const TEMPLATE_CATEGORIES = ["article", "thesis", "cv", "presentation", "letter", "other"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export const templateSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  thumbnailUrl: z.string().nullable()
});
export type Template = z.infer<typeof templateSchema>;
