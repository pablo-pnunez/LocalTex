import { spawn } from "node:child_process";
import { toolEnv } from "./tool-env.js";
import type { SyncTexForwardResult, SyncTexBackwardResult, SyncTexJobData, SyncTexJobResult } from "@localtex/shared-types";

function run(command: string, args: string[], cwd: string, timeoutMs = 10_000): Promise<{ stdout: string; exitCode: number | null }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: toolEnv(cwd) });
    let stdout = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ stdout, exitCode });
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ stdout, exitCode: null });
    });
  });
}

/** Extrae "Clave:valor" de la salida de `synctex`, quedándose con la última aparición de cada clave (la más precisa cuando hay varios resultados candidatos). */
function parseFields(stdout: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key) fields.set(key, value);
  }
  return fields;
}

/**
 * Sincronización código→PDF ("forward"): dada una línea del .tex, devuelve la
 * posición (página + coordenadas en puntos) donde aparece en el PDF.
 */
async function runForward(workspacePath: string, pdfRelativePath: string, file: string, line: number, column: number): Promise<SyncTexJobResult> {
  const { stdout } = await run("synctex", ["view", "-i", `${line}:${column}:${file}`, "-o", pdfRelativePath], workspacePath);
  const fields = parseFields(stdout);
  const page = Number(fields.get("Page"));
  if (!Number.isFinite(page)) return { found: false };

  const result: SyncTexForwardResult = {
    found: true,
    page,
    x: Number(fields.get("x") ?? 0),
    y: Number(fields.get("y") ?? 0),
    h: Number(fields.get("h") ?? 0),
    v: Number(fields.get("v") ?? 0),
    width: Number(fields.get("W") ?? 0),
    height: Number(fields.get("H") ?? 0)
  };
  return result;
}

/**
 * Sincronización PDF→código ("backward"): dado un punto del PDF (página +
 * coordenadas), devuelve el fichero .tex y línea de origen. `synctex edit`
 * devuelve la ruta de entrada como ruta ABSOLUTA dentro del workspace (p.ej.
 * "/workspaces/<jobId>/./secciones/intro.tex") — se recorta el prefijo del
 * workspace para dejarla relativa, tal y como la guarda ProjectFile.path.
 */
async function runBackward(workspacePath: string, pdfRelativePath: string, page: number, x: number, y: number): Promise<SyncTexJobResult> {
  const { stdout } = await run("synctex", ["edit", "-o", `${page}:${x}:${y}:${pdfRelativePath}`], workspacePath);
  const fields = parseFields(stdout);
  const rawInput = fields.get("Input");
  const line = Number(fields.get("Line"));
  if (!rawInput || !Number.isFinite(line)) return { found: false };

  let file = rawInput;
  if (file.startsWith(workspacePath)) file = file.slice(workspacePath.length);
  file = file.replace(/^\/?\.?\//, "").replace(/^\/+/, "");

  const result: SyncTexBackwardResult = { found: true, file, line };
  return result;
}

export async function runSynctexQuery(data: SyncTexJobData): Promise<SyncTexJobResult> {
  const { workspacePath, pdfRelativePath, query } = data;
  if (query.mode === "forward") {
    return runForward(workspacePath, pdfRelativePath, query.file, query.line, query.column);
  }
  return runBackward(workspacePath, pdfRelativePath, query.page, query.x, query.y);
}
