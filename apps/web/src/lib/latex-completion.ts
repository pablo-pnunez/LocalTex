import { autocompletion, snippet, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";

// [comando, plantilla con argumentos (sintaxis de snippet de CodeMirror), descripción]
const COMMANDS: [string, string | null, string?][] = [
  ["documentclass", "documentclass{${article}}"],
  ["usepackage", "usepackage{${}}"],
  ["title", "title{${}}"],
  ["author", "author{${}}"],
  ["date", "date{${}}"],
  ["maketitle", null],
  ["tableofcontents", null],
  ["part", "part{${}}"],
  ["chapter", "chapter{${}}"],
  ["section", "section{${}}"],
  ["subsection", "subsection{${}}"],
  ["subsubsection", "subsubsection{${}}"],
  ["paragraph", "paragraph{${}}"],
  ["begin", "begin{${environment}}\n\t${}\n\\end{${environment}}"],
  ["end", "end{${}}"],
  ["label", "label{${}}"],
  ["ref", "ref{${}}"],
  ["eqref", "eqref{${}}"],
  ["pageref", "pageref{${}}"],
  ["cref", "cref{${}}"],
  ["Cref", "Cref{${}}"],
  ["autoref", "autoref{${}}"],
  ["cite", "cite{${}}"],
  ["citep", "citep{${}}"],
  ["citet", "citet{${}}"],
  ["footnote", "footnote{${}}"],
  ["caption", "caption{${}}"],
  ["centering", null],
  ["includegraphics", "includegraphics[width=${0.8\\linewidth}]{${}}"],
  ["include", "include{${}}"],
  ["input", "input{${}}"],
  ["bibliography", "bibliography{${}}"],
  ["bibliographystyle", "bibliographystyle{${plain}}"],
  ["textbf", "textbf{${}}"],
  ["textit", "textit{${}}"],
  ["texttt", "texttt{${}}"],
  ["textsc", "textsc{${}}"],
  ["underline", "underline{${}}"],
  ["emph", "emph{${}}"],
  ["mathbf", "mathbf{${}}"],
  ["mathrm", "mathrm{${}}"],
  ["mathcal", "mathcal{${}}"],
  ["mathbb", "mathbb{${}}"],
  ["text", "text{${}}"],
  ["frac", "frac{${}}{${}}"],
  ["sqrt", "sqrt{${}}"],
  ["sum", "sum_{${i=1}}^{${n}}"],
  ["prod", "prod_{${i=1}}^{${n}}"],
  ["int", "int_{${a}}^{${b}}"],
  ["lim", "lim_{${x \\to \\infty}}"],
  ["partial", null],
  ["nabla", null],
  ["infty", null],
  ["cdot", null],
  ["times", null],
  ["leq", null],
  ["geq", null],
  ["neq", null],
  ["approx", null],
  ["rightarrow", null],
  ["Rightarrow", null],
  ["leftrightarrow", null],
  ["ldots", null],
  ["cdots", null],
  ["left", null],
  ["right", null],
  ["alpha", null],
  ["beta", null],
  ["gamma", null],
  ["delta", null],
  ["epsilon", null],
  ["varepsilon", null],
  ["theta", null],
  ["lambda", null],
  ["mu", null],
  ["pi", null],
  ["rho", null],
  ["sigma", null],
  ["tau", null],
  ["phi", null],
  ["omega", null],
  ["Gamma", null],
  ["Delta", null],
  ["Theta", null],
  ["Lambda", null],
  ["Sigma", null],
  ["Omega", null],
  ["item", null],
  ["hline", null],
  ["newpage", null],
  ["clearpage", null],
  ["vspace", "vspace{${}}"],
  ["hspace", "hspace{${}}"],
  ["newcommand", "newcommand{\\${name}}[${1}]{${}}"],
  ["renewcommand", "renewcommand{\\${name}}{${}}"],
  ["url", "url{${}}"],
  ["href", "href{${url}}{${text}}"],
  ["textwidth", null],
  ["linewidth", null],
  ["noindent", null],
  ["newline", null],
  ["bigskip", null],
  ["medskip", null],
  ["smallskip", null],
  ["abstract", null]
];

const ENVIRONMENTS = [
  "document", "abstract", "itemize", "enumerate", "description", "equation", "equation*", "align", "align*",
  "gather", "gather*", "multline", "split", "cases", "matrix", "pmatrix", "bmatrix", "vmatrix", "figure",
  "figure*", "table", "table*", "tabular", "center", "flushleft", "flushright", "quote", "quotation", "verbatim",
  "lstlisting", "minted", "tikzpicture", "theorem", "lemma", "proposition", "corollary", "definition", "proof",
  "remark", "example", "thebibliography", "minipage", "subfigure", "algorithm", "algorithmic", "frame"
];

/** `\label{...}` definidos en el documento — sugeridos dentro de \ref{}, \cref{}, etc. */
function labelsIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\\label\{([^}\s]+)\}/g)].map((m) => m[1]!))];
}

const REF_COMMANDS = "ref|eqref|pageref|cref|Cref|autoref|vref|nameref";

function latexSource(context: CompletionContext): CompletionResult | null {
  const lineText = context.state.doc.lineAt(context.pos).text;
  const lineStart = context.state.doc.lineAt(context.pos).from;
  const before = lineText.slice(0, context.pos - lineStart);
  const after = lineText.slice(context.pos - lineStart);

  // \begin{ent  → entornos, con su \end{} correspondiente.
  const env = /\\begin\{([A-Za-z*]*)$/.exec(before);
  if (env) {
    const from = context.pos - env[0].length;
    const to = after.startsWith("}") ? context.pos + 1 : context.pos;
    return {
      from,
      to,
      filter: false,
      options: ENVIRONMENTS.filter((e) => e.startsWith(env[1]!)).map(
        (name): Completion => ({
          label: `\\begin{${name}}`,
          displayLabel: name,
          type: "keyword",
          apply: snippet(`\\begin{${name}}\n\t\${}\n\\end{${name}}`)
        })
      )
    };
  }

  // \ref{ab  → etiquetas del documento.
  const ref = new RegExp(`\\\\(?:${REF_COMMANDS})\\{([^}]*)$`).exec(before);
  if (ref) {
    return {
      from: context.pos - ref[1]!.length,
      options: labelsIn(context.state.doc.toString()).map((label): Completion => ({ label, type: "variable" })),
      validFor: /^[^}]*$/
    };
  }

  // \com  → comandos.
  const cmd = context.matchBefore(/\\[A-Za-z]*/);
  if (!cmd || (cmd.from === cmd.to && !context.explicit)) return null;
  return {
    from: cmd.from,
    validFor: /^\\[A-Za-z]*$/,
    options: COMMANDS.map(
      ([name, template]): Completion => ({
        label: `\\${name}`,
        type: template ? "function" : "constant",
        apply: template ? snippet(`\\${template}`) : undefined
      })
    )
  };
}

/** Autocompletado de LaTeX: comandos, entornos (\begin{…} + \end{…}) y etiquetas (\ref{…}). */
export const latexAutocompletion = autocompletion({ override: [latexSource] });
