import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import type { Theme } from "./theme.js";

// Los colores son variables de styles.css, que cambian con el tema de la
// aplicación; lo único propio de cada tema es el indicador `dark`.
const spec = {
  "&": { color: "var(--text)", backgroundColor: "var(--editor-bg)" },
  // El cursor ya señala el foco; sin esto se dibuja un borde punteado alrededor del código.
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-code)", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--text)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--selection)"
  },
  ".cm-gutters": { backgroundColor: "var(--editor-bg)", color: "var(--text-muted)", border: "none" },
  // Translúcido: la selección se dibuja por debajo de la línea activa.
  ".cm-activeLine": { backgroundColor: "var(--active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--active-line)", color: "var(--text)" },
  ".cm-selectionMatch": { backgroundColor: "var(--accent-soft)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--accent-soft)", outline: "1px solid var(--accent)" },
  ".cm-searchMatch": { backgroundColor: "var(--accent-amber-soft)", outline: "1px solid var(--accent-amber)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--selection)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--bg-subtle)", borderColor: "var(--border)", color: "var(--text-muted)" },
  ".cm-panels": { backgroundColor: "var(--bg-subtle)", color: "var(--text)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-textfield": { backgroundColor: "var(--bg-elevated)", border: "1px solid var(--border)" },
  ".cm-button": { backgroundImage: "none", backgroundColor: "var(--bg-elevated)", border: "1px solid var(--border)" },
  ".cm-tooltip": {
    backgroundColor: "var(--bg-elevated)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    overflow: "hidden"
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--brand)", color: "white" }
};

// Nombres de los tokens del modo "stex": tag, keyword, atom, comment, number…
const highlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword], color: "var(--syntax-command)" },
  { tag: [tags.atom, tags.string], color: "var(--syntax-argument)" },
  { tag: [tags.number, tags.special(tags.variableName)], color: "var(--syntax-math)" },
  { tag: tags.comment, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: tags.bracket, color: "var(--text)" },
  { tag: tags.invalid, color: "var(--error)" }
]);

export function editorTheme(theme: Theme): Extension {
  return [EditorView.theme(spec, { dark: theme === "dark" }), syntaxHighlighting(highlight)];
}
