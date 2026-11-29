import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi, ApiError } from "@localtex/api-client";
import { BYTES_PER_MB, resolveQuota, type AdminUser, type UpdateAdminUserRequest } from "@localtex/shared-types";
import { AppHeader } from "../components/AppHeader.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { QuotaDialog } from "../components/QuotaDialog.js";
import { CreateUserDialog } from "../components/CreateUserDialog.js";
import { DefaultQuotasForm } from "../components/DefaultQuotasForm.js";
import { formatLimit, formatMb, formatSeconds } from "../lib/format-quota.js";
import { formatRelativeTime } from "../lib/relative-time.js";

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "No se pudo completar la operación";
}

export function AdminPage() {
  const queryClient = useQueryClient();
  const [disableTarget, setDisableTarget] = useState<AdminUser | null>(null);
  const [quotaTarget, setQuotaTarget] = useState<AdminUser | null>(null);
  const [creating, setCreating] = useState(false);

  const users = useQuery({ queryKey: ["admin", "users"], queryFn: adminApi.listUsers, staleTime: 0 });
  const settings = useQuery({ queryKey: ["admin", "settings"], queryFn: adminApi.getSettings, staleTime: 0 });

  const updateUser = useMutation({
    mutationFn: ({ id, ...changes }: UpdateAdminUserRequest & { id: string }) => adminApi.updateUser(id, changes),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["quota"] });
      return queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    }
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

  const error = users.error ?? settings.error ?? updateUser.error ?? updateSettings.error;

  return (
    <div className="shelf">
      <AppHeader />

      <main className="shelf-container shelf-main">
        <div className="shelf-toolbar">
          <h1>Administración</h1>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {errorMessage(error)}
          </p>
        )}

        <section className="admin-card">
          <h2>Cuotas por defecto</h2>
          <p className="admin-hint">
            Se aplican a cada usuario sobre los proyectos de los que es propietario, salvo que tenga cuotas propias. Deja
            un campo vacío para no limitarlo (en los segundos, vale entonces el límite del servidor). El almacenamiento
            cuenta los ficheros actuales, no el historial de versiones ni los resultados de compilación.
          </p>
          {settings.data && (
            <DefaultQuotasForm settings={settings.data} saving={updateSettings.isPending} onSave={updateSettings.mutate} />
          )}
        </section>

        <section className="admin-card">
          <div className="admin-section-header">
            <h2>Usuarios</h2>
            <button className="primary-button" onClick={openCreateDialog}>
              Crear usuario
            </button>
          </div>
          {users.isLoading && <p>Cargando...</p>}
          {users.data && settings.data && (
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Proyectos</th>
                    <th>Almacenamiento</th>
                    <th>Compilación</th>
                    <th>Estado</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {users.data.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div>{u.name}</div>
                        <div className="admin-user-email">{u.email}</div>
                        <div className="admin-user-email">
                          {u.role === "admin" ? "Administrador" : "Usuario"} · alta {formatRelativeTime(u.createdAt)}
                        </div>
                      </td>
                      <td>
                        {u.projectCount}
                        <div className="admin-limit">
                          {formatLimit(resolveQuota(u.maxProjects, settings.data.defaultMaxProjects), (n) => `de ${n}`)}
                        </div>
                      </td>
                      <td>
                        {formatMb(u.storageBytes)}
                        <div className="admin-limit">
                          {formatLimit(
                            resolveQuota(u.maxStorageMb, settings.data.defaultMaxStorageMb),
                            (mb) => `de ${formatMb(mb * BYTES_PER_MB)}`
                          )}
                        </div>
                      </td>
                      <td>
                        {formatLimit(
                          resolveQuota(u.maxConcurrentCompiles, settings.data.defaultMaxConcurrentCompiles),
                          (n) => `${n} a la vez`
                        )}
                        <div className="admin-limit">
                          {formatSeconds(u.maxCompileSeconds ?? settings.data.defaultMaxCompileSeconds)}
                        </div>
                      </td>
                      <td>
                        <span className={u.disabledAt ? "admin-status disabled" : "admin-status"}>
                          {u.disabledAt ? "Desactivada" : "Activa"}
                        </span>
                      </td>
                      <td>
                        <div className="admin-user-actions">
                          <button disabled={updateUser.isPending} onClick={() => setQuotaTarget(u)}>
                            Cuotas
                          </button>
                          {u.disabledAt ? (
                            <button disabled={updateUser.isPending} onClick={() => updateUser.mutate({ id: u.id, disabled: false })}>
                              Reactivar
                            </button>
                          ) : (
                            u.role !== "admin" && (
                              <button disabled={updateUser.isPending} onClick={() => setDisableTarget(u)}>
                                Desactivar
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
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
