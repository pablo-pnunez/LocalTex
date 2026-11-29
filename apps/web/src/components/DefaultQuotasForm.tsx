import { useState, type FormEvent } from "react";
import { MAX_COMPILE_SECONDS, type InstanceSettings, type UpdateInstanceSettingsRequest } from "@localtex/shared-types";

const FIELDS = [
  { key: "defaultMaxProjects", label: "Proyectos por usuario", placeholder: "Sin límite", min: 0, max: 2147483647 },
  { key: "defaultMaxStorageMb", label: "Almacenamiento por usuario (MB)", placeholder: "Sin límite", min: 0, max: 2147483647 },
  { key: "defaultMaxConcurrentCompiles", label: "Compilaciones simultáneas", placeholder: "Sin límite", min: 0, max: 2147483647 },
  { key: "defaultMaxCompileSeconds", label: "Segundos por compilación", placeholder: "El del servidor", min: 1, max: MAX_COMPILE_SECONDS }
] as const;

type Key = (typeof FIELDS)[number]["key"];

const toInput = (value: number | null) => (value === null ? "" : String(value));
const fromInput = (value: string) => (value === "" ? null : Number(value));

interface DefaultQuotasFormProps {
  settings: InstanceSettings;
  saving: boolean;
  onSave: (changes: UpdateInstanceSettingsRequest) => void;
}

export function DefaultQuotasForm({ settings, saving, onSave }: DefaultQuotasFormProps) {
  const [values, setValues] = useState(
    () => Object.fromEntries(FIELDS.map((f) => [f.key, toInput(settings[f.key])])) as Record<Key, string>
  );
  const changed = FIELDS.some((f) => fromInput(values[f.key]) !== settings[f.key]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    onSave(Object.fromEntries(FIELDS.map((f) => [f.key, fromInput(values[f.key])])));
  }

  return (
    <form onSubmit={onSubmit} className="admin-quota-form">
      {FIELDS.map(({ key, label, placeholder, min, max }) => (
        <label key={key}>
          {label}
          <input
            type="number"
            step={1}
            min={min}
            max={max}
            placeholder={placeholder}
            value={values[key]}
            onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
          />
        </label>
      ))}
      <button type="submit" className="primary-button" disabled={saving || !changed}>
        Guardar
      </button>
    </form>
  );
}
