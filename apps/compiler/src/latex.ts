import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { CompileEngine, CompileJobData, CompileJobResult } from "@localtex/shared-types";
import { env } from "./env.js";
import { listAuxFiles } from "./aux-files.js";
import { parseLatexLog } from "./log-parser.js";
import { seedLualatexCache } from "./lualatex-cache.js";
import { fileArgument, toolEnv } from "./tool-env.js";

// Flags de latexmk que seleccionan el motor y el modo de generación de PDF:
// "-pdf" usa pdflatex, "-pdfxe"/"-pdflua" generan el PDF directamente con
// xelatex/lualatex (necesarios para plantillas con fontspec/unicode).
const ENGINE_FLAGS: Record<CompileEngine, string> = {
  pdflatex: "-pdf",
  xelatex: "-pdfxe",
  lualatex: "-pdflua"
};

interface ProcessResult {
  output: string;
  exitCode: number | null;
  timedOut: boolean;
}

/**
 * Matar solo a latexmk dejaría vivo a pdflatex: seguiría consumiendo CPU y,
 * al conservar abierta la salida, el trabajo no terminaría nunca.
 */
function killProcessGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL"); // pid negativo = el grupo entero
  } catch {
    // el grupo ya había terminado
  }
}

function runWithTimeout(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    // Ya cancelado: no se llega a lanzar nada.
    if (signal.aborted) return resolve({ output: "", exitCode: null, timedOut: false });

    // detached: el hijo encabeza su propio grupo de procesos, para poder matar
    // de golpe a latexmk y a lo que este lance (pdflatex, bibtex…).
    const child = spawn(command, args, { cwd, env: toolEnv(cwd), detached: true });
    let output = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessGroup(child.pid);
    }, timeoutMs);

    const abort = () => killProcessGroup(child.pid);
    signal.addEventListener("abort", abort, { once: true });
    const finish = (result: ProcessResult) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve(result);
    };

    child.stdout.on("data", (chunk) => (output += chunk.toString()));
    child.stderr.on("data", (chunk) => (output += chunk.toString()));

    child.on("close", (exitCode) => finish({ output, exitCode, timedOut }));

    child.on("error", (err) => {
      output += `\n[compiler] no se pudo ejecutar "${command}": ${err.message}`;
      finish({ output, exitCode: null, timedOut: false });
    });
  });
}

const THUMBNAIL_TIMEOUT_MS = 20_000;
const THUMBNAIL_DPI = 48; // un A4 queda en unos 400×560 px

/**
 * PNG de la primera página del PDF, con Ghostscript (incluido en TeX Live).
 * Es un extra: si falla, la compilación sigue siendo correcta.
 */
async function renderThumbnail(
  workspacePath: string,
  pdfRelativePath: string,
  signal: AbortSignal
): Promise<string | undefined> {
  const relativePath = "out/thumbnail.png";
  const target = join(workspacePath, relativePath);
  // El documento ha podido dejar algo en esa ruta (incluso un enlace simbólico).
  await rm(target, { recursive: true, force: true });

  const { exitCode } = await runWithTimeout(
    "gs",
    [
      "-P-", // no cargar ficheros de arranque desde el workspace del usuario
      "-dSAFER",
      "-dBATCH",
      "-dNOPAUSE",
      "-dQUIET",
      "-sDEVICE=png16m",
      "-dFirstPage=1",
      "-dLastPage=1",
      "-dUseCropBox",
      "-dTextAlphaBits=4",
      "-dGraphicsAlphaBits=4",
      `-r${THUMBNAIL_DPI}`,
      `-sOutputFile=${target}`,
      join(workspacePath, pdfRelativePath)
    ],
    workspacePath,
    THUMBNAIL_TIMEOUT_MS,
    signal
  );

  return exitCode === 0 && existsSync(target) ? relativePath : undefined;
}

/**
 * Ejecuta latexmk sobre un workspace ya materializado por apps/api. Nunca
 * lanza — cualquier fallo de compilación se refleja en el resultado, no como
 * excepción, para que el job de BullMQ se marque "completed" (con
 * success:false) y no reintente indefinidamente un LaTeX roto.
 *
 * Abortar `signal` mata los procesos en curso; apps/api descarta el resultado.
 */
export async function runLatexCompile(data: CompileJobData, signal: AbortSignal): Promise<CompileJobResult> {
  const outDir = join(data.workspacePath, "out");
  await mkdir(outDir, { recursive: true });
  if (data.engine === "lualatex") await seedLualatexCache(data.workspacePath);

  const args = [
    // Sin ficheros de configuración: un latexmkrc del proyecto es código Perl
    // que latexmk ejecutaría.
    "-norc",
    ENGINE_FLAGS[data.engine],
    "-interaction=nonstopmode",
    "-halt-on-error",
    "-file-line-error",
    "-synctex=1", // genera <jobname>.synctex.gz, usado para sincronizar código↔PDF (ver synctex.ts)
    `-output-directory=${outDir}`,
    fileArgument(data.mainFilePath)
  ];

  const timeoutSeconds = data.timeoutSeconds ?? env.COMPILE_TIMEOUT_SECONDS;
  const deadline = Date.now() + timeoutSeconds * 1000;
  const jobName = basename(data.mainFilePath).replace(/\.tex$/i, "");
  const pdfPath = join(outDir, `${jobName}.pdf`);

  const latexmk = () =>
    runWithTimeout("latexmk", args, data.workspacePath, Math.max(0, deadline - Date.now()), signal);

  let run = await latexmk();
  // Unos auxiliares heredados pueden hacer fallar un documento correcto: ante
  // cualquier fallo se repite desde cero, dentro del mismo límite de tiempo.
  const failed = run.exitCode !== 0 || !existsSync(pdfPath);
  if (data.reusesAux && failed && !run.timedOut && !signal.aborted) {
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    run = await latexmk();
  }
  const { output, exitCode, timedOut } = run;

  const log = parseLatexLog(output);
  if (timedOut) {
    log.push({
      severity: "error",
      message: `Compilación cancelada: excedió el límite de ${timeoutSeconds}s`,
      file: null,
      line: null
    });
  }

  const pdfRelativePath = `out/${jobName}.pdf`;
  const pdfExists = existsSync(pdfPath);

  const success = exitCode === 0 && pdfExists;

  return {
    success,
    timedOut,
    log,
    pdfRelativePath: pdfExists ? pdfRelativePath : undefined,
    thumbnailRelativePath: success ? await renderThumbnail(data.workspacePath, pdfRelativePath, signal) : undefined,
    // Como la miniatura, es un extra: si falla, la compilación sigue siendo correcta.
    auxFiles: success ? await listAuxFiles(outDir, jobName).catch(() => []) : undefined
  };
}
