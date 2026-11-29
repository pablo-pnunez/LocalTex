import { useState, type FormEvent } from "react";
import { MAX_COMPILE_SECONDS, UNLIMITED, type AdminUser, type UpdateAdminUserRequest } from "@localtex/shared-types";
import { Modal } from "./Modal.js";

type Mode = "default" | "unlimited" | "custom";

function useQuotaField(initial: number | null) {
  const [mode, setMode] = useState<Mode>(initial === null ? "default" : initial === UNLIMITED ? "unlimited" : "custom");
  const [amount, setAmount] = useState(initial !== null && initial !== UNLIMITED ? String(initial) : "");
  const value = mode === "default" ? null : mode === "unlimited" ? UNLIMITED : Number(amount);
  return { mode, setMode, amount, setAmount, value };
}

interface QuotaFieldProps {
  label: string;
  field: ReturnType<typeof useQuotaField>;
  /** false en las cuotas que siempre tienen un límite (tiempo de compilación). */
  allowUnlimited?: boolean;
  min?: number;
  max?: number;
}

function QuotaField({ label, field, allowUnlimited = true, min = 0, max = 2147483647 }: QuotaFieldProps) {
  return (
    <>
      <label>
        {label}
        <select value={field.mode} onChange={(e) => field.setMode(e.target.value as Mode)}>
          <option value="default">Por defecto</option>
          {allowUnlimited && <option value="unlimited">Sin límite</option>}
          <option value="custom">Personalizado</option>
        </select>
      </label>
      {field.mode === "custom" && (
        <input
          type="number"
          min={min}
          max={max}
          step={1}
          required
          aria-label={`${label}: valor`}
          value={field.amount}
          onChange={(e) => field.setAmount(e.target.value)}
        />
      )}
    </>
  );
}

interface QuotaDialogProps {
  user: AdminUser;
  onSubmit: (changes: UpdateAdminUserRequest) => void;
  onCancel: () => void;
}

export function QuotaDialog({ user, onSubmit, onCancel }: QuotaDialogProps) {
  const projects = useQuotaField(user.maxProjects);
  const storage = useQuotaField(user.maxStorageMb);
  const concurrent = useQuotaField(user.maxConcurrentCompiles);
  const seconds = useQuotaField(user.maxCompileSeconds);

  function onFormSubmit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      maxProjects: projects.value,
      maxStorageMb: storage.value,
      maxConcurrentCompiles: concurrent.value,
      maxCompileSeconds: seconds.value
    });
  }

  return (
    <Modal title="Cuotas" subtitle={`${user.name} (${user.email})`} onClose={onCancel}>
      <form onSubmit={onFormSubmit} className="modal-form">
        <QuotaField label="Número de proyectos" field={projects} />
        <QuotaField label="Almacenamiento (MB)" field={storage} />
        <QuotaField label="Compilaciones simultáneas" field={concurrent} />
        <QuotaField
          label="Segundos por compilación"
          field={seconds}
          allowUnlimited={false}
          min={1}
          max={MAX_COMPILE_SECONDS}
        />
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary-button">
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}
