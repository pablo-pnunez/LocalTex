import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon } from "./icons.js";

interface CompileMenuProps {
  /** Estilo del botón al que va pegado ("primary-button" o "danger-button"). */
  className: string;
  disabled: boolean;
  onCompileFromScratch: () => void;
}

/** Flecha del botón «Recompilar», con las demás formas de compilar. */
export function CompileMenu({ className, disabled, onCompileFromScratch }: CompileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Una compilación lanzada con el menú abierto (Ctrl+S) lo cierra.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  // Se cierra al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!open) return;
    function onMouseDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="compile-menu" ref={containerRef}>
      <button
        type="button"
        className={`${className} compile-menu-toggle`}
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        title="Opciones de compilación"
        aria-label="Opciones de compilación"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <ChevronDownIcon width={14} height={14} />
      </button>
      {open && !disabled && (
        <div className="compile-menu-dropdown" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onCompileFromScratch();
            }}
          >
            Compilar desde cero
            <small>Descarta lo guardado de compilaciones anteriores</small>
          </button>
        </div>
      )}
    </div>
  );
}
