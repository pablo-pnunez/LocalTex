import { useState, type FormEvent } from "react";
import { MAX_COMPILE_SECONDS, type InstanceSettings, type UpdateInstanceSettingsRequest } from "@localtex/shared-types";

const MAX_INT = 2147483647;

type Key = keyof InstanceSettings;

interface FieldDef {
  key: Key;
  label: string;
  description: string;
  unit: string;
  offLabel: string;
  min: number;
  max: number;
}

const GROUPS: { title: string; fields: FieldDef[] }[] = [
  {
    title: "Proyectos y almacenamiento",
    fields: [
      {
        key: "defaultMaxProjects",
        label: "Proyectos por usuario",
        description: "Número máximo de proyectos que puede tener cada usuario como propietario.",
        unit: "proyectos",
        offLabel: "Sin límite",
        min: 0,
        max: MAX_INT
      },
      {
        key: "defaultMaxStorageMb",
        label: "Almacenamiento por usuario",
        description: "Espacio máximo que pueden ocupar los ficheros actuales de sus proyectos.",
        unit: "MB",
        offLabel: "Sin límite",
        min: 0,
        max: MAX_INT
      }
    ]
  },
  {
    title: "Compilación",
    fields: [
      {
        key: "defaultMaxConcurrentCompiles",
        label: "Compilaciones simultáneas",
        description: "Cuántas compilaciones puede ejecutar a la vez un mismo usuario.",
        unit: "a la vez",
        offLabel: "Sin límite",
        min: 0,
        max: MAX_INT
      },
      {
        key: "defaultMaxCompileSeconds",
        label: "Tiempo por compilación",
        description: "Segundos máximos antes de cancelar una compilación. Sin valor propio se usa el del servidor.",
        unit: "segundos",
        offLabel: "Del servidor",
        min: 1,
        max: MAX_COMPILE_SECONDS
      }
    ]
  }
];

const FIELDS: FieldDef[] = GROUPS.flatMap((g) => g.fields);
interface FieldState {
  limited: boolean;
  value: string;
}
type FormState = Record<Key, FieldState>;

const fromSettings = (settings: InstanceSettings): FormState =>
  Object.fromEntries(
    FIELDS.map((f) => [f.key, { limited: settings[f.key] !== null, value: settings[f.key] === null ? "" : String(settings[f.key]) }])
  ) as FormState;

/** El valor que se enviaría para un campo, o `undefined` si el número escrito no es válido. */
function toValue(field: FieldDef, state: FieldState): number | null | undefined {
  if (!state.limited) return null;
  const n = Number(state.value);
  if (state.value === "" || !Number.isInteger(n) || n < field.min || n > field.max) return undefined;
  return n;
}

interface DefaultQuotasFormProps {
  settings: InstanceSettings;
  saving: boolean;
  onSave: (changes: UpdateInstanceSettingsRequest) => void;
}

export function DefaultQuotasForm({ settings, saving, onSave }: DefaultQuotasFormProps) {
  const [values, setValues] = useState(() => fromSettings(settings));

  const parsed = FIELDS.map((f) => [f, toValue(f, values[f.key])] as const);
  const valid = parsed.every(([, v]) => v !== undefined);
  const changed = parsed.some(([f, v]) => v !== settings[f.key]) || !valid;

  const patch = (key: Key, change: Partial<FieldState>) =>
    setValues((prev) => ({ ...prev, [key]: { ...prev[key], ...change } }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid || !changed) return;
    onSave(Object.fromEntries(parsed.map(([f, v]) => [f.key, v])));
  }

  return (
    <form onSubmit={onSubmit} className="quota-form">
      <div className="quota-card">
        {GROUPS.map((group) => (
          <fieldset key={group.title} className="quota-group">
            <legend>{group.title}</legend>
            {group.fields.map((f) => {
              const state = values[f.key];
              const invalid = toValue(f, state) === undefined;
              return (
                <div key={f.key} className="quota-row">
                  <div className="quota-info">
                    <label htmlFor={f.key}>{f.label}</label>
                    <p>{f.description}</p>
                  </div>
                  <div className="quota-controls">
                    <div className="quota-segmented" role="group" aria-label={`${f.label}: modo`}>
                      <button type="button" aria-pressed={state.limited} onClick={() => patch(f.key, { limited: true })}>
                        Limitar
                      </button>
                      <button type="button" aria-pressed={!state.limited} onClick={() => patch(f.key, { limited: false })}>
                        {f.offLabel}
                      </button>
                    </div>
                    <div className={invalid ? "quota-input invalid" : "quota-input"} data-disabled={!state.limited}>
                      <input
                        id={f.key}
                        type="number"
                        step={1}
                        min={f.min}
                        max={f.max}
                        placeholder="—"
                        disabled={!state.limited}
                        aria-invalid={invalid}
                        value={state.value}
                        onChange={(e) => patch(f.key, { value: e.target.value })}
                      />
                      <span>{f.unit}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </fieldset>
        ))}
        <p className="quota-note">
          El almacenamiento cuenta solo los ficheros actuales. La caché de compilación, el historial de versiones y los PDF se
          muestran aparte, como «fuera de cuota».
        </p>
      </div>

      <div className="quota-savebar">
        <span className={changed ? "quota-status dirty" : "quota-status"} role="status">
          {!valid ? "Revisa los valores marcados" : changed ? "Hay cambios sin guardar" : "Todos los cambios guardados"}
        </span>
        <div className="quota-actions">
          <button type="button" disabled={!changed || saving} onClick={() => setValues(fromSettings(settings))}>
            Descartar
          </button>
          <button type="submit" className="primary-button" disabled={saving || !changed || !valid}>
            Guardar cambios
          </button>
        </div>
      </div>
    </form>
  );
}
