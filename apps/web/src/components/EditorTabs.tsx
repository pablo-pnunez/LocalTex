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

  // La barra de scroll nativa se oculta (cortaba las pestañas); a cambio, la
  // pestaña activa se mantiene visible y la rueda del ratón desplaza en horizontal.
  useEffect(() => {
    const active = barRef.current?.querySelector<HTMLElement>(".editor-tab-active");
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTabId, tabs.length]);

  function onWheel(e: React.WheelEvent<HTMLDivElement>) {
    const bar = barRef.current;
    if (!bar || e.deltaX !== 0 || bar.scrollWidth <= bar.clientWidth) return;
    bar.scrollLeft += e.deltaY;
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
    <div className="editor-tabs" ref={barRef} onWheel={onWheel}>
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
