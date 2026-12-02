import type { AdminUser } from "@localtex/shared-types";
import { Modal } from "./Modal.js";

interface DeleteUserDialogProps {
  user: AdminUser;
  exporting: boolean;
  onExport: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmación del borrado definitivo de una cuenta, con la opción de exportar antes sus proyectos. */
export function DeleteUserDialog({ user, exporting, onExport, onConfirm, onCancel }: DeleteUserDialogProps) {
  return (
    <Modal title="Eliminar cuenta" onClose={onCancel}>
      <p className="modal-message">
        Esto borrará la cuenta de {user.name} ({user.email}) de forma permanente, junto con sus{" "}
        {user.projectCount} proyecto{user.projectCount === 1 ? "" : "s"} (también los compartidos con otros usuarios),
        con sus ficheros, versiones y comentarios. No se puede deshacer.
      </p>
      <div className="modal-actions">
        <button onClick={onExport} disabled={exporting}>
          {exporting ? "Exportando..." : "Exportar proyectos (.zip)"}
        </button>
        <button onClick={onCancel}>Cancelar</button>
        <button onClick={onConfirm} className="danger-button">
          Eliminar definitivamente
        </button>
      </div>
    </Modal>
  );
}
