import { useState, type FormEvent } from "react";
import type { CreateUserRequest } from "@localtex/shared-types";
import { useAuthConfig } from "../lib/use-auth-config.js";
import { Modal } from "./Modal.js";

interface CreateUserDialogProps {
  saving: boolean;
  error: string | null;
  onSubmit: (input: CreateUserRequest) => void;
  onCancel: () => void;
}

export function CreateUserDialog({ saving, error, onSubmit, onCancel }: CreateUserDialogProps) {
  const config = useAuthConfig();
  const oidcEnabled = config?.oidcEnabled ?? false;
  const passwordLoginEnabled = config?.passwordLoginEnabled ?? true;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function onFormSubmit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ name, email, password: passwordLoginEnabled ? password || undefined : undefined });
  }

  return (
    <Modal title="Crear usuario" onClose={onCancel}>
      <form onSubmit={onFormSubmit} className="modal-form">
        <label>
          Nombre
          <input autoFocus required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {passwordLoginEnabled ? (
          <label>
            {oidcEnabled ? "Contraseña (vacía: solo podrá entrar por Keycloak)" : "Contraseña (mín. 8 caracteres)"}
            <input
              type="password"
              autoComplete="new-password"
              required={!oidcEnabled}
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        ) : (
          <p className="form-hint">Esta persona entrará por Keycloak con este mismo email.</p>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? "Creando..." : "Crear"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
