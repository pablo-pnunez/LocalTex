const ISSUES_URL = "https://github.com/pablo-pnunez/LocalTex/issues/new";

export interface FeedbackLink {
  label: string;
  hint: string;
  href: string;
}

const link = (template: string, label: string, hint: string, labels: string): FeedbackLink => ({
  label,
  hint,
  // `template` rellena el formulario (y aplica su etiqueta siempre); `labels` solo
  // sirve de respaldo para quien tenga permisos de triaje en el repositorio.
  href: `${ISSUES_URL}?template=${template}&labels=${labels}`
});

/** Enlaces que abren una issue de GitHub ya etiquetada según el tipo. */
export const FEEDBACK_LINKS: FeedbackLink[] = [
  link("bug.yml", "Informar de un error", "Algo no funciona", "bug"),
  link("mejora.yml", "Sugerir una mejora", "Una idea o petición", "enhancement")
];
