// Busca en el StorageAdapter ficheros cuya fila ya no existe en la base de
// datos (restos de borrados anteriores). Por defecto solo informa.
//
//   pnpm admin:storage-orphans                 informe, no modifica nada
//   pnpm admin:storage-orphans --list          informe con todas las claves
//   pnpm admin:storage-orphans --quarantine    mueve los huérfanos a _quarantine/<fecha>/
//   pnpm admin:storage-orphans --restore <fecha>   devuelve un lote a su sitio
//
// Nunca borra: eliminar definitivamente una cuarentena es un paso manual.
import { readdir } from "node:fs/promises";
import { prisma } from "@localtex/db";
import { env } from "../env.js";
import { storage, type StorageEntry } from "../storage/index.js";

const USAGE = "Uso: storage-orphans [--list] [--quarantine [--allow-no-match]] | --restore <fecha>";
const QUARANTINE_PREFIX = "_quarantine/";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const CATEGORIES = [
  { name: "Ficheros de proyecto", table: "files", pattern: new RegExp(`^projects/${UUID}/files/(${UUID})$`) },
  { name: "Snapshots de versiones", table: "versions", pattern: new RegExp(`^versions/(${UUID})/snapshot\\.txt$`) },
  { name: "PDF de compilación", table: "compileJobs", pattern: new RegExp(`^compile-jobs/(${UUID})/output\\.pdf$`) },
  { name: "Miniaturas", table: "compileJobs", pattern: new RegExp(`^compile-jobs/(${UUID})/thumbnail\\.png$`) },
  { name: "Auxiliares de compilación", table: "projects", pattern: new RegExp(`^compile-cache/(${UUID})/aux\\.json\\.gz$`) }
] as const;

/** Ids y claves que la BD referencia, por tipo de contenido. */
async function loadReferences() {
  const [projects, files, versions, compileJobs] = await Promise.all([
    prisma.project.findMany({ select: { id: true } }),
    prisma.projectFile.findMany({ select: { id: true, storageKey: true } }),
    prisma.version.findMany({ select: { id: true, storageKey: true } }),
    prisma.compileJob.findMany({ select: { id: true, pdfStorageKey: true, workspacePath: true } })
  ]);
  return {
    ids: {
      projects: new Set(projects.map((p) => p.id)),
      files: new Set(files.map((f) => f.id)),
      versions: new Set(versions.map((v) => v.id)),
      compileJobs: new Set(compileJobs.map((j) => j.id))
    },
    keys: new Set<string | null>([
      ...files.map((f) => f.storageKey),
      ...versions.map((v) => v.storageKey),
      ...compileJobs.map((j) => j.pdfStorageKey)
    ])
  };
}

const formatSize = (entries: StorageEntry[]) =>
  `${entries.length} (${(entries.reduce((total, e) => total + e.sizeBytes, 0) / 1024 / 1024).toFixed(2)} MB)`;

/** Directorios de compilación de jobs que ya no existen (otro volumen: solo se informa). */
async function findOrphanWorkspaces(jobIds: Set<string>): Promise<string[]> {
  const pattern = new RegExp(`^${UUID}$`);
  try {
    const names = await readdir(env.WORKSPACES_PATH);
    return names.filter((name) => pattern.test(name) && !jobIds.has(name));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

/** Devuelve un lote en cuarentena a sus claves originales, sin sobrescribir nada. */
async function restore(batch: string) {
  const prefix = `${QUARANTINE_PREFIX}${batch}/`;
  const entries = (await storage.list()).filter((e) => e.key.startsWith(prefix));
  if (entries.length === 0) throw new Error(`No hay nada en ${prefix}`);

  const skipped: string[] = [];
  for (const entry of entries) {
    const target = entry.key.slice(prefix.length);
    if (await storage.exists(target)) skipped.push(target);
    else await storage.moveFile(entry.key, target);
  }
  console.log(`Restaurados ${entries.length - skipped.length} ficheros de ${prefix}`);
  for (const key of skipped) console.log(`  no restaurado, ya existe: ${key}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--restore") {
    if (args.length !== 2 || !/^[0-9TZ-]+$/.test(args[1]!)) throw new Error(USAGE);
    return restore(args[1]!);
  }
  if (args.some((a) => !["--list", "--quarantine", "--allow-no-match"].includes(a))) throw new Error(USAGE);
  const showList = args.includes("--list");
  const quarantine = args.includes("--quarantine");

  // El orden importa: primero el storage y después la BD. Las filas se crean
  // antes que sus ficheros, así que algo recién creado nunca parece huérfano.
  const entries = await storage.list();
  const references = await loadReferences();

  const orphans: StorageEntry[][] = CATEGORIES.map(() => []);
  const unknown: StorageEntry[] = [];
  const quarantined: StorageEntry[] = [];
  let matched = 0;

  for (const entry of entries) {
    if (entry.key.startsWith(QUARANTINE_PREFIX)) {
      quarantined.push(entry);
      continue;
    }
    const index = CATEGORIES.findIndex((c) => c.pattern.test(entry.key));
    const category = CATEGORIES[index];
    if (references.keys.has(entry.key)) matched++;
    else if (!category) unknown.push(entry);
    else if (references.ids[category.table].has(category.pattern.exec(entry.key)![1]!)) matched++;
    else orphans[index]!.push(entry);
  }

  console.log(`Storage: ${formatSize(entries)} ficheros; ${matched} corresponden a filas de la base de datos.\n`);
  console.log("Huérfanos:");
  CATEGORIES.forEach((category, i) => {
    console.log(`  ${category.name}: ${formatSize(orphans[i]!)}`);
    if (showList) for (const e of orphans[i]!) console.log(`    ${e.key}`);
  });
  console.log(`\nNo reconocidos (nunca se tocan): ${formatSize(unknown)}`);
  if (showList) for (const e of unknown) console.log(`  ${e.key}`);
  console.log(`En cuarentena: ${formatSize(quarantined)}`);

  const workspaces = await findOrphanWorkspaces(references.ids.compileJobs);
  console.log(`Workspaces sin job en ${env.WORKSPACES_PATH} (solo informativo): ${workspaces.length}`);
  if (showList) for (const name of workspaces) console.log(`  ${name}`);

  const candidates = orphans.flat();
  if (!quarantine) {
    console.log("\nSimulación: no se ha modificado nada.");
    if (candidates.length > 0) console.log("Para apartar los huérfanos, repite con --quarantine.");
    return;
  }
  if (candidates.length === 0) return console.log("\nNo hay nada que apartar.");

  // Si nada coincide, lo más probable es que DATABASE_URL o STORAGE_PATH apunten a otro sitio.
  if (matched === 0 && !args.includes("--allow-no-match")) {
    throw new Error(
      "Ningún fichero del storage coincide con la base de datos: revisa DATABASE_URL y STORAGE_PATH. " +
        "Si es correcto (p.ej. se borraron todos los proyectos), añade --allow-no-match."
    );
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const batch = `${QUARANTINE_PREFIX}${stamp}`;
  for (const entry of candidates) await storage.moveFile(entry.key, `${batch}/${entry.key}`);

  console.log(`\nMovidos ${formatSize(candidates)} a ${env.STORAGE_PATH}/${batch}`);
  console.log(`Para restaurarlos, ejecuta el script con: --restore ${stamp}`);
  console.log(`Para borrarlos definitivamente, cuando hayas comprobado que no falta nada (dentro del contenedor api): rm -rf ${env.STORAGE_PATH}/${batch}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
