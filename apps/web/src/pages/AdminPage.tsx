import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi, ApiError } from "@localtex/api-client";
import { type AdminUser, type UpdateAdminUserRequest } from "@localtex/shared-types";
import { AppHeader } from "../components/AppHeader.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { QuotaDialog } from "../components/QuotaDialog.js";
import { CreateUserDialog } from "../components/CreateUserDialog.js";
import { DeleteUserDialog } from "../components/DeleteUserDialog.js";
import { saveBlob } from "../lib/save-blob.js";
import { DefaultQuotasForm } from "../components/DefaultQuotasForm.js";
import { formatMb } from "../lib/format-quota.js";
import { AdminUserDetail, initials, outOfQuotaBytes, storagePercent } from "../components/AdminUserDetail.js";

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "No se pudo completar la operación";
}

export function AdminPage() {
  const queryClient = useQueryClient();
  const [disableTarget, setDisableTarget] = useState<AdminUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [quotaTarget, setQuotaTarget] = useState<AdminUser | null>(null);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<"users" | "defaults">("users");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const users = useQuery({ queryKey: ["admin", "users"], queryFn: adminApi.listUsers, staleTime: 0 });
  const settings = useQuery({ queryKey: ["admin", "settings"], queryFn: adminApi.getSettings, staleTime: 0 });

  const updateUser = useMutation({
    mutationFn: ({ id, ...changes }: UpdateAdminUserRequest & { id: string }) => adminApi.updateUser(id, changes),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["quota"] });
      return queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    }
  });

  const deleteUser = useMutation({
    mutationFn: adminApi.deleteUser,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["quota"] });
      return queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    }
  });

  const exportUser = useMutation({
    mutationFn: async (user: AdminUser) => saveBlob(await adminApi.exportUserZip(user.id), `${user.email}-proyectos.zip`)
  });

  const createUser = useMutation({
    mutationFn: adminApi.createUser,
    onSuccess: () => {
      setCreating(false);
      return queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    }
  });

  function openCreateDialog() {
    createUser.reset();
    setCreating(true);
  }

  const updateSettings = useMutation({
    mutationFn: adminApi.updateSettings,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["quota"] });
      return queryClient.invalidateQueries({ queryKey: ["admin", "settings"] });
    }
  });

  const error = users.error ?? settings.error ?? updateUser.error ?? updateSettings.error ?? deleteUser.error ?? exportUser.error;

  const list = users.data ?? [];
  const query = search.trim().toLowerCase();
  const filtered = list.filter((u) => !query || u.name.toLowerCase().includes(query) || u.email.toLowerCase().includes(query));
  const selected = list.find((u) => u.id === selectedId) ?? filtered[0] ?? null;
  const activeCount = list.filter((u) => !u.disabledAt).length;
  const totalProjects = list.reduce((sum, u) => sum + u.projectCount, 0);
  const totalStorage = list.reduce((sum, u) => sum + u.storageBytes, 0);
  const totalOut = list.reduce((sum, u) => sum + outOfQuotaBytes(u), 0);

  return (
    <div className="shelf">
      <AppHeader />

      <main className="shelf-container shelf-main">
        <div className="shelf-toolbar admin-toolbar">
          <h1>Administración</h1>
          <button className="primary-button" onClick={openCreateDialog}>
            Crear usuario
          </button>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {errorMessage(error)}
          </p>
        )}

        {users.data && (
          <div className="admin-kpis">
            <div className="admin-card admin-kpi">
              <span className="admin-kpi-label">Usuarios</span>
              <span className="admin-kpi-value">{users.data.length}</span>
              <span className="admin-kpi-sub">
                {activeCount} {activeCount === 1 ? "activo" : "activos"} · {users.data.length - activeCount}{" "}
                {users.data.length - activeCount === 1 ? "desactivado" : "desactivados"}
              </span>
            </div>
            <div className="admin-card admin-kpi">
              <span className="admin-kpi-label">Proyectos</span>
              <span className="admin-kpi-value">{totalProjects}</span>
              <span className="admin-kpi-sub">en toda la instalación</span>
            </div>
            <div className="admin-card admin-kpi">
              <span className="admin-kpi-label">Almacenamiento en cuota</span>
              <span className="admin-kpi-value">{formatMb(totalStorage)}</span>
              <span className="admin-kpi-sub">ficheros actuales</span>
            </div>
            <div className="admin-card admin-kpi">
              <span className="admin-kpi-label">Fuera de cuota</span>
              <span className="admin-kpi-value">{formatMb(totalOut)}</span>
              <span className="admin-kpi-sub">caché, versiones y PDF</span>
            </div>
          </div>
        )}

        <div className="admin-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "users"} className={tab === "users" ? "active" : ""} onClick={() => setTab("users")}>
            Usuarios
          </button>
          <button
            role="tab"
            aria-selected={tab === "defaults"}
            className={tab === "defaults" ? "active" : ""}
            onClick={() => setTab("defaults")}
          >
            Cuotas por defecto
          </button>
        </div>

        {tab === "defaults" && (
          <section className="quota-section">
            <header>
              <h2>Cuotas por defecto</h2>
              <p className="admin-hint">
                Límites que se aplican a todos los usuarios sobre los proyectos de los que son propietarios. Cada usuario
                puede tener cuotas propias que prevalecen sobre estas.
              </p>
            </header>
            {settings.data && (
              <DefaultQuotasForm settings={settings.data} saving={updateSettings.isPending} onSave={updateSettings.mutate} />
            )}
          </section>
        )}

        {tab === "users" && users.isLoading && <p>Cargando...</p>}
        {tab === "users" && users.data && settings.data && (
          <div className="admin-split">
            <aside className="admin-card admin-list" aria-label="Usuarios">
              <input
                type="search"
                placeholder="Buscar por nombre o correo"
                aria-label="Buscar usuario"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <ul>
                {filtered.map((u) => (
                  <li key={u.id}>
                    <button
                      className={u.id === selected?.id ? "admin-list-row active" : "admin-list-row"}
                      aria-pressed={u.id === selected?.id}
                      onClick={() => setSelectedId(u.id)}
                    >
                      <span className={u.disabledAt ? "admin-avatar disabled" : "admin-avatar"} aria-hidden="true">
                        {initials(u.name)}
                      </span>
                      <span className="admin-list-text">
                        <span className="admin-list-name">{u.name}</span>
                        <span className="admin-user-email">{u.email}</span>
                        <span className="admin-bar small" role="presentation">
                          <span className="admin-bar-fill" style={{ width: `${storagePercent(u, settings.data)}%` }} />
                        </span>
                      </span>
                      <span className={u.disabledAt ? "admin-status disabled" : "admin-status"}>
                        {u.disabledAt ? "Desactivada" : "Activa"}
                      </span>
                    </button>
                  </li>
                ))}
                {filtered.length === 0 && <li className="admin-hint admin-empty">Ningún usuario coincide.</li>}
              </ul>
            </aside>

            {selected && (
              <AdminUserDetail
                user={selected}
                settings={settings.data}
                busy={updateUser.isPending || deleteUser.isPending}
                exporting={exportUser.isPending}
                onQuotas={() => setQuotaTarget(selected)}
                onExport={() => exportUser.mutate(selected)}
                onReactivate={() => updateUser.mutate({ id: selected.id, disabled: false })}
                onDisable={() => setDisableTarget(selected)}
                onDelete={() => setDeleteTarget(selected)}
              />
            )}
          </div>
        )}
      </main>

      {creating && (
        <CreateUserDialog
          saving={createUser.isPending}
          error={createUser.error ? errorMessage(createUser.error) : null}
          onSubmit={(input) => createUser.mutate(input)}
          onCancel={() => setCreating(false)}
        />
      )}

      {quotaTarget && (
        <QuotaDialog
          user={quotaTarget}
          onSubmit={(changes) => {
            updateUser.mutate({ id: quotaTarget.id, ...changes });
            setQuotaTarget(null);
          }}
          onCancel={() => setQuotaTarget(null)}
        />
      )}

      {deleteTarget && (
        <DeleteUserDialog
          user={deleteTarget}
          exporting={exportUser.isPending}
          onExport={() => exportUser.mutate(deleteTarget)}
          onConfirm={() => {
            deleteUser.mutate(deleteTarget.id);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {disableTarget && (
        <ConfirmDialog
          title="Desactivar cuenta"
          message={`${disableTarget.name} (${disableTarget.email}) no podrá iniciar sesión y se cerrarán sus sesiones abiertas. Sus proyectos se conservan y puedes reactivar la cuenta cuando quieras.`}
          confirmLabel="Desactivar"
          danger
          onConfirm={() => {
            updateUser.mutate({ id: disableTarget.id, disabled: true });
            setDisableTarget(null);
          }}
          onCancel={() => setDisableTarget(null)}
        />
      )}
    </div>
  );
}
