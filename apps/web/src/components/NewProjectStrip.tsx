import { useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { projectsApi, templatesApi, ApiError } from "@localtex/api-client";
import type { Project } from "@localtex/shared-types";

interface NewProjectStripProps {
  onProjectCreated: (project: Project) => void;
}

const BLANK_TEMPLATE = { id: null, name: "En blanco", description: "Empieza sin ningún fichero." };

/** Franja «Nuevo»: una píldora por plantilla, que despliega el formulario de creación, e importación desde ZIP. */
export function NewProjectStrip({ onProjectCreated }: NewProjectStripProps) {
  // undefined = formulario cerrado; null = proyecto en blanco.
  const [templateId, setTemplateId] = useState<string | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [zipError, setZipError] = useState<string | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const { data: templates } = useQuery({ queryKey: ["templates"], queryFn: templatesApi.list });
  const options = [BLANK_TEMPLATE, ...(templates ?? [])];
  const selected = templateId === undefined ? undefined : options.find((t) => t.id === templateId);

  const createProject = useMutation({
    mutationFn: () => projectsApi.create({ name: name.trim(), templateId: templateId ?? undefined }),
    onSuccess: onProjectCreated
  });

  const importZip = useMutation({
    mutationFn: (zipFile: File) => projectsApi.createFromZip(name.trim() || zipFile.name.replace(/\.zip$/i, ""), zipFile),
    onSuccess: onProjectCreated,
    onError: (err) => setZipError(err instanceof ApiError ? err.message : "No se pudo importar el ZIP")
  });

  function pick(id: string | null) {
    createProject.reset();
    setTemplateId(id);
  }

  function close() {
    createProject.reset();
    setTemplateId(undefined);
    setName("");
  }

  function onCreate(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) createProject.mutate();
  }

  function onFormKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") close();
  }

  function onZipSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // permite volver a elegir el mismo fichero si hace falta reintentar
    if (!file) return;
    setZipError(null);
    importZip.mutate(file);
  }

  return (
    <section aria-labelledby="shelf-new-title" className="shelf-new">
      <div className="shelf-container shelf-new-body">
        <div className="shelf-new-options">
          <h2 id="shelf-new-title">Nuevo</h2>
          {options.map((t) => (
            <button
              key={t.id ?? "blank"}
              type="button"
              className="shelf-pill"
              aria-pressed={templateId === t.id}
              title={t.description}
              onClick={() => pick(t.id)}
            >
              {t.name}
            </button>
          ))}
          <button
            type="button"
            className="shelf-pill shelf-zip"
            title="Usa el nombre escrito en el formulario o, si no hay, el del fichero"
            onClick={() => zipInputRef.current?.click()}
            disabled={importZip.isPending}
          >
            {importZip.isPending ? "Importando..." : "Importar ZIP"}
          </button>
          <input ref={zipInputRef} type="file" accept=".zip,application/zip" hidden onChange={onZipSelected} />
        </div>

        {selected && (
          <>
            <form onSubmit={onCreate} onKeyDown={onFormKeyDown} className="shelf-new-form">
              {/* La key devuelve el foco al campo al cambiar de plantilla. */}
              <input
                key={selected.id ?? "blank"}
                autoFocus
                aria-label="Nombre del proyecto"
                placeholder={`Nombre del proyecto (${selected.name})`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" className="primary-button" disabled={!name.trim() || createProject.isPending}>
                {createProject.isPending ? "Creando..." : "Crear proyecto"}
              </button>
              <button type="button" className="shelf-text-button" onClick={close}>
                Cancelar
              </button>
            </form>
            <p className="shelf-new-description">{selected.description}</p>
          </>
        )}

        {zipError && (
          <p className="form-error" role="alert">
            {zipError}
          </p>
        )}
        {createProject.error && (
          <p className="form-error" role="alert">
            {createProject.error instanceof ApiError ? createProject.error.message : "No se pudo crear el proyecto"}
          </p>
        )}
      </div>
    </section>
  );
}
