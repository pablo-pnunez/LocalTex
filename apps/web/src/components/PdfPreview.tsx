import { createSmoothScroller } from "../lib/smooth-scroll.js";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { TextLayer, type PageViewport, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
// El worker de pdf.js corre en un Worker aparte; Vite resuelve esta URL en build.
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { ProjectViewState } from "@localtex/shared-types";
import { AddIcon, DownloadIcon, MinusIcon } from "./icons.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

/** Parte del estado de vista por usuario/proyecto (ver view-state.ts en shared-types) que gestiona el visor. */
export type PdfViewState = Pick<ProjectViewState, "pdfPage" | "pdfPageFrac" | "pdfZoom">;

export interface PdfPreviewHandle {
  /** Desplaza la vista a una posición del PDF y la resalta brevemente — usado por la sincronización código→PDF (ver ProjectEditorPage). */
  scrollToPosition(page: number, y: number): void;
  /** Pone una posición arriba del todo, con desplazamiento suave y sin resaltarla — scroll sincronizado con el código. */
  scrollToPositionSilently(page: number, y: number, onFrame?: () => void): void;
}

interface PdfPreviewProps {
  blob: Blob | null;
  /** Hay una compilación en curso: muestra barra de progreso y aviso sobre el PDF (que se conserva hasta que llegue el nuevo). */
  compiling?: boolean;
  /** Nombre sugerido al descargar el PDF (ver botón de descarga de la barra de herramientas). */
  downloadFileName?: string;
  /**
   * Ctrl/Cmd + doble clic sobre una página: reporta la página (1-based) y el
   * punto exacto en puntos (72dpi, origen en la esquina superior izquierda),
   * el mismo sistema de coordenadas que usa SyncTeX — sincronización PDF→código.
   */
  onBackwardSync?: (page: number, x: number, y: number) => void;
  /** Se llama en cada scroll con la posición (página, x, y en puntos) que hay arriba del visor — scroll sincronizado con el código. */
  onScrollPosition?: (page: number, x: number, y: number) => void;
  /** Posición y zoom con los que se abrió el proyecto la última vez; se aplican al cargar el primer PDF. Solo se leen al montar. */
  initialView?: PdfViewState;
  /** Se llama al cambiar la posición de lectura (página + fracción) o el zoom, para guardarlos. */
  onViewChange?: (patch: PdfViewState) => void;
}

// pdf.js: viewport scale=1 equivale a 1px CSS por punto (72dpi). Se recalcula
// para encajar el ancho de la columna, con este tope para no sobre-escalar en
// columnas muy anchas.
const MAX_RENDER_SCALE = 2.5;
const FALLBACK_RENDER_SCALE = 1.3;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

type ZoomMode = "fit-width" | number;

/** Siguiente escalón de ZOOM_STEPS por encima o por debajo de `current`. */
function nextZoomStep(current: number, direction: 1 | -1): number {
  const steps = direction === 1 ? ZOOM_STEPS : [...ZOOM_STEPS].reverse();
  const next = steps.find((s) => (direction === 1 ? s > current + 0.001 : s < current - 0.001));
  return next ?? steps[steps.length - 1]!;
}

// Ctrl + rueda: recorrido (en px) que hay que acumular para saltar un escalón.
// Una muesca de ratón lo supera de golpe; el pellizco del panel táctil manda
// muchos eventos pequeños que se van sumando.
const WHEEL_ZOOM_THRESHOLD = 50;
/** Equivalencia en px de una "línea" de rueda (Firefox con deltaMode por líneas). */
const WHEEL_LINE_PX = 40;

/** Punto del documento que debe quedarse bajo el puntero al cambiar el zoom. */
interface ZoomAnchor {
  page: number;
  fracX: number;
  fracY: number;
  offsetX: number;
  offsetY: number;
}

/** Suma del relleno izquierdo y derecho de `.pdf-pages` en styles.css. */
const PAGES_SIDE_PADDING = 16;

/**
 * Vista previa del PDF renderizada con pdf.js (en vez del <iframe> nativo
 * anterior): imprescindible para la sincronización código↔PDF, ya que un
 * visor de PDF nativo del navegador es un documento aparte del que no se
 * pueden leer coordenadas de clic ni controlar el scroll con precisión.
 * Incluye su propia barra de herramientas (zoom (con ajuste al ancho), página
 * actual, descargar) y una capa de texto invisible superpuesta a cada
 * <canvas> que permite seleccionar y copiar el texto del PDF.
 */
export const PdfPreview = forwardRef<PdfPreviewHandle, PdfPreviewProps>(function PdfPreview(
  { blob, compiling = false, downloadFileName, onBackwardSync, onScrollPosition, initialView, onViewChange },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const pageElsRef = useRef<HTMLDivElement[]>([]);
  const scaleRef = useRef(FALLBACK_RENDER_SCALE);
  const loadTokenRef = useRef(0);
  // Distingue pasos de render sucesivos del MISMO documento (zoom, columna
  // redimensionada) — loadTokenRef solo cambia al cargar un blob distinto,
  // así que no basta para invalidar un paso de render superado por otro.
  const renderPassRef = useRef(0);
  const activeRenderTasksRef = useRef<RenderTask[]>([]);
  // Posición de lectura (página 1-based + fracción vertical dentro de ella) a
  // restaurar tras recargar el documento (recompilación) o volver a
  // renderizar (zoom, columna redimensionada): al vaciar el contenedor el
  // navegador reinicia el scroll a 0, así que se captura antes de vaciarlo.
  const pendingScrollRef = useRef<{ page: number; frac: number } | null>(null);
  const rebuildingRef = useRef(false);
  const zoomAnchorRef = useRef<ZoomAnchor | null>(null);
  const smoothScrollerRef = useRef(createSmoothScroller());
  useEffect(() => () => smoothScrollerRef.current.cancel(), []);
  const onScrollPositionRef = useRef(onScrollPosition);
  onScrollPositionRef.current = onScrollPosition;
  const onBackwardSyncRef = useRef(onBackwardSync);
  onBackwardSyncRef.current = onBackwardSync;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  // Posición guardada de la sesión anterior: se pasa a pendingScrollRef al
  // cargar el primer PDF (no antes — con blob nulo el efecto de carga la borraría).
  const initialScrollRef = useRef<{ page: number; frac: number } | null>(
    initialView?.pdfPage ? { page: initialView.pdfPage, frac: initialView.pdfPageFrac ?? 0 } : null
  );

  const [numPages, setNumPages] = useState(0);
  const [renderVersion, setRenderVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoomMode, setZoomMode] = useState<ZoomMode>(() => initialView?.pdfZoom ?? "fit-width");
  const [currentPage, setCurrentPage] = useState(1);
  // Texto que el usuario está escribiendo en el campo de página (null = mostrar currentPage).
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const zoomModeRef = useRef(zoomMode);
  zoomModeRef.current = zoomMode;

  function captureScrollAnchor() {
    const container = containerRef.current;
    if (!container || pendingScrollRef.current) return;
    const els = pageElsRef.current;
    if (els.length === 0) return;
    const threshold = container.scrollTop + 10;
    let idx = 0;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (el && el.offsetTop <= threshold) idx = i;
    }
    const el = els[idx];
    if (!el) return;
    pendingScrollRef.current = {
      page: idx + 1,
      frac: Math.max(0, (container.scrollTop - el.offsetTop) / Math.max(1, el.offsetHeight))
    };
  }

  useEffect(() => {
    onViewChangeRef.current?.({ pdfZoom: zoomMode });
  }, [zoomMode]);

  // Ctrl/Cmd + rueda (o pellizco en el panel táctil) sobre el PDF: cambia su
  // zoom en vez del de toda la web. El listener es nativo y no pasivo porque el
  // onWheel de React no permite preventDefault().
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let accumulated = 0;

    function captureZoomAnchor(clientX: number, clientY: number) {
      // Si ya hay uno pendiente, el DOM se está reconstruyendo: se conserva.
      if (!container || zoomAnchorRef.current) return;
      const els = pageElsRef.current;
      let idx = 0;
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (el && el.getBoundingClientRect().top <= clientY) idx = i;
      }
      const el = els[idx];
      if (!el) return;
      const pageRect = el.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      zoomAnchorRef.current = {
        page: idx + 1,
        fracX: (clientX - pageRect.left) / Math.max(1, pageRect.width),
        fracY: (clientY - pageRect.top) / Math.max(1, pageRect.height),
        offsetX: clientX - containerRect.left,
        offsetY: clientY - containerRect.top
      };
    }

    function handleWheel(e: WheelEvent) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
      // Al cambiar de sentido no se arrastra lo acumulado en el anterior.
      if (Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
      accumulated += delta;
      if (Math.abs(accumulated) < WHEEL_ZOOM_THRESHOLD) return;
      const direction = accumulated < 0 ? 1 : -1;
      accumulated = 0;

      const mode = zoomModeRef.current;
      const next = nextZoomStep(mode === "fit-width" ? scaleRef.current : mode, direction);
      if (next === mode) return; // ya en el tope
      captureZoomAnchor(e.clientX, e.clientY);
      zoomModeRef.current = next;
      setZoomMode(next);
    }

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      scrollToPositionSilently(page, y, onFrame) {
        const container = containerRef.current;
        const pageEl = pageElsRef.current[page - 1];
        if (!container || !pageEl) return;
        smoothScrollerRef.current.scrollTo(container, pageEl.offsetTop + y * scaleRef.current, onFrame);
      },
      scrollToPosition(page, y) {
        const container = containerRef.current;
        const pageEl = pageElsRef.current[page - 1];
        if (!container || !pageEl) return;
        const yPx = y * scaleRef.current;
        const targetTop = pageEl.offsetTop + yPx - container.clientHeight / 3;
        container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });

        const flash = document.createElement("div");
        flash.className = "pdf-sync-flash";
        flash.style.top = `${Math.max(0, yPx - 12)}px`;
        pageEl.appendChild(flash);
        setTimeout(() => flash.remove(), 1200);
      }
    }),
    []
  );

  // Carga el documento cuando cambia el blob compilado.
  useEffect(() => {
    const myToken = ++loadTokenRef.current;
    setLoadError(null);
    if (blob && initialScrollRef.current && !pendingScrollRef.current) {
      pendingScrollRef.current = initialScrollRef.current;
      initialScrollRef.current = null;
      setCurrentPage(pendingScrollRef.current.page);
    }
    captureScrollAnchor();
    rebuildingRef.current = true;
    void pdfDocRef.current?.cleanup();
    pdfDocRef.current = null;
    pageElsRef.current = [];
    setNumPages(0);
    if (!pendingScrollRef.current) setCurrentPage(1);
    activeRenderTasksRef.current.forEach((task) => task.cancel());
    activeRenderTasksRef.current = [];
    if (containerRef.current) containerRef.current.innerHTML = "";
    if (!blob) {
      pendingScrollRef.current = null;
      rebuildingRef.current = false;
      return;
    }

    void (async () => {
      const data = await blob.arrayBuffer();
      if (myToken !== loadTokenRef.current) return;
      try {
        const doc = await pdfjsLib.getDocument({ data }).promise;
        if (myToken !== loadTokenRef.current) {
          void doc.cleanup();
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
      } catch (err) {
        if (myToken === loadTokenRef.current) {
          rebuildingRef.current = false;
          setLoadError(err instanceof Error ? err.message : "No se pudo cargar el PDF");
        }
      }
    })();
  }, [blob]);

  // Renderiza todas las páginas a <canvas> (+ su capa de texto seleccionable),
  // ajustando la escala al ancho disponible o al zoom explícito elegido en la
  // barra de herramientas. Se repite si cambia el nº de páginas (nuevo
  // documento), `renderVersion` (columna redimensionada) o el zoom.
  useEffect(() => {
    const doc = pdfDocRef.current;
    const container = containerRef.current;
    if (!doc || !container || numPages === 0) return;
    const myToken = loadTokenRef.current;
    const myRenderPass = ++renderPassRef.current;

    // Cancela cualquier render de página en curso de un paso anterior ANTES
    // de tocar el DOM. El ResizeObserver de más abajo dispara un primer
    // ajuste casi nada más montar (comportamiento estándar de
    // ResizeObserver.observe()), lo que solapaba un segundo paso de render
    // con el primero: `container.innerHTML = ""` borraba el <canvas> de una
    // página cuyo `page.render()` seguía en curso, y su promesa se quedaba
    // colgada para siempre (ni resuelve ni rechaza) — sin cancelarla
    // explícitamente, pdf.js no la da por terminada.
    activeRenderTasksRef.current.forEach((task) => task.cancel());
    activeRenderTasksRef.current = [];

    captureScrollAnchor();
    // Mientras se reconstruye el DOM el scroll salta a 0; handleScroll lo
    // ignora para no reportar "página 1" ni mover el editor de código.
    rebuildingRef.current = true;
    void (async () => {
      container.innerHTML = "";
      pageElsRef.current = [];
      const availableWidth = container.clientWidth - PAGES_SIDE_PADDING;
      const slots: { n: number; page: PDFPageProxy; viewport: PageViewport; canvas: HTMLCanvasElement; textLayerDiv: HTMLDivElement }[] = [];

      // Fase 1: crea TODOS los huecos de página (con su tamaño final) antes de
      // renderizar nada, para poder restaurar el scroll de una sola vez sin
      // que la vista pase por la primera página.
      const fragment = document.createDocumentFragment();
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        if (myToken !== loadTokenRef.current || myRenderPass !== renderPassRef.current) return;
        const unscaledViewport = page.getViewport({ scale: 1 });
        const scale =
          zoomMode === "fit-width"
            ? availableWidth > 0
              ? Math.min(availableWidth / unscaledViewport.width, MAX_RENDER_SCALE)
              : FALLBACK_RENDER_SCALE
            : zoomMode;
        scaleRef.current = scale;
        const viewport = page.getViewport({ scale });

        const pageEl = document.createElement("div");
        pageEl.className = "pdf-page";
        pageEl.style.width = `${viewport.width}px`;
        pageEl.style.height = `${viewport.height}px`;

        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        pageEl.appendChild(canvas);

        // Capa de texto: el <canvas> es solo píxeles, así que sin esto no se
        // podría seleccionar ni copiar el texto del PDF. Los <span> quedan
        // transparentes pero alineados exactamente sobre los glifos dibujados.
        const textLayerDiv = document.createElement("div");
        textLayerDiv.className = "textLayer";
        pageEl.appendChild(textLayerDiv);

        pageEl.addEventListener("dblclick", (e) => {
          if (!(e.ctrlKey || e.metaKey) || !onBackwardSyncRef.current) return;
          const rect = canvas.getBoundingClientRect();
          const x = (e.clientX - rect.left) / scaleRef.current;
          const y = (e.clientY - rect.top) / scaleRef.current;
          onBackwardSyncRef.current(n, x, y);
        });

        fragment.appendChild(pageEl);
        pageElsRef.current[n - 1] = pageEl;
        slots.push({ n, page, viewport, canvas, textLayerDiv });
      }
      container.appendChild(fragment);

      const zoomAnchor = zoomAnchorRef.current;
      const anchorPageEl = zoomAnchor ? pageElsRef.current[zoomAnchor.page - 1] : undefined;
      const pending = pendingScrollRef.current;
      if (zoomAnchor && anchorPageEl) {
        container.scrollTo({
          left: anchorPageEl.offsetLeft + zoomAnchor.fracX * anchorPageEl.offsetWidth - zoomAnchor.offsetX,
          top: anchorPageEl.offsetTop + zoomAnchor.fracY * anchorPageEl.offsetHeight - zoomAnchor.offsetY,
          behavior: "instant"
        });
        pendingScrollRef.current = null;
      } else if (pending) {
        const targetPageEl = pageElsRef.current[Math.min(pending.page, doc.numPages) - 1];
        if (targetPageEl) {
          container.scrollTo({ top: targetPageEl.offsetTop + pending.frac * targetPageEl.offsetHeight, behavior: "instant" });
        }
        pendingScrollRef.current = null;
      }
      zoomAnchorRef.current = null;
      // Los eventos de scroll de la restauración se entregan de forma asíncrona.
      requestAnimationFrame(() => {
        if (myRenderPass === renderPassRef.current) rebuildingRef.current = false;
      });

      // Fase 2: dibuja canvas y capa de texto página a página.
      for (const { page, viewport, canvas, textLayerDiv } of slots) {
        if (myToken !== loadTokenRef.current || myRenderPass !== renderPassRef.current) return;
        const renderTask = page.render({ canvas, viewport });
        activeRenderTasksRef.current.push(renderTask);
        try {
          await renderTask.promise;
        } catch {
          // Cancelado (paso de render superado) o error real de pdf.js — en
          // ambos casos no hay nada más que hacer con esta página.
          continue;
        } finally {
          activeRenderTasksRef.current = activeRenderTasksRef.current.filter((t) => t !== renderTask);
        }
        if (myToken !== loadTokenRef.current || myRenderPass !== renderPassRef.current) return;

        try {
          const textContent = await page.getTextContent();
          if (myToken !== loadTokenRef.current || myRenderPass !== renderPassRef.current) return;
          await new TextLayer({ textContentSource: textContent, container: textLayerDiv, viewport }).render();
        } catch {
          // Sin capa de texto en esta página (p.ej. render cancelado a
          // medias) — el PDF se sigue viendo bien, solo no sería seleccionable.
        }
      }
    })();
  }, [numPages, renderVersion, zoomMode]);

  // Vuelve a renderizar (a la nueva escala) cuando cambia el ancho de la
  // columna — p.ej. al arrastrar el separador. Con "debounce" para no
  // relanzar el render en cada píxel del arrastre. Solo hace falta en modo
  // "ajustar al ancho": con zoom explícito, el tamaño de página no depende
  // del ancho de la columna.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || zoomMode !== "fit-width") return;
    let timer: number;
    // Red de seguridad además de `scrollbar-gutter: stable` (ver styles.css):
    // si por lo que sea el ancho reportado no ha cambiado de verdad, no
    // relanza el render — evita cualquier bucle residual de
    // ResizeObserver↔scroll en navegadores sin soporte de scrollbar-gutter.
    let lastWidth = container.clientWidth;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const width = container.clientWidth;
        if (Math.abs(width - lastWidth) < 1) return;
        lastWidth = width;
        setRenderVersion((v) => v + 1);
      }, 250);
    });
    observer.observe(container);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [zoomMode]);

  function handleScroll() {
    const container = containerRef.current;
    if (!container || rebuildingRef.current) return;
    const threshold = container.scrollTop + 10;
    let page = 1;
    for (let i = 0; i < pageElsRef.current.length; i++) {
      const el = pageElsRef.current[i];
      if (el && el.offsetTop <= threshold) page = i + 1;
    }
    setCurrentPage(page);

    const pageEl = pageElsRef.current[page - 1];
    if (pageEl && onViewChangeRef.current) {
      const frac = Math.min(1, Math.max(0, (container.scrollTop - pageEl.offsetTop) / Math.max(1, pageEl.offsetHeight)));
      onViewChangeRef.current({ pdfPage: page, pdfPageFrac: frac });
    }
    if (pageEl && onScrollPositionRef.current) {
      const scale = scaleRef.current;
      const y = Math.max(0, (container.scrollTop - pageEl.offsetTop) / scale);
      onScrollPositionRef.current(page, pageEl.offsetWidth / scale / 2, y);
    }
  }

  function goToPage(n: number) {
    const clamped = Math.min(Math.max(1, n), numPages);
    const container = containerRef.current;
    const pageEl = pageElsRef.current[clamped - 1];
    if (!container || !pageEl) return;
    container.scrollTo({ top: pageEl.offsetTop - 8, behavior: "smooth" });
  }

  function commitPageDraft() {
    const n = Math.round(Number(pageDraft));
    setPageDraft(null);
    if (pageDraft?.trim() && Number.isFinite(n)) goToPage(n);
  }

  function zoomBy(direction: 1 | -1) {
    setZoomMode(nextZoomStep(zoomMode === "fit-width" ? scaleRef.current : zoomMode, direction));
  }

  function handleDownload() {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadFileName || "documento.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const disabled = !blob || !!loadError;

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <div className="pdf-toolbar-group">
          <button className="pdf-toolbar-button" onClick={() => zoomBy(-1)} disabled={disabled} title="Alejar" aria-label="Alejar">
            <MinusIcon width={14} height={14} />
          </button>
          <select
            className="pdf-zoom-select"
            value={zoomMode === "fit-width" ? "fit-width" : String(zoomMode)}
            onChange={(e) => setZoomMode(e.target.value === "fit-width" ? "fit-width" : Number(e.target.value))}
            disabled={disabled}
            title="Nivel de zoom"
          >
            <option value="fit-width">Al ancho</option>
            {ZOOM_STEPS.map((s) => (
              <option key={s} value={s}>
                {Math.round(s * 100)}%
              </option>
            ))}
          </select>
          <button className="pdf-toolbar-button" onClick={() => zoomBy(1)} disabled={disabled} title="Acercar" aria-label="Acercar">
            <AddIcon width={14} height={14} />
          </button>

        </div>

        <div className="pdf-toolbar-group">

          <button className="pdf-toolbar-button" onClick={() => goToPage(currentPage - 1)} disabled={disabled || currentPage <= 1} title="Página anterior" aria-label="Página anterior">
            ‹
          </button>
          <input
            className="pdf-page-input"
            type="text"
            inputMode="numeric"
            aria-label="Ir a la página"
            title="Ir a la página"
            value={pageDraft ?? (numPages > 0 ? String(currentPage) : "")}
            disabled={disabled || numPages === 0}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setPageDraft(e.target.value.replace(/\D/g, ""))}
            onBlur={commitPageDraft}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              else if (e.key === "Escape") {
                setPageDraft(null);
                e.currentTarget.blur();
              }
            }}
          />
          <span className="pdf-page-indicator">/ {numPages > 0 ? numPages : "–"}</span>
          <button
            className="pdf-toolbar-button"
            onClick={() => goToPage(currentPage + 1)}
            disabled={disabled || currentPage >= numPages}
            title="Página siguiente" aria-label="Página siguiente"
          >
            ›
          </button>
        </div>

        <button className="pdf-download-button" onClick={handleDownload} disabled={disabled} title="Descargar PDF" aria-label="Descargar PDF">
          <DownloadIcon width={15} height={15} />
          PDF
        </button>
      </div>

      <div className="pdf-viewer-body">
        {compiling && <div className="compile-progress" aria-hidden="true" />}
        <div ref={containerRef} className="pdf-pages" onScroll={handleScroll} style={{ display: disabled ? "none" : "flex" }} />
        {!blob && (
          <div className="pdf-placeholder">
            <p>{compiling ? "Compilando el proyecto…" : "Compila el proyecto para ver el PDF aquí."}</p>
          </div>
        )}
        {blob && loadError && (
          <div className="pdf-placeholder">
            <p>No se pudo mostrar el PDF: {loadError}</p>
          </div>
        )}
      </div>
    </div>
  );
});
