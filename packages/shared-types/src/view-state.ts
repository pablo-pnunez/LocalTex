import { z } from "zod";

const idSchema = z.string().min(1).max(200);

/** Pestaña del editor persistida — mismo formato que EditorTab en ProjectEditorPage. */
export const viewStateTabSchema = z.discriminatedUnion("kind", [
  z.object({ id: idSchema, kind: z.literal("file"), fileId: idSchema }),
  z.object({
    id: idSchema,
    kind: z.literal("diff"),
    fileId: idSchema,
    fromVersionId: idSchema,
    toVersionId: idSchema,
    fromLabel: z.string().max(300),
    toLabel: z.string().max(300)
  })
]);
export type ViewStateTab = z.infer<typeof viewStateTabSchema>;

/**
 * Estado de la vista de un usuario en un proyecto: dónde se quedó y cómo tenía
 * la ventana. Todos los campos son opcionales — lo que falta se queda en su
 * valor por defecto, y el servidor mezcla (shallow merge) las actualizaciones
 * parciales con lo ya guardado.
 */
export const projectViewStateSchema = z
  .object({
    // Dónde se quedó
    tabs: z.array(viewStateTabSchema).max(100),
    activeTabId: idSchema.nullable(),
    /** Línea superior visible del editor, por fichero (clave = fileId). */
    editorLines: z.record(idSchema, z.number().int().min(1).max(10_000_000)),
    /** Posición de lectura en el PDF: página (1-based) + fracción vertical dentro de ella. */
    pdfPage: z.number().int().min(1).max(100_000),
    pdfPageFrac: z.number().min(0).max(1),
    pdfZoom: z.union([z.literal("fit-width"), z.number().min(0.1).max(10)]),

    // Configuración de la ventana
    lineWrap: z.boolean(),
    syncScroll: z.boolean(),
    trackChanges: z.boolean(),
    showOutline: z.boolean(),
    showLog: z.boolean(),
    showHiddenFiles: z.boolean(),
    activePanel: z.enum(["files", "comments", "history", "review"]).nullable(),
    sidePanelWidth: z.number().min(0).max(5000),
    editorWidth: z.number().min(0).max(5000)
  })
  .partial()
  .strict();
export type ProjectViewState = z.infer<typeof projectViewStateSchema>;
