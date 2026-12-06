import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { copyText } from "../lib/clipboard.js";

export interface TabDescriptor {
  id: string;
  label: string;
  title?: string;
  /** Ruta del fichero, si la pestaña es de un fichero — habilita "Copiar ruta" en el menú. */
  path?: string;
}

interface EditorTabsProps {
  tabs: TabDescriptor[];
  activeTabId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseToRight: (id: string) => void;
  onCloseToLeft: (id: string) => void;
  onCloseAll: () => void;
}

export function EditorTabs({ tabs, activeTabId, onSelect, onClose, onCloseOthers, onCloseToRight, onCloseToLeft, onCloseAll }: EditorTabsProps) {
  const [menu, setMenu] = useState<{ tabId: string; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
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

  // El menú contextual se cierra al hacer clic fuera, con Escape, al
  // desplazar o redimensionar, o al perder el foco la ventana.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    function onMouseDown(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) close();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  // Mantiene el menú dentro de la ventana (si el clic fue cerca del borde).
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - height - 4))}px`;
  }, [menu]);

  if (tabs.length === 0) return <div className="editor-tabs editor-tabs-empty" />;

  const menuIndex = menu ? tabs.findIndex((t) => t.id === menu.tabId) : -1;
  const menuTab = menuIndex >= 0 ? tabs[menuIndex]! : null;

  function run(action: () => void) {
    action();
    setMenu(null);
  }

  return (
    <>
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
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={tab.id === activeTabId ? "editor-tab editor-tab-active" : "editor-tab"}
            title={tab.title ?? tab.label}
            onClick={() => onSelect(tab.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ tabId: tab.id, x: e.clientX, y: e.clientY });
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
          </div>
        ))}
      </div>

      {menu && menuTab &&
        createPortal(
          <div
            ref={menuRef}
            className="editor-tab-menu"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button role="menuitem" onClick={() => run(() => onClose(menuTab.id))}>
              Cerrar
            </button>
            <button role="menuitem" onClick={() => run(() => onCloseOthers(menuTab.id))} disabled={tabs.length <= 1}>
              Cerrar las demás
            </button>
            <button role="menuitem" onClick={() => run(() => onCloseToLeft(menuTab.id))} disabled={menuIndex === 0}>
              Cerrar las de la izquierda
            </button>
            <button
              role="menuitem"
              onClick={() => run(() => onCloseToRight(menuTab.id))}
              disabled={menuIndex === tabs.length - 1}
            >
              Cerrar las de la derecha
            </button>
            <button role="menuitem" onClick={() => run(onCloseAll)}>
              Cerrar todas
            </button>
            {menuTab.path && (
              <>
                <div className="editor-tab-menu-separator" role="separator" />
                <button role="menuitem" onClick={() => run(() => void copyText(menuTab.path!))}>
                  Copiar ruta
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
