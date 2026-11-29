/**
 * Desplazamiento suave "persecutorio" de un contenedor: cada fotograma acerca
 * `scrollTop` al destino una fracción que depende del tiempo transcurrido
 * (interpolación exponencial, independiente de los FPS). Si llega un destino
 * nuevo mientras anima, simplemente se cambia el objetivo — ideal para el
 * scroll sincronizado, donde el destino se actualiza sin parar.
 *
 * - `onFrame` se llama tras cada paso: el llamador lo usa para ignorar los
 *   eventos de scroll que provoca la propia animación.
 * - Si el usuario toca el contenedor (rueda, táctil, arrastre) la animación se
 *   cancela para no pelearse con él.
 */
const TIME_CONSTANT_MS = 90; // menor = más rápido/seco; mayor = más flotante
const JUMP_VIEWPORTS = 4; // más lejos que esto (en alturas de vista) salta directo

export interface SmoothScroller {
  scrollTo(el: HTMLElement, target: number, onFrame?: () => void): void;
  cancel(): void;
}

export function createSmoothScroller(): SmoothScroller {
  let raf = 0;
  let current: HTMLElement | null = null;
  let target = 0;
  let onFrameCb: (() => void) | undefined;
  let last = 0;

  const cancel = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (current) {
      current.removeEventListener("wheel", cancel);
      current.removeEventListener("touchstart", cancel);
      current.removeEventListener("pointerdown", cancel);
    }
    current = null;
  };

  const step = (now: number) => {
    const el = current;
    if (!el) return;
    const dt = Math.min(64, now - last);
    last = now;
    const diff = target - el.scrollTop;
    onFrameCb?.();
    if (Math.abs(diff) < 0.5) {
      el.scrollTop = target;
      cancel();
      return;
    }
    const move = diff * (1 - Math.exp(-dt / TIME_CONSTANT_MS));
    // scrollTop puede redondearse a enteros: sin un mínimo de 1px la cola de la animación se atascaría
    el.scrollTop += Math.abs(move) < 1 ? Math.sign(diff) : move;
    raf = requestAnimationFrame(step);
  };

  return {
    scrollTo(el, nextTarget, onFrame) {
      const max = el.scrollHeight - el.clientHeight;
      target = Math.min(Math.max(0, nextTarget), max);
      onFrameCb = onFrame;
      if (Math.abs(target - el.scrollTop) > el.clientHeight * JUMP_VIEWPORTS) {
        cancel();
        onFrame?.();
        el.scrollTop = target;
        return;
      }
      if (current !== el) {
        cancel();
        current = el;
        el.addEventListener("wheel", cancel, { passive: true });
        el.addEventListener("touchstart", cancel, { passive: true });
        el.addEventListener("pointerdown", cancel);
      }
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    },
    cancel
  };
}
