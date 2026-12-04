import { useEffect, useRef, useState } from "react";

export interface TabDescriptor {
  id: string;
  label: string;
  title?: string;
}

interface EditorTabsProps {
  tabs: TabDescriptor[];
  activeTabId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseToRight: (id: string) => void;
  onCloseAll: () => void;
}

export function EditorTabs({ tabs, activeTabId, onSelect, onClose, onCloseOthers, onCloseToRight, onCloseAll }: EditorTabsProps) {
  const [menuTabId, setMenuTabId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ startX: 0, startScroll: 0, active: false, moved: false });
  const [dragging, setDragging] = useState(false);

  // La barra de scroll nativa se oculta (cortaba las pestañas): la pestaña
  // activa se centra en la barra, la rueda desplaza en horizontal y también
  // se puede arrastrar con el ratón (ver más abajo).
  useEffect(() => {
    const bar = barRef.current;
    const active = bar?.querySelector<HTMLElement>(".editor-tab-active");
    if (!bar || !active) return;
    const barRect = bar.getBoundingClientRect();
    const tabRect = active.getBoundingClientRect();
    const target = bar.scrollLeft + (tabRect.left - barRect.left) - (barRect.width - tabRect.width) / 2;
    bar.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }, [activeTabId, tabs.length]);

  function onWheel(e: React.WheelEvent<HTMLDivElement>) {
    const bar = barRef.current;
    if (!bar || e.deltaX !== 0 || bar.scrollWidth <= bar.clientWidth) return;
    bar.scrollLeft += e.deltaY;
  }

  // Arrastrar para desplazar (para quien no tiene rueda horizontal). En táctil
  // el navegador ya desplaza solo. Hasta superar un umbral cuenta como clic.
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || e.button !== 0 || !barRef.current) return;
    drag.current = { startX: e.clientX, startScroll: barRef.current.scrollLeft, active: true, moved: false };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const bar = barRef.current;
    if (!d.active || !bar) return;
    const dx = e.clientX - d.startX;
    if (!d.moved) {
      if (Math.abs(dx) < 5) return;
      d.moved = true;
      bar.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    bar.scrollLeft = d.startScroll - dx;
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current.active) return;
    drag.current.active = false;
    if (drag.current.moved) {
      barRef.current?.releasePointerCapture(e.pointerId);
      setDragging(false);
    }
  }

  // Un arrastre no debe seleccionar ni cerrar la pestaña sobre la que acaba.
  function onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
    if (drag.current.moved) {
      e.stopPropagation();
      drag.current.moved = false;
    }
  }

  // Cierra el menú contextual "⋮" de una pestaña al hacer clic fuera.
  useEffect(() => {
    if (!menuTabId) return;
    function onDocClick() {
      setMenuTabId(null);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuTabId]);

  if (tabs.length === 0) return <div className="editor-tabs editor-tabs-empty" />;

  return (
    <div
      className={dragging ? "editor-tabs editor-tabs-dragging" : "editor-tabs"}
      ref={barRef}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClickCapture={onClickCapture}
    >
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          className={tab.id === activeTabId ? "editor-tab editor-tab-active" : "editor-tab"}
          title={tab.title ?? tab.label}
          onClick={() => onSelect(tab.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenuTabId(tab.id);
          }}
        >
          <span className="editor-tab-name">{tab.label}</span>
          <button
            className="editor-tab-close"
            aria-label={`Cerrar ${tab.label}`}
            onClick={(e) => {
              e.stopPropagation();
              onClose(tab.id);
            }}
          >
            ×
          </button>

          {menuTabId === tab.id && (
            <div className="editor-tab-menu" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => {
                  onClose(tab.id);
                  setMenuTabId(null);
                }}
              >
                Cerrar
              </button>
              <button
                onClick={() => {
                  onCloseOthers(tab.id);
                  setMenuTabId(null);
                }}
                disabled={tabs.length <= 1}
              >
                Cerrar las demás
              </button>
              <button
                onClick={() => {
                  onCloseToRight(tab.id);
                  setMenuTabId(null);
                }}
                disabled={index === tabs.length - 1}
              >
                Cerrar las de la derecha
              </button>
              <button
                onClick={() => {
                  onCloseAll();
                  setMenuTabId(null);
                }}
              >
                Cerrar todas
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
