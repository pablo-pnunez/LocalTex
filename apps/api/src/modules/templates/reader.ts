import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { TEMPLATE_CATEGORIES, FILE_TYPES } from "@localtex/shared-types";
import { env } from "../../env.js";

const manifestSchema = z.object({
  name: z.string(),
  description: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  mainFile: z.string(),
  files: z.array(z.object({ path: z.string(), type: z.enum(FILE_TYPES) }))
});
export type TemplateManifest = z.infer<typeof manifestSchema>;

function templatesRoot(): string {
  return resolve(process.cwd(), env.TEMPLATES_PATH);
}

/** Slugs = nombres de carpeta en packages/templates/, usados también como Template.id/storageKey en BD. */
export async function listTemplateSlugs(): Promise<string[]> {
  const entries = await readdir(templatesRoot(), { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

export async function readTemplateManifest(slug: string): Promise<TemplateManifest> {
  const raw = await readFile(join(templatesRoot(), slug, "manifest.json"), "utf-8");
  return manifestSchema.parse(JSON.parse(raw));
}

export async function readTemplateFile(slug: string, relativePath: string): Promise<string> {
  return readFile(join(templatesRoot(), slug, relativePath), "utf-8");
}
