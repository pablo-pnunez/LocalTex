import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { projectsApi, quotaApi, ApiError } from "@localtex/api-client";
import type { Project } from "@localtex/shared-types";
import { useAuthStore } from "../state/auth-store.js";
import { AppHeader } from "../components/AppHeader.js";
import { NewProjectStrip } from "../components/NewProjectStrip.js";
import { ProjectShelf, type ShelfView } from "../components/ProjectShelf.js";
import { PromptDialog } from "../components/PromptDialog.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { formatLimit, formatMb, formatSeconds } from "../lib/format-quota.js";

type OwnerFilter = "all" | "mine" | "shared";

const FILTERS: [OwnerFilter, string][] = [
  ["all", "Todos"],
  ["mine", "Míos"],
  ["shared", "Compartidos"]
];

const VIEWS: [ShelfView, string][] = [
  ["grid", "Cuadrícula"],
  ["list", "Lista"]
];

/** Para que la búsqueda ignore mayúsculas y tildes ("algebra" encuentra "Álgebra"). */
const searchable = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<OwnerFilter>("all");
  const [view, setView] = useState<ShelfView>("grid");
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const {
    data: projects,
    isLoading,
    isError
  } = useQuery({
    queryKey: ["projects"],
    queryFn: projectsApi.list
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

  function onProjectCreated(project: Project) {
    void invalidateProjects();
    navigate(`/projects/${project.id}`);
  }

  const renameProject = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => projectsApi.update(id, { name }),
    onSuccess: invalidateProjects
  });

  const deleteProject = useMutation({
    mutationFn: (id: string) => projectsApi.remove(id),
    onSuccess: invalidateProjects
  });

  const actionError = renameProject.error ?? deleteProject.error;

  const visibleProjects = projects?.filter(
    (p) =>
      (filter === "all" || (p.ownerId === user?.id) === (filter === "mine")) &&
      searchable(p.name).includes(searchable(query.trim()))
  );

  return (
    <div className="shelf">
      <AppHeader>
        <input
          type="search"
          className="shelf-search"
          aria-label="Buscar proyectos"
          placeholder="Buscar proyecto"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </AppHeader>

      <NewProjectStrip onProjectCreated={onProjectCreated} />

      <main className="shelf-container shelf-main">
        <div className="shelf-toolbar">
          <h1>Tus proyectos</h1>
          <div className="shelf-toolbar-controls">
            <div className="shelf-segmented" role="group" aria-label="Filtrar por propietario">
              {FILTERS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="shelf-segmented" role="group" aria-label="Vista">
              {VIEWS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {actionError && (
          <p className="form-error" role="alert">
            {actionError instanceof ApiError ? actionError.message : "No se pudo completar la operación"}
          </p>
        )}
        {isLoading && <p className="shelf-empty">Cargando...</p>}
        {isError && !projects && (
          <p className="form-error" role="alert">
            No se pudieron cargar los proyectos.
          </p>
        )}
        {projects?.length === 0 && (
          <p className="shelf-empty">Todavía no tienes proyectos. Crea el primero desde «Nuevo».</p>
        )}
        {projects && projects.length > 0 && visibleProjects?.length === 0 && (
          <p className="shelf-empty">Ningún proyecto coincide con la búsqueda o el filtro.</p>
        )}
        {visibleProjects && visibleProjects.length > 0 && (
          <ProjectShelf
            projects={visibleProjects}
            view={view}
            currentUserId={user?.id}
            onRename={(project) => {
              renameProject.reset();
              deleteProject.reset();
              setRenameTarget(project);
            }}
            onDelete={(project) => {
              renameProject.reset();
              deleteProject.reset();
              setDeleteTarget(project);
            }}
          />
        )}

        {hasLimits && (
          <footer className="shelf-quota">
            <span>
              Proyectos propios: <strong>{quota.projects.used}</strong> (
              {formatLimit(quota.projects.limit, (n) => `máximo ${n}`)})
            </span>
            <span>
              Almacenamiento: <strong>{formatMb(quota.storage.usedBytes)}</strong> (
              {formatLimit(quota.storage.limitBytes, (bytes) => `máximo ${formatMb(bytes)}`)})
            </span>
            <span>
              Compilación:{" "}
              <strong>
                {formatLimit(quota.compile.maxConcurrent, (n) => `${n} a la vez`)},{" "}
                {formatSeconds(quota.compile.maxSeconds)}
              </strong>
            </span>
          </footer>
        )}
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
