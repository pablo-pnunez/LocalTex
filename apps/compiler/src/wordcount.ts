import { spawn } from "node:child_process";
import { fileArgument, toolEnv } from "./tool-env.js";
import type { WordCountJobData, WordCountJobResult, WordCountStats } from "@localtex/shared-types";

const WORDCOUNT_TIMEOUT_MS = 10_000;

function runTexcount(mainFilePath: string, cwd: string): Promise<{ output: string; exitCode: number | null }> {
  return new Promise((resolve) => {
    // -inc: sigue \input/\include (necesario en proyectos multi-fichero como
    // la plantilla de tesis). -sum: consolida el recuento de todos los
    // ficheros incluidos en un único bloque final, en vez de uno por fichero.
    const child = spawn("texcount", ["-inc", "-sum", fileArgument(mainFilePath)], { cwd, env: toolEnv(cwd) });
    let output = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), WORDCOUNT_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => (output += chunk.toString()));
    child.stderr.on("data", (chunk) => (output += chunk.toString()));

    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ output, exitCode });
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ output: `[wordcount] no se pudo ejecutar "texcount": ${err.message}`, exitCode: null });
    });
  });
}

/** Extrae "Etiqueta: N" de la salida de texcount con una regex tolerante a la puntuación/paréntesis de cada etiqueta. */
function grabCount(output: string, label: string): number {
  const match = output.match(new RegExp(`${label}[^:]*:\\s*(\\d+)`, "i"));
  return match ? Number(match[1]) : 0;
}

function parseTexcountOutput(output: string): WordCountStats {
  return {
    words: grabCount(output, "Words in text"),
    headerWords: grabCount(output, "Words in headers"),
    captionWords: grabCount(output, "Words outside text"),
    headers: grabCount(output, "Number of headers"),
    floats: grabCount(output, "Number of floats"),
    mathInline: grabCount(output, "Number of math inlines"),
    mathDisplay: grabCount(output, "Number of math displayed")
  };
}

export async function runWordCount(data: WordCountJobData): Promise<WordCountJobResult> {
  const { output, exitCode } = await runTexcount(data.mainFilePath, data.workspacePath);
  if (exitCode !== 0) {
    return { success: false, error: output.trim() || `texcount terminó con código ${exitCode}` };
  }
  return { success: true, stats: parseTexcountOutput(output) };
}
