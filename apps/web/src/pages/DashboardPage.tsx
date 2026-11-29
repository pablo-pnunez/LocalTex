import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { projectsApi, authApi, templatesApi, quotaApi, ApiError } from "@localtex/api-client";
import type { Project } from "@localtex/shared-types";
import { useAuthStore } from "../state/auth-store.js";
import { DashboardSidebar } from "../components/DashboardSidebar.js";
import { PromptDialog } from "../components/PromptDialog.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { PencilIcon, TrashIcon } from "../components/icons.js";
import { formatRelativeTime } from "../lib/relative-time.js";
import { formatLimit, formatMb, formatSeconds } from "../lib/format-quota.js";

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [newProjectName, setNewProjectName] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const { data: projects, isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: projectsApi.list
  });

  const { data: templates } = useQuery({
    queryKey: ["templates"],
    queryFn: templatesApi.list
  });

  const { data: quota } = useQuery({ queryKey: ["quota"], queryFn: quotaApi.getMine, staleTime: 0 });
  const hasLimits =
    quota &&
    [quota.projects.limit, quota.storage.limitBytes, quota.compile.maxConcurrent, quota.compile.maxSeconds].some(
      (limit) => limit !== null
    );

  const invalidateProjects = () => {
    void queryClient.invalidateQueries({ queryKey: ["quota"] });
    return queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const createProject = useMutation({
    mutationFn: () => projectsApi.create({ name: newProjectName, templateId: selectedTemplateId ?? undefined }),
    onSuccess: (project) => {
      setNewProjectName("");
      setSelectedTemplateId(null);
      void invalidateProjects();
      navigate(`/projects/${project.id}`);
    }
  });

  function onCreate(e: FormEvent) {
    e.preventDefault();
    if (newProjectName.trim()) createProject.mutate();
  }

  const importZip = useMutation({
    mutationFn: (zipFile: File) => projectsApi.createFromZip(newProjectName.trim() || zipFile.name.replace(/\.zip$/i, ""), zipFile),
    onSuccess: (project) => {
      setNewProjectName("");
      void invalidateProjects();
      navigate(`/projects/${project.id}`);
    },
    onError: (err) => setZipError(err instanceof ApiError ? err.message : "No se pudo importar el ZIP")
  });

  function onZipSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // permite volver a elegir el mismo fichero si hace falta reintentar
    if (!file) return;
    setZipError(null);
    importZip.mutate(file);
  }

  const renameProject = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => projectsApi.update(id, { name }),
    onSuccess: invalidateProjects
  });

  const deleteProject = useMutation({
    mutationFn: (id: string) => projectsApi.remove(id),
    onSuccess: invalidateProjects
  });

  async function onLogout() {
    await authApi.logout();
    setUser(null);
  }

  return (
    <div className="dashboard-shell">
      <DashboardSidebar userName={user?.name ?? ""} onLogout={onLogout} />

      <main className="dashboard-main">
        <section>
          <h2>Nuevo proyecto</h2>
          {hasLimits && (
            <p className="quota-summary">
              Proyectos propios: {quota.projects.used} ({formatLimit(quota.projects.limit, (n) => `máximo ${n}`)}) ·
              Almacenamiento: {formatMb(quota.storage.usedBytes)} (
              {formatLimit(quota.storage.limitBytes, (bytes) => `máximo ${formatMb(bytes)}`)}) · Compilación:{" "}
              {formatLimit(quota.compile.maxConcurrent, (n) => `${n} a la vez`)}, {formatSeconds(quota.compile.maxSeconds)}
            </p>
          )}

          <div className="template-gallery">
            <button
              type="button"
              className={selectedTemplateId === null ? "template-card selected" : "template-card"}
              onClick={() => setSelectedTemplateId(null)}
            >
              <strong>Proyecto en blanco</strong>
              <span>Empieza sin ningún fichero.</span>
            </button>
            {templates?.map((t) => (
              <button
                key={t.id}
                type="button"
                className={selectedTemplateId === t.id ? "template-card selected" : "template-card"}
                onClick={() => setSelectedTemplateId(t.id)}
              >
                <strong>{t.name}</strong>
                <span>{t.description}</span>
              </button>
            ))}
          </div>

          <form onSubmit={onCreate} className="inline-form">
            <input
              placeholder="Nombre del proyecto"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
            />
            <button type="submit" className="primary-button" disabled={createProject.isPending}>
              {createProject.isPending ? "Creando..." : "Crear"}
            </button>
          </form>

          <div className="zip-import-row">
            <span>o</span>
            <button type="button" onClick={() => zipInputRef.current?.click()} disabled={importZip.isPending}>
              {importZip.isPending ? "Importando..." : "Importar desde ZIP"}
            </button>
            <input ref={zipInputRef} type="file" accept=".zip,application/zip" hidden onChange={onZipSelected} />
            <span className="zip-import-hint">
              (usa el nombre escrito arriba, o el del propio fichero si lo dejas en blanco)
            </span>
          </div>
          {zipError && <p className="form-error">{zipError}</p>}
          {createProject.error && (
            <p className="form-error">
              {createProject.error instanceof ApiError ? createProject.error.message : "No se pudo crear el proyecto"}
            </p>
          )}
        </section>

        <section>
          <h2>Tus proyectos</h2>
          {isLoading && <p>Cargando...</p>}
          {projects?.length === 0 && <p>Todavía no tienes proyectos. Crea el primero arriba.</p>}
          {projects && projects.length > 0 && (
            <table className="project-table">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Última modificación</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link to={`/projects/${p.id}`} className="project-name-link">
                        {p.name}
                      </Link>
                    </td>
                    <td className="project-updated-at">{formatRelativeTime(p.updatedAt)}</td>
                    <td>
                      <div className="project-row-actions">
                        <button
                          className="row-action-button"
                          title="Renombrar"
                          aria-label="Renombrar proyecto"
                          onClick={() => setRenameTarget(p)}
                        >
                          <PencilIcon width={14} height={14} />
                        </button>
                        <button
                          className="row-action-button"
                          title="Eliminar"
                          aria-label="Eliminar proyecto"
                          onClick={() => setDeleteTarget(p)}
                        >
                          <TrashIcon width={14} height={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>

      {renameTarget && (
        <PromptDialog
          title="Renombrar proyecto"
          label="Nuevo nombre"
          initialValue={renameTarget.name}
          confirmLabel="Renombrar"
          onSubmit={(name) => {
            renameProject.mutate({ id: renameTarget.id, name });
            setRenameTarget(null);
          }}
          onCancel={() => setRenameTarget(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Eliminar proyecto"
          message={`Esto borrará "${deleteTarget.name}" y todos sus ficheros, versiones y comentarios de forma permanente. No se puede deshacer.`}
          confirmLabel="Eliminar definitivamente"
          danger
          onConfirm={() => {
            deleteProject.mutate(deleteTarget.id);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
