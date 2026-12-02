import { BYTES_PER_MB, resolveQuota, type AdminUser, type InstanceSettings } from "@localtex/shared-types";
import { formatLimit, formatMb, formatSeconds } from "../lib/format-quota.js";
import { formatRelativeTime } from "../lib/relative-time.js";

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
  );
}

export function outOfQuotaBytes(u: AdminUser): number {
  return u.extraStorage.cacheBytes + u.extraStorage.versionsBytes + u.extraStorage.resultsBytes;
}

/** Porcentaje de la cuota usado (0 si no hay límite). */
export function storagePercent(u: AdminUser, settings: InstanceSettings): number {
  const limitMb = resolveQuota(u.maxStorageMb, settings.defaultMaxStorageMb);
  if (limitMb === null || limitMb <= 0) return 0;
  return Math.min(100, (u.storageBytes / (limitMb * BYTES_PER_MB)) * 100);
}

interface AdminUserDetailProps {
  user: AdminUser;
  settings: InstanceSettings;
  busy: boolean;
  exporting: boolean;
  onQuotas: () => void;
  onExport: () => void;
  onReactivate: () => void;
  onDisable: () => void;
  onDelete: () => void;
}

export function AdminUserDetail({
  user: u,
  settings,
  busy,
  exporting,
  onQuotas,
  onExport,
  onReactivate,
  onDisable,
  onDelete
}: AdminUserDetailProps) {
  const disabled = u.disabledAt !== null;
  const isAdmin = u.role === "admin";
  const projectLimit = resolveQuota(u.maxProjects, settings.defaultMaxProjects);
  const storageLimitMb = resolveQuota(u.maxStorageMb, settings.defaultMaxStorageMb);
  const out = outOfQuotaBytes(u);
  const segment = (bytes: number) => (out > 0 ? `${(bytes / out) * 100}%` : "0%");

  return (
    <section className="admin-detail" aria-label={`Detalle de ${u.name}`}>
      <div className="admin-card admin-detail-head">
        <div className="admin-user-id">
          <div className={disabled ? "admin-avatar large disabled" : "admin-avatar large"} aria-hidden="true">
            {initials(u.name)}
          </div>
          <div>
            <h2>{u.name}</h2>
            <div className="admin-user-email">{u.email}</div>
            <div className="admin-user-email">
              {isAdmin ? "Administrador" : "Usuario"} · alta {formatRelativeTime(u.createdAt)}
            </div>
          </div>
        </div>
        <div className="admin-user-actions">
          <button disabled={exporting} onClick={onExport}>
            Exportar datos
          </button>
          {disabled ? (
            <button className="primary-button" disabled={busy} onClick={onReactivate}>
              Reactivar
            </button>
          ) : (
            !isAdmin && (
              <button disabled={busy} onClick={onDisable}>
                Desactivar
              </button>
            )
          )}
        </div>
      </div>

      <div className="admin-detail-grid">
        <div className="admin-card">
          <h3>Almacenamiento</h3>
          <p className="admin-hint">Ficheros actuales de sus proyectos</p>
          <div className="admin-big">
            {formatMb(u.storageBytes)}
            <span className="admin-big-limit">
              {" "}
              {formatLimit(storageLimitMb, (mb) => `de ${formatMb(mb * BYTES_PER_MB)}`)}
            </span>
          </div>
          <div className="admin-bar" role="presentation">
            <div className="admin-bar-fill" style={{ width: `${storagePercent(u, settings)}%` }} />
          </div>
          <p className="admin-hint">
            {u.projectCount} {u.projectCount === 1 ? "proyecto" : "proyectos"} ·{" "}
            {formatLimit(projectLimit, (n) => `de ${n}`)}
          </p>
        </div>

        <div className="admin-card">
          <h3>Fuera de cuota</h3>
          <p className="admin-hint">No cuenta contra el límite</p>
          <div className="admin-big">{formatMb(out)}</div>
          <div className="admin-bar" role="presentation">
            <div className="admin-bar-seg cache" style={{ width: segment(u.extraStorage.cacheBytes) }} />
            <div className="admin-bar-seg versions" style={{ width: segment(u.extraStorage.versionsBytes) }} />
            <div className="admin-bar-seg pdf" style={{ width: segment(u.extraStorage.resultsBytes) }} />
          </div>
          <ul className="admin-legend">
            <li>
              <span className="admin-dot cache" /> Caché de compilación <b>{formatMb(u.extraStorage.cacheBytes)}</b>
            </li>
            <li>
              <span className="admin-dot versions" /> Historial de versiones <b>{formatMb(u.extraStorage.versionsBytes)}</b>
            </li>
            <li>
              <span className="admin-dot pdf" /> PDF <b>{formatMb(u.extraStorage.resultsBytes)}</b>
            </li>
          </ul>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-section-header">
          <h3>Cuotas efectivas</h3>
          <button disabled={busy} onClick={onQuotas}>
            Editar cuotas
          </button>
        </div>
        <dl className="admin-quota-list">
          <div>
            <dt>Proyectos</dt>
            <dd>{formatLimit(projectLimit)}</dd>
          </div>
          <div>
            <dt>Almacenamiento</dt>
            <dd>{formatLimit(storageLimitMb, (mb) => formatMb(mb * BYTES_PER_MB))}</dd>
          </div>
          <div>
            <dt>Compilaciones simultáneas</dt>
            <dd>
              {formatLimit(resolveQuota(u.maxConcurrentCompiles, settings.defaultMaxConcurrentCompiles), (n) => `${n} a la vez`)}
            </dd>
          </div>
          <div>
            <dt>Tiempo por compilación</dt>
            <dd>{formatSeconds(u.maxCompileSeconds ?? settings.defaultMaxCompileSeconds)}</dd>
          </div>
        </dl>
      </div>

      {disabled && !isAdmin && (
        <div className="admin-card admin-danger">
          <div>
            <h3>Eliminar usuario</h3>
            <p className="admin-hint">Borra la cuenta y sus proyectos. No se puede deshacer.</p>
          </div>
          <button className="danger-button" disabled={busy} onClick={onDelete}>
            Eliminar…
          </button>
        </div>
      )}
    </section>
  );
}
