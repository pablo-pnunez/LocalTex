/**
 * Copia texto al portapapeles. `navigator.clipboard` solo existe en contextos
 * seguros (HTTPS o localhost); si la app se sirve por HTTP en la red local no
 * está disponible, así que se recurre a `document.execCommand("copy")` con un
 * textarea temporal. Devuelve si la copia ha funcionado.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permiso denegado o documento sin foco: probamos el método antiguo.
    }
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  textarea.remove();
  previousFocus?.focus?.();
  return ok;
}
