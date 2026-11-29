import type { CompileLogEntry } from "@localtex/shared-types";

// Con -file-line-error, pdflatex/latexmk imprime los errores como "archivo:línea: mensaje".
const FILE_LINE_ERROR = /^(.+?):(\d+):\s*(.+)$/;
const LATEX_WARNING = /^(LaTeX|Package \S+|Class \S+) Warning: (.+)$/;
const GENERIC_ERROR = /^! (.+)$/;

// (pdf)latex corta cada línea de su log de terminal a un ancho fijo — sin
// ningún marcador, el mensaje simplemente sigue en la línea de abajo. Sin
// recomponerlo, un mensaje largo (habitual: rutas de paquete largas +
// "LaTeX Error: ...") llega al usuario cortado a mitad de frase. El ancho
// exacto depende de la instalación; 72 es un umbral conservador (el valor
// típico ronda 79) que prefiere unir de más a dejar un mensaje incompleto.
const WRAP_WIDTH = 72;

/**
 * Parser deliberadamente simple (regex sobre el stdout combinado de
 * latexmk/pdflatex), suficiente para mostrar al usuario qué falló y en qué
 * fichero/línea aproximada. No sustituye a un parser real de logs de TeX.
 */
export function parseLatexLog(output: string): CompileLogEntry[] {
  const entries: CompileLogEntry[] = [];
  const lines = output.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    const fileLineMatch = FILE_LINE_ERROR.exec(line);
    if (fileLineMatch) {
      const [, file = "", lineNo = "0"] = fileLineMatch;
      const { message, lastIndex } = joinWrappedLine(lines, i, fileLineMatch[3] ?? "");
      i = lastIndex;
      entries.push({ severity: "error", message, file, line: Number(lineNo) });
      continue;
    }

    const warningMatch = LATEX_WARNING.exec(line);
    if (warningMatch) {
      const { message, lastIndex } = joinWrappedLine(lines, i, warningMatch[2] ?? "");
      i = lastIndex;
      entries.push({ severity: "warning", message, file: null, line: null });
      continue;
    }

    const genericMatch = GENERIC_ERROR.exec(line);
    if (genericMatch) {
      const { message, lastIndex } = joinWrappedLine(lines, i, genericMatch[1] ?? "");
      i = lastIndex;
      entries.push({ severity: "error", message, file: null, line: null });
    }
  }

  return entries;
}

/**
 * Si la línea `startIndex` (de longitud `lines[startIndex].length`) llegó al
 * ancho de corte, asume que continúa en la siguiente y la concatena (sin
 * separador: el corte cae a mitad de palabra) — y sigue repitiendo mientras
 * la línea consumida también llegue al ancho de corte.
 */
function joinWrappedLine(lines: string[], startIndex: number, firstPart: string): { message: string; lastIndex: number } {
  let message = firstPart;
  let i = startIndex;
  let lastLineLength = lines[startIndex]!.length;
  while (lastLineLength >= WRAP_WIDTH && i + 1 < lines.length) {
    i += 1;
    message += lines[i];
    lastLineLength = lines[i]!.length;
  }
  return { message: message.trim(), lastIndex: i };
}
