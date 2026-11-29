export interface ToastMessage {
  id: string;
  kind: "error" | "info" | "success";
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

/** Pila de avisos flotantes (esquina inferior derecha) — de momento solo la usan los errores de compilación. */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role="alert">
          <span className="toast-message">{t.message}</span>
          <div className="toast-actions">
            {t.actionLabel && t.onAction && (
              <button
                className="toast-action"
                onClick={() => {
                  t.onAction!();
                  onDismiss(t.id);
                }}
              >
                {t.actionLabel}
              </button>
            )}
            <button className="toast-close" onClick={() => onDismiss(t.id)} aria-label="Cerrar aviso">
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
