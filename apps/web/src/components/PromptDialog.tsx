import { useState, type FormEvent } from "react";
import { Modal } from "./Modal.js";

interface PromptDialogProps {
  title: string;
  label: string;
  placeholder?: string;
  confirmLabel?: string;
  initialValue?: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

/** Reemplazo de window.prompt() con estilo propio (window.prompt no es fiable entre navegadores/dispositivos y no se puede probar de forma automatizada). */
export function PromptDialog({
  title,
  label,
  placeholder,
  confirmLabel = "Aceptar",
  initialValue = "",
  onSubmit,
  onCancel
}: PromptDialogProps) {
  const [value, setValue] = useState(initialValue);

  function onFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (value.trim()) onSubmit(value.trim());
  }

  return (
    <Modal title={title} onClose={onCancel}>
      <form onSubmit={onFormSubmit} className="modal-form">
        <label>
          {label}
          <input autoFocus placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary-button" disabled={!value.trim()}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
