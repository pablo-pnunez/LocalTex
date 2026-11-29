import { useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { compileApi } from "@localtex/api-client";
import { Modal } from "./Modal.js";

interface WordCountModalProps {
  projectId: string;
  mainFileId?: string;
  onClose: () => void;
}

export function WordCountModal({ projectId, mainFileId, onClose }: WordCountModalProps) {
  const wordCount = useMutation({ mutationFn: () => compileApi.wordCount(projectId, mainFileId) });

  useEffect(() => {
    wordCount.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se calcula una sola vez al abrir el modal
  }, []);

  const stats = wordCount.data?.success ? wordCount.data.stats : null;
  const tiles = stats && [
    { label: "Palabras en títulos", value: stats.headerWords },
    { label: "Fuera de texto (captions…)", value: stats.captionWords },
    { label: "Encabezados", value: stats.headers },
    { label: "Flotantes (figuras/tablas)", value: stats.floats },
    { label: "Fórmulas en línea", value: stats.mathInline },
    { label: "Fórmulas destacadas", value: stats.mathDisplay }
  ];
  const fmt = (n: number) => n.toLocaleString("es-ES");

  return (
    <Modal title="Recuento de palabras" subtitle="Calculado con texcount sobre el documento principal" size="md" onClose={onClose}>
      {wordCount.isPending && <p className="field-hint">Calculando…</p>}
      {wordCount.data && !wordCount.data.success && <p className="field-hint">{wordCount.data.error}</p>}
      {stats && tiles && (
        <>
          <div className="stat-hero">
            <span className="stat-hero-value">{fmt(stats.words)}</span>
            <span className="stat-hero-label">palabras de texto</span>
          </div>
          <div className="stat-grid">
            {tiles.map((t) => (
              <div key={t.label} className="stat-tile">
                <span className="stat-tile-value">{fmt(t.value)}</span>
                <span className="stat-tile-label">{t.label}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
