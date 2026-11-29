import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { versionsApi } from "@localtex/api-client";
import type { VersionDiff } from "@localtex/shared-types";

interface VersionDiffViewProps {
  fromVersionId: string;
  toVersionId: string;
  fromLabel: string;
  toLabel: string;
}

/** Reconstruye un lado de la comparación a partir de los mismos ops de diff-match-patch: el lado "anterior" se queda con las operaciones -1/0 (resaltando lo borrado), el lado "nuevo" con las 0/1 (resaltando lo añadido). */
function renderSide(diff: VersionDiff, side: "from" | "to") {
  const skip = side === "from" ? 1 : -1;
  const highlightClass = side === "from" ? "diff-removed" : "diff-added";
  return diff.ops
    .filter(([op]) => op !== skip)
    .map(([op, text], i) => (
      <span key={i} className={op !== 0 ? highlightClass : undefined}>
        {text}
      </span>
    ));
}

interface Marker {
  top: number; // fracción 0..1 del contenido total
  height: number;
}

/** Un lado de la comparación con su "regla" de cambios superpuesta al scrollbar. */
function DiffPane({
  label,
  diff,
  side,
  registerScroller
}: {
  label: string;
  diff: VersionDiff;
  side: "from" | "to";
  registerScroller: (side: "from" | "to", el: HTMLPreElement | null) => void;
}) {
  const preRef = useRef<HTMLPreElement | null>(null);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const kind = side === "from" ? "removed" : "added";

  // Mide dónde caen los tramos cambiados respecto a la altura total del
  // contenido (que varía con el ajuste de línea, por eso se recalcula al
  // redimensionar).
  const measure = useCallback(() => {
    const pre = preRef.current;
    if (!pre || pre.scrollHeight === 0) return;
    const preTop = pre.getBoundingClientRect().top - pre.scrollTop;
    const raw = Array.from(pre.querySelectorAll<HTMLElement>(".diff-removed, .diff-added")).map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top - preTop, bottom: r.bottom - preTop };
    });
    const merged: { top: number; bottom: number }[] = [];
    const gap = 6; // px: cambios casi contiguos forman una sola marca
    for (const r of raw) {
      const last = merged[merged.length - 1];
      if (last && r.top - last.bottom < gap) last.bottom = Math.max(last.bottom, r.bottom);
      else merged.push({ ...r });
    }
    setMarkers(merged.map((m) => ({ top: m.top / pre.scrollHeight, height: (m.bottom - m.top) / pre.scrollHeight })));
  }, []);

  useEffect(() => {
    const pre = preRef.current;
    if (!pre) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pre);
    return () => observer.disconnect();
  }, [measure, diff]);

  function jumpTo(fraction: number) {
    const pre = preRef.current;
    if (!pre) return;
    // Deja la zona cambiada algo por debajo del borde superior; el scroll
    // sincronizado arrastra el otro lado.
    pre.scrollTo({ top: fraction * pre.scrollHeight - pre.clientHeight * 0.25, behavior: "smooth" });
  }

  return (
    <div className="diff-split-pane">
      <div className="diff-split-pane-header">{label}</div>
      <div className="diff-split-body">
        <pre
          className="diff-split-content"
          ref={(el) => {
            preRef.current = el;
            registerScroller(side, el);
          }}
        >
          {renderSide(diff, side)}
        </pre>
        <div className="diff-ruler" aria-hidden="true">
          {markers.map((m, i) => (
            <button
              key={i}
              tabIndex={-1}
              className={`diff-ruler-mark diff-ruler-${kind}`}
              style={{ top: `${m.top * 100}%`, height: `max(3px, ${m.height * 100}%)` }}
              onClick={() => jumpTo(m.top)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function VersionDiffView({ fromVersionId, toVersionId, fromLabel, toLabel }: VersionDiffViewProps) {
  const { data: diff, isLoading, isError } = useQuery({
    queryKey: ["version-diff", fromVersionId, toVersionId],
    queryFn: () => versionsApi.diff(fromVersionId, toVersionId)
  });

  // Scroll sincronizado: proporcional (los dos lados no tienen la misma altura
  // porque el texto borrado solo está a la izquierda y el añadido a la
  // derecha), así ambos llegan a la vez al principio y al final. `syncing`
  // evita el rebote: mover un lado por código dispara su propio evento scroll.
  const scrollers = useRef<{ from: HTMLPreElement | null; to: HTMLPreElement | null }>({ from: null, to: null });
  const cleanups = useRef<{ from?: () => void; to?: () => void }>({});
  const syncing = useRef<"from" | "to" | null>(null);

  const registerScroller = useCallback((side: "from" | "to", el: HTMLPreElement | null) => {
    if (scrollers.current[side] === el) return;
    cleanups.current[side]?.();
    scrollers.current[side] = el;
    if (!el) return;
    const other = side === "from" ? "to" : "from";
    const onScroll = () => {
      if (syncing.current === side) {
        syncing.current = null;
        return;
      }
      const target = scrollers.current[other];
      if (!target) return;
      const range = el.scrollHeight - el.clientHeight;
      const targetRange = target.scrollHeight - target.clientHeight;
      const next = range > 0 ? (el.scrollTop / range) * targetRange : 0;
      if (Math.abs(target.scrollTop - next) < 1) return;
      const before = target.scrollTop;
      syncing.current = other;
      target.scrollTop = next;
      // Si el navegador lo dejó donde estaba no habrá evento que consuma la marca.
      if (target.scrollTop === before) syncing.current = null;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    cleanups.current[side] = () => el.removeEventListener("scroll", onScroll);
  }, []);

  if (isLoading) {
    return (
      <div className="diff-split-message">
        <p>Calculando diferencias...</p>
      </div>
    );
  }

  if (isError || !diff) {
    return (
      <div className="diff-split-message">
        <p>No se pudieron calcular las diferencias.</p>
      </div>
    );
  }

  return (
    <div className="diff-split">
      <DiffPane label={fromLabel} diff={diff} side="from" registerScroller={registerScroller} />
      <DiffPane label={toLabel} diff={diff} side="to" registerScroller={registerScroller} />
    </div>
  );
}
