import { Modal } from "./Modal.js";

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Reemplazo de window.confirm() con estilo propio, coherente con PromptDialog. */
export function ConfirmDialog({ title, message, confirmLabel = "Confirmar", danger, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="modal-message">{message}</p>
      <div className="modal-actions">
        <button onClick={onCancel}>Cancelar</button>
        <button onClick={onConfirm} className={danger ? "danger-button" : "primary-button"}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
