import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { projectsApi } from "@localtex/api-client";
import { COMPILE_ENGINES, type CompileEngine, type ProjectRole } from "@localtex/shared-types";
import { Modal } from "./Modal.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { copyText } from "../lib/clipboard.js";

const ENGINE_LABELS: Record<CompileEngine, string> = {
  pdflatex: "pdfLaTeX (por defecto)",
  xelatex: "XeLaTeX (fontspec, fuentes del sistema, unicode)",
  lualatex: "LuaLaTeX (fontspec, luacode, documentos grandes)"
};

interface ProjectSettingsModalProps {
  projectId: string;
  projectName: string;
  compileEngine: CompileEngine;
  myRole: ProjectRole;
  onClose: () => void;
}

export function ProjectSettingsModal({ projectId, projectName, compileEngine, myRole, onClose }: ProjectSettingsModalProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isOwner = myRole === "owner";

  const [name, setName] = useState(projectName);
  const [engine, setEngine] = useState<CompileEngine>(compileEngine);
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimer = useRef<number | undefined>(undefined);

  const { data: members } = useQuery({ queryKey: ["members", projectId], queryFn: () => projectsApi.members(projectId) });

  const invalidateMembers = () => queryClient.invalidateQueries({ queryKey: ["members", projectId] });

  const rename = useMutation({
    mutationFn: () => projectsApi.update(projectId, { name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    }
  });

  const changeEngine = useMutation({
    mutationFn: (nextEngine: CompileEngine) => projectsApi.update(projectId, { compileEngine: nextEngine }),
    onSuccess: (project) => {
      setEngine(project.compileEngine);
      void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
    }
  });

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: "editor" | "viewer" }) =>
      projectsApi.updateMemberRole(projectId, userId, role),
    onSuccess: invalidateMembers
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) => projectsApi.removeMember(projectId, userId),
    onSuccess: invalidateMembers
  });

  const invite = useMutation({
    mutationFn: () => projectsApi.invite(projectId, { role: inviteRole }),
    onSuccess: (invitation) => {
      setInviteLink(`${window.location.origin}/join/${invitation.token}`);
      setCopyStatus("idle");
    }
  });

  const deleteProject = useMutation({
    mutationFn: () => projectsApi.remove(projectId),
    onSuccess: () => navigate("/")
  });

  async function copyInviteLink() {
    if (!inviteLink) return;
    const ok = await copyText(inviteLink);
    setCopyStatus(ok ? "copied" : "failed");
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyStatus("idle"), 2000);
  }

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  return (
    <Modal title="Ajustes del proyecto" subtitle={projectName} size="md" onClose={onClose}>
      <section className="settings-section">
        <h4>General</h4>
        <label className="field-label" htmlFor="project-name">
          Nombre del proyecto
        </label>
        <div className="inline-form">
          <input id="project-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} />
          {isOwner && (
            <button
              className="primary-button"
              onClick={() => rename.mutate()}
              disabled={rename.isPending || !name.trim() || name === projectName}
            >
              Guardar
            </button>
          )}
        </div>
      </section>

      <section className="settings-section">
        <h4>Compilación</h4>
        <label className="field-label" htmlFor="project-engine">
          Motor de LaTeX
        </label>
        <select
          id="project-engine"
          className="full-width"
          value={engine}
          disabled={!isOwner || changeEngine.isPending}
          onChange={(e) => changeEngine.mutate(e.target.value as CompileEngine)}
        >
          {COMPILE_ENGINES.map((e) => (
            <option key={e} value={e}>
              {ENGINE_LABELS[e]}
            </option>
          ))}
        </select>
        <p className="field-hint">Elige XeLaTeX o LuaLaTeX si tu plantilla usa fontspec, fuentes del sistema o unicode.</p>
      </section>

      <section className="settings-section">
        <h4>
          Miembros <span className="count-pill">{members?.length ?? 0}</span>
        </h4>
        <ul className="member-list">
          {members?.map((m) => (
            <li key={m.userId} className="member-row">
              <span className="avatar" aria-hidden="true">
                {(m.name || m.email).trim().charAt(0).toUpperCase()}
              </span>
              <div className="member-info">
                <strong>{m.name}</strong>
                <span className="member-email">{m.email}</span>
              </div>
              {isOwner && m.role !== "owner" ? (
                <div className="member-actions">
                  <select
                    value={m.role}
                    onChange={(e) => changeRole.mutate({ userId: m.userId, role: e.target.value as "editor" | "viewer" })}
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button className="ghost-danger" onClick={() => removeMember.mutate(m.userId)}>
                    Quitar
                  </button>
                </div>
              ) : (
                <span className={`role-badge role-badge-${m.role}`}>{m.role}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {isOwner && (
        <section className="settings-section">
          <h4>Invitar colaboradores</h4>
          <div className="inline-form">
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button onClick={() => invite.mutate()} disabled={invite.isPending}>
              Generar enlace
            </button>
          </div>
          {inviteLink && (
            <div className="invite-link-box">
              <input readOnly value={inviteLink} onFocus={(e) => e.target.select()} />
              <button className="primary-button" onClick={copyInviteLink}>
                {copyStatus === "copied" ? "¡Copiado!" : "Copiar"}
              </button>
            </div>
          )}
          {inviteLink && copyStatus === "failed" && (
            <p className="field-hint" role="status">
              No se pudo copiar automáticamente. Selecciona el enlace y cópialo con Ctrl+C.
            </p>
          )}
        </section>
      )}

      {isOwner && (
        <section className="settings-section">
          <h4>Zona de peligro</h4>
          <div className="danger-zone">
            <div>
              <strong>Eliminar proyecto</strong>
              <p className="field-hint">Borra el proyecto y todos sus ficheros, versiones y comentarios.</p>
            </div>
            <button className="danger-button" onClick={() => setConfirmingDelete(true)}>
              Eliminar
            </button>
          </div>
        </section>
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title="Eliminar proyecto"
          message={`Esto borrará "${projectName}" y todos sus ficheros, versiones y comentarios de forma permanente. No se puede deshacer.`}
          confirmLabel="Eliminar definitivamente"
          danger
          onConfirm={() => deleteProject.mutate()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </Modal>
  );
}
