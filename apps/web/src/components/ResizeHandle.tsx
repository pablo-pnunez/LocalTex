import { useRef } from "react";

/**
 * Barra fina y arrastrable entre columnas. Reporta el delta en X de cada movimiento, no la posición absoluta.
 *
 * Usa la Pointer Capture API (`setPointerCapture`) en vez de escuchar
 * mousemove/mouseup en `window`: la columna de la derecha contiene un
 * <iframe> (la vista previa del PDF una vez compilado), que es un documento
 * aparte — el ratón moviéndose por encima suyo no genera eventos en el
 * documento padre, así que un listener en `window` nunca ve el mouseup y el
 * arrastre se queda "pegado" indefinidamente. Capturando el puntero en el
 * propio manejador, el navegador le sigue entregando pointermove/pointerup
 * aunque el cursor pase por encima del iframe.
 *
 * Como red de seguridad adicional (por si algún navegador no reencamina del
 * todo bien los eventos capturados sobre un iframe), también se desactivan
 * los eventos de puntero de cualquier iframe de la página mientras dura el
 * arrastre — así el ratón nunca "entra" realmente en el documento del PDF.
 */
export function ResizeHandle({ onDrag }: { onDrag: (deltaX: number) => void }) {
  const lastXRef = useRef(0);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    lastXRef.current = e.clientX;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.body.classList.add("resizing-columns");
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    // e.buttons === 0 sin haber recibido pointerup (p.ej. se soltó el botón
    // fuera de la ventana) — se trata como fin de arrastre para no quedarse
    // "pegado".
    if (e.buttons === 0) {
      endDrag(e);
      return;
    }
    const delta = e.clientX - lastXRef.current;
    lastXRef.current = e.clientX;
    onDrag(delta);
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    document.body.classList.remove("resizing-columns");
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  return (
    <div
      className="resize-handle"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    />
  );
}
