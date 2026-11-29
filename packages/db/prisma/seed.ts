// Seed de datos iniciales: registra en la tabla `templates` las plantillas
// cuyo contenido real vive en packages/templates/<slug>/ (manifest.json +
// ficheros .tex). El slug (nombre de carpeta) se usa también como Template.id
// y como storageKey, para que el seed sea idempotente (upsert por id).
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { prisma } from "../src/index.js";

const TEMPLATES_DIR = join(import.meta.dirname, "../../templates");

interface TemplateManifest {
  name: string;
  description: string;
  category: string;
}

async function main() {
  const entries = await readdir(TEMPLATES_DIR, { withFileTypes: true });
  const slugs = entries.filter((e) => e.isDirectory()).map((e) => e.name);

  for (const slug of slugs) {
    const manifestPath = join(TEMPLATES_DIR, slug, "manifest.json");
    const manifest: TemplateManifest = JSON.parse(await readFile(manifestPath, "utf-8"));

    await prisma.template.upsert({
      where: { id: slug },
      create: {
        id: slug,
        name: manifest.name,
        description: manifest.description,
        category: manifest.category as never,
        storageKey: slug
      },
      update: {
        name: manifest.name,
        description: manifest.description,
        category: manifest.category as never
      }
    });
    console.log(`[seed] plantilla "${manifest.name}" (${slug}) registrada`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
