import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { filesApi, foldersApi, projectsApi, compileApi, commentsApi, trackedChangesApi, viewStateApi, subscribeToCompileStatus } from "@localtex/api-client";
import { canEdit, type CompileJob, type CompileLogEntry, type ProjectFile, type ProjectViewState } from "@localtex/shared-types";
import { CollaborativeEditor, type CollaborativeEditorHandle, type SyncStatus } from "../components/CollaborativeEditor.js";
import { useProjectPresence, type PresenceUser } from "../lib/project-presence.js";
import { EditorToolbar } from "../components/EditorToolbar.js";
import { EditorStatusBar } from "../components/EditorStatusBar.js";
import { FileTreeView, type DeleteTarget, type RenameTarget, type UnwrapTarget } from "../components/FileTreeView.js";
import { EditorTabs } from "../components/EditorTabs.js";
import { FileViewer } from "../components/FileViewer.js";
import { ToastStack, type ToastMessage } from "../components/Toast.js";
import { ResizeHandle } from "../components/ResizeHandle.js";
import { OnlineUsers } from "../components/OnlineUsers.js";
import { flushCollabDocs } from "../lib/collab-flush.js";
import { OutlinePanel } from "../components/OutlinePanel.js";
import { PdfPreview, type PdfPreviewHandle } from "../components/PdfPreview.js";
import { CompileLogPanel } from "../components/CompileLogPanel.js";
import { CompileMenu } from "../components/CompileMenu.js";
import { CommentsPanel } from "../components/CommentsPanel.js";
import { TrackedChangesPanel } from "../components/TrackedChangesPanel.js";
import { VersionsPanel, versionLabel } from "../components/VersionsPanel.js";
import { VersionDiffView } from "../components/VersionDiffView.js";
import { ProjectSettingsModal } from "../components/ProjectSettingsModal.js";
import { WordCountModal } from "../components/WordCountModal.js";
import { PromptDialog } from "../components/PromptDialog.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { IconRail, type RailPanel } from "../components/IconRail.js";
import { AddIcon, NewFolderIcon, MoreIcon, PlayIcon, StopIcon, TerminalIcon, DownloadArrowIcon } from "../components/icons.js";
import { ThemeToggle } from "../components/ThemeToggle.js";
import { LogoMark } from "../components/Logo.js";
import { FOLDER_MARKER_FILENAME } from "../lib/file-tree.js";
import { useAuthStore } from "../state/auth-store.js";

function parentPathOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? "" : path.slice(0, idx);
}

const SYNC_LABEL: Record<SyncStatus, string> = {
  connecting: "Conectando...",
  connected: "Sincronizado",
  disconnected: "Desconectado"
};

const MIN_SIDE_PANEL = 200;
const MAX_SIDE_PANEL = 480;
const MIN_EDITOR_WIDTH = 320;
const MAX_EDITOR_WIDTH = 1400;
// latexmk informa rutas relativas al proyecto (a veces con "./"): se normaliza
// y se admite que una ruta sea sufijo de la otra.
function logPathMatches(logPath: string, filePath: string): boolean {
  const norm = (p: string) => p.replace(/^(\.\/)+/, "");
  const f = norm(logPath);
  const current = norm(filePath);
  return f === current || current.endsWith(`/${f}`) || f.endsWith(`/${current}`);
}

const MIN_PREVIEW_WIDTH = 200; // debe coincidir con `.preview-column { min-width }` en styles.css
const RAIL_WIDTH = 76; // debe coincidir con `.icon-rail { width }` en styles.css
/** Cada cuánto se pregunta a la API por las compilaciones en marcha, por si se pierde su aviso. */
const COMPILE_CHECK_INTERVAL_MS = 15_000;
const COMPILE_SHORTCUT = /Mac/.test(navigator.platform) ? "⌘ S" : "Ctrl S";
const HANDLE_WIDTH = 5;

// clamp() acepta max < min (viewport muy estrecho) y no rompe: en ese caso
// fija el valor al mínimo, que es lo mejor que se puede hacer sin invertir
// el layout.
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(min, max), Math.max(min, value));
}

/**
 * Una pestaña del editor central es o bien un fichero (Yjs/CollaborativeEditor
 * o FileViewer según su tipo) o bien la comparación entre dos versiones del
 * historial (ver VersionDiffView). `id` identifica la pestaña de forma única
 * — para "file" coincide con el id del fichero; para "diff", combina los ids
 * de las dos versiones comparadas, así reabrir la misma comparación reutiliza
 * la pestaña ya abierta en vez de duplicarla.
 */
type EditorTab =
  | { id: string; kind: "file"; fileId: string }
  | { id: string; kind: "diff"; fileId: string; fromVersionId: string; toVersionId: string; fromLabel: string; toLabel: string };

let toastIdCounter = 0;
function nextToastId(): string {
  toastIdCounter += 1;
  return `toast-${toastIdCounter}`;
}

/**
 * Carga el estado de vista guardado de este usuario en este proyecto (pestañas,
 * página del PDF, ajustes de ventana...) ANTES de montar el editor, para que
 * arranque directamente donde se quedó en vez de saltar tras renderizar.
 * Si la petición falla se abre con los valores por defecto.
 */
export function ProjectEditorPage() {
  const { id: projectId } = useParams<{ id: string }>();
  if (!projectId) return null;
  return <ProjectEditorLoader key={projectId} projectId={projectId} />;
}

function ProjectEditorLoader({ projectId }: { projectId: string }) {
  const [initialView, setInitialView] = useState<ProjectViewState | null>(null);
  useEffect(() => {
    let cancelled = false;
    viewStateApi
      .get(projectId)
      .catch((): ProjectViewState => ({}))
      .then((state) => {
        if (!cancelled) setInitialView(state);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  if (!initialView) return <div className="page-loading">Cargando...</div>;
  return <ProjectEditor projectId={projectId} initialView={initialView} />;
}

function ProjectEditor({ projectId, initialView }: { projectId: string; initialView: ProjectViewState }) {
  const currentUser = useAuthStore((s) => s.user)!;
  const queryClient = useQueryClient();
  const editorRef = useRef<CollaborativeEditorHandle>(null);
  const pdfPreviewRef = useRef<PdfPreviewHandle>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);

  // Pestañas abiertas en el editor (orden de apertura) y cuál está activa —
  // persistidas en el servidor por usuario y proyecto (ver view-state) para restaurarlas al volver a entrar.
  const [tabs, setTabs] = useState<EditorTab[]>(() => initialView.tabs ?? []);
  const [activeTabId, setActiveTabId] = useState<string | null>(() => initialView.activeTabId ?? null);
  const tabsInitializedRef = useRef(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("connecting");
  // Línea del cursor propio en el fichero abierto — se comparte con el resto del proyecto (ver useProjectPresence).
  const [cursorLine, setCursorLine] = useState<{ fileId: string; line: number } | null>(null);
  // Fichero cuyo editor montado tiene ya el contenido sincronizado (ver
  // pendingScroll). El ref se limpia en el mismo commit en que se desmonta el
  // editor, así un salto nunca se aplica sobre un editor aún vacío.
  const syncedFileIdRef = useRef<string | null>(null);
  const [syncedFileId, setSyncedFileId] = useState<string | null>(null);
  const handleEditorSyncedChange = (fileId: string | null) => {
    syncedFileIdRef.current = fileId;
    setSyncedFileId(fileId);
  };
  const [compileJob, setCompileJob] = useState<CompileJob | null>(null);
  // true desde que se pide una compilación hasta que llega su resultado por el
  // canal de estado (startCompile.isPending solo cubre el encolado).
  const [compiling, setCompiling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [activePanel, setActivePanel] = useState<RailPanel>(() => (initialView.activePanel !== undefined ? initialView.activePanel : "files"));
  const [showSettings, setShowSettings] = useState(false);
  const [showWordCount, setShowWordCount] = useState(false);
  const [showNewFileDialog, setShowNewFileDialog] = useState(false);
  const [showNewFolderDialog, setShowNewFolderDialog] = useState(false);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [overwriteTarget, setOverwriteTarget] = useState<{ file: File; path: string; overwrite: boolean }[] | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [unwrapTarget, setUnwrapTarget] = useState<UnwrapTarget | null>(null);
  // Ficheros auxiliares/de sistema (.aux, .log, dotfiles...) ocultos por
  // defecto en el árbol — botón "⋮" del panel de Ficheros.
  const [showHiddenFiles, setShowHiddenFiles] = useState(() => initialView.showHiddenFiles ?? false);
  const [fileTreeMenuOpen, setFileTreeMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [editingProjectName, setEditingProjectName] = useState(false);
  const [projectNameDraft, setProjectNameDraft] = useState("");
  const projectNameInputRef = useRef<HTMLInputElement>(null);

  function pushToast(toast: Omit<ToastMessage, "id">) {
    const id = nextToastId();
    // Un aviso repetido sustituye al anterior en vez de apilarse.
    setToasts((prev) => [...prev.filter((t) => t.message !== toast.message), { ...toast, id }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 8000);
  }
  function dismissToast(id: string) {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }
  const [syncScroll, setSyncScroll] = useState(() => initialView.syncScroll ?? false);
  const [lineWrap, setLineWrap] = useState(() => initialView.lineWrap ?? true);
  // "Modo revisión": interruptor propio de esta sesión (como en Word/Overleaf,
  // cada colaborador decide si sus propios cambios se marcan como sugerencias
  // o se aplican directo) — no afecta a lo que ya han marcado otros.
  const [trackChangesEnabled, setTrackChangesEnabled] = useState(() => initialView.trackChanges ?? false);
  // Registro de compilación bajo la vista previa del PDF — botón en la barra
  // de herramientas del propio PdfPreview (ver más abajo).
  const [showLog, setShowLog] = useState(() => initialView.showLog ?? true);
  // Salto pendiente a una línea de un fichero DISTINTO del abierto (PDF→código,
  // registro de compilación, clic en un colaborador): hay que esperar a que el
  // editor de ese fichero termine de montarse y sincronizar su contenido antes
  // de poder desplazarse (ver el useEffect [syncedFileId, pendingScroll] más abajo).
  const [pendingScroll, setPendingScroll] = useState<{ fileId: string; line: number } | null>(null);
  // Borrador de comentario iniciado desde el botón flotante sobre una
  // selección del editor (ver CollaborativeEditor) — se consume una vez lo
  // recoge CommentsPanel (ver handleRequestComment).
  const [pendingCommentDraft, setPendingCommentDraft] = useState<{ from: number; to: number } | null>(null);
  const autoCompiledRef = useRef(false);

  const [sidePanelWidth, setSidePanelWidth] = useState(() => initialView.sidePanelWidth ?? 230);
  const [editorWidth, setEditorWidth] = useState(() => initialView.editorWidth ?? 640);

  // Guardado del estado de vista en el servidor (por usuario y proyecto). Los
  // cambios se acumulan en `pendingViewRef` y se envían de una vez tras un
  // pequeño retardo; también al desmontar y al ocultar/cerrar la pestaña
  // (con keepalive para que la petición sobreviva al cierre).
  const pendingViewRef = useRef<ProjectViewState>({});
  const viewSaveTimerRef = useRef<number | undefined>(undefined);
  function flushViewState(keepalive = false) {
    window.clearTimeout(viewSaveTimerRef.current);
    const patch = pendingViewRef.current;
    if (Object.keys(patch).length === 0) return;
    pendingViewRef.current = {};
    viewStateApi.update(projectId, patch, { keepalive }).catch(() => {
      // No se pudo guardar: se reintenta junto con el siguiente cambio, sin pisar valores más nuevos.
      pendingViewRef.current = { ...patch, ...pendingViewRef.current };
    });
  }
  function queueViewState(patch: ProjectViewState) {
    Object.assign(pendingViewRef.current, patch);
    window.clearTimeout(viewSaveTimerRef.current);
    viewSaveTimerRef.current = window.setTimeout(() => flushViewState(), 1500);
  }
  const flushViewStateRef = useRef(flushViewState);
  flushViewStateRef.current = flushViewState;
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushViewStateRef.current(true);
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      flushViewStateRef.current(true);
    };
  }, []);

  useEffect(() => {
    queueViewState({
      lineWrap,
      syncScroll,
      trackChanges: trackChangesEnabled,
      showLog,
      showHiddenFiles,
      activePanel,
      sidePanelWidth,
      editorWidth
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queueViewState solo usa refs
  }, [lineWrap, syncScroll, trackChangesEnabled, showLog, showHiddenFiles, activePanel, sidePanelWidth, editorWidth]);

  // Anchos máximos dinámicos: sin esto, dos columnas de ancho fijo (panel
  // lateral + editor) más el mínimo de la vista previa pueden sumar más que
  // el ancho real de la ventana, desbordando el layout — la vista previa se
  // queda encogida a su mínimo y arrastrar el separador deja de tener efecto
  // visible. Se recalculan con el ancho real del workspace en cada momento.
  function getMaxSidePanelWidth(): number {
    const workspaceWidth = workspaceRef.current?.getBoundingClientRect().width;
    if (!workspaceWidth) return MAX_SIDE_PANEL;
    const available = workspaceWidth - RAIL_WIDTH - HANDLE_WIDTH - MIN_EDITOR_WIDTH - HANDLE_WIDTH - MIN_PREVIEW_WIDTH;
    return clamp(available, MIN_SIDE_PANEL, MAX_SIDE_PANEL);
  }
  function getMaxEditorWidth(): number {
    const workspaceWidth = workspaceRef.current?.getBoundingClientRect().width;
    if (!workspaceWidth) return MAX_EDITOR_WIDTH;
    const sideReserved = activePanel ? sidePanelWidth + HANDLE_WIDTH : 0;
    const available = workspaceWidth - RAIL_WIDTH - sideReserved - HANDLE_WIDTH - MIN_PREVIEW_WIDTH;
    return clamp(available, MIN_EDITOR_WIDTH, MAX_EDITOR_WIDTH);
  }

  // Re-clampa ambos anchos cuando cambia el espacio disponible (ventana
  // redimensionada, panel lateral mostrado/ocultado) — así un ancho guardado
  // de una sesión con ventana más grande no deja el layout desbordado.
  useEffect(() => {
    function reclamp() {
      setSidePanelWidth((w) => clamp(w, MIN_SIDE_PANEL, getMaxSidePanelWidth()));
      setEditorWidth((w) => clamp(w, MIN_EDITOR_WIDTH, getMaxEditorWidth()));
    }
    reclamp();
    window.addEventListener("resize", reclamp);
    return () => window.removeEventListener("resize", reclamp);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getMax*() leen refs/estado actual, no hace falta listarlas
  }, [activePanel]);

  const { data: project } = useQuery({ queryKey: ["project", projectId], queryFn: () => projectsApi.get(projectId) });
  const { data: files } = useQuery({ queryKey: ["files", projectId], queryFn: () => filesApi.list(projectId) });
  const { data: members } = useQuery({ queryKey: ["members", projectId], queryFn: () => projectsApi.members(projectId) });

  useEffect(() => {
    if (!project?.name) return;
    const previousTitle = document.title;
    document.title = project.name;
    return () => {
      document.title = previousTitle;
    };
  }, [project?.name]);

  const myRole = members?.find((m) => m.userId === currentUser.id)?.role ?? "viewer";
  const readOnly = !canEdit(myRole);
  const canRenameProject = myRole === "owner";

  const renameProject = useMutation({
    mutationFn: (name: string) => projectsApi.update(projectId, { name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    }
  });

  function startEditingProjectName() {
    if (!canRenameProject || !project) return;
    setProjectNameDraft(project.name);
    setEditingProjectName(true);
  }

  function submitProjectNameEdit() {
    const trimmed = projectNameDraft.trim();
    setEditingProjectName(false);
    if (trimmed && project && trimmed !== project.name) renameProject.mutate(trimmed);
  }

  // Enfoca y selecciona el texto en cuanto aparece el input, para poder
  // sobreescribir el nombre completo de inmediato.
  useEffect(() => {
    if (!editingProjectName) return;
    projectNameInputRef.current?.focus();
    projectNameInputRef.current?.select();
  }, [editingProjectName]);

  // Ficheros marcadores de carpeta vacía (ver lib/file-tree.ts) no son "ficheros" reales para el resto de la UI.
  const visibleFiles = useMemo(() => files?.filter((f) => !f.path.endsWith(`/${FOLDER_MARKER_FILENAME}`)) ?? [], [files]);

  // Se ejecuta una sola vez, en cuanto los ficheros terminan de cargar:
  // valida las pestañas de fichero restauradas del estado guardado contra los
  // ficheros que realmente existen (pueden haberse borrado desde entonces;
  // las pestañas de diff no dependen de esto, se validan solas al pedir el
  // diff) y, si no queda ninguna pestaña abierta, abre el fichero principal
  // por defecto.
  useEffect(() => {
    if (tabsInitializedRef.current || !files) return;
    tabsInitializedRef.current = true;

    const validTabs = tabs.filter((t) => t.kind === "diff" || visibleFiles.some((f) => f.id === t.fileId));
    if (validTabs.length > 0) {
      setTabs(validTabs);
      setActiveTabId((current) => (current && validTabs.some((t) => t.id === current) ? current : validTabs[0]!.id));
    } else if (visibleFiles.length > 0) {
      const initialFileId = visibleFiles.find((f) => f.isMainFile)?.id ?? visibleFiles[0]!.id;
      setTabs([{ id: initialFileId, kind: "file", fileId: initialFileId }]);
      setActiveTabId(initialFileId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo debe correr una vez, al cargar files (guardado por tabsInitializedRef)
  }, [files]);

  useEffect(() => {
    queueViewState({ tabs, activeTabId });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queueViewState solo usa refs
  }, [tabs, activeTabId]);

  /** Abre (si no lo estaba ya) y activa un fichero en una pestaña — clic en el árbol, crear fichero, saltos de SyncTeX... */
  function openFileInTab(fileId: string) {
    setTabs((prev) => (prev.some((t) => t.id === fileId) ? prev : [...prev, { id: fileId, kind: "file", fileId }]));
    setActiveTabId(fileId);
  }

  /** Abre (o reutiliza, si ya estaba abierta) la comparación entre dos versiones como pestaña — ver VersionsPanel. */
  function openDiffTab(fileId: string, from: { id: string }, to: { id: string }, fromLabel: string, toLabel: string) {
    const id = `diff:${from.id}:${to.id}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, kind: "diff", fileId, fromVersionId: from.id, toVersionId: to.id, fromLabel, toLabel }]
    );
    setActiveTabId(id);
  }

  /** Cierra todas las pestañas que cumplan `predicate`, reasignando la pestaña activa si era una de ellas (la vecina más cercana que sobreviva, o ninguna). */
  function closeTabsMatching(predicate: (tab: EditorTab) => boolean) {
    const remaining = tabs.filter((t) => !predicate(t));
    setTabs(remaining);
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (activeTab && predicate(activeTab)) {
      const closedIndex = tabs.indexOf(activeTab);
      setActiveTabId(remaining[Math.min(closedIndex, remaining.length - 1)]?.id ?? null);
    }
  }

  const closeTab = (id: string) => closeTabsMatching((t) => t.id === id);
  const closeOtherTabs = (id: string) => closeTabsMatching((t) => t.id !== id);
  const closeAllTabs = () => closeTabsMatching(() => true);
  function closeTabsToRight(id: string) {
    const toClose = new Set(tabs.slice(tabs.findIndex((t) => t.id === id) + 1).map((t) => t.id));
    closeTabsMatching((t) => toClose.has(t.id));
  }

  function closeTabsToLeft(id: string) {
    const toClose = new Set(tabs.slice(0, tabs.findIndex((t) => t.id === id)).map((t) => t.id));
    closeTabsMatching((t) => toClose.has(t.id));
  }

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? null, [tabs, activeTabId]);
  // Id del fichero "de contexto" para los paneles de Comentarios/Historial y
  // para el editor central — el propio fichero en una pestaña de fichero, o
  // el fichero comparado en una pestaña de diff (así el panel de Historial
  // sigue mostrando la línea de tiempo correcta mientras se revisa un diff).
  const selectedFileId = activeTab?.fileId ?? null;
  const selectedFile = useMemo(() => visibleFiles.find((f) => f.id === selectedFileId), [visibleFiles, selectedFileId]);

  // Línea superior visible del editor, por fichero. Se restaura al instante en
  // cuanto el editor del fichero termina de sincronizar su contenido; hasta
  // entonces no se registra el scroll (empieza en la línea 1 y pisaría la guardada).
  const editorLinesRef = useRef<Record<string, number>>({ ...initialView.editorLines });
  const restoredLineFileRef = useRef<string | null>(null);
  const recordEditorLine = (line: number) => {
    if (!selectedFileId || restoredLineFileRef.current !== selectedFileId) return;
    editorLinesRef.current[selectedFileId] = line;
    queueViewState({ editorLines: editorLinesRef.current });
  };
  useEffect(() => {
    if (syncStatus !== "connected" || !selectedFileId || restoredLineFileRef.current === selectedFileId) return;
    const line = editorLinesRef.current[selectedFileId];
    if (line && line > 1) {
      if (!editorRef.current?.restoreScrollLine(line)) return; // aún sin contenido: se reintenta en el siguiente cambio
    }
    restoredLineFileRef.current = selectedFileId;
  }, [syncStatus, selectedFileId]);
  // Solo .tex/.bib pasan por el editor colaborativo (Yjs); el resto (imagen,
  // PDF, otros) se muestran con FileViewer, de solo lectura.
  const isTextFile = selectedFile?.type === "tex" || selectedFile?.type === "bib";
  const tabDescriptors = useMemo(
    () =>
      tabs.map((t) => {
        const path = visibleFiles.find((f) => f.id === t.fileId)?.path ?? "…";
        const name = path.split("/").pop() ?? path;
        if (t.kind === "diff") return { id: t.id, label: `Diff: ${name}`, title: `${t.fromLabel} → ${t.toLabel}` };
        return { id: t.id, label: name, title: path, path };
      }),
    [tabs, visibleFiles]
  );

  // Misma query key que usa CommentsPanel: comparten caché/petición aunque
  // ese panel no esté montado — se necesitan aquí para marcar en el margen
  // del editor qué líneas tienen comentarios sin tener que abrir el panel.
  const { data: fileComments } = useQuery({
    queryKey: ["comments", projectId, selectedFileId],
    queryFn: () => commentsApi.list(projectId, selectedFileId!),
    enabled: !!selectedFileId
  });

  // Misma query key que usa TrackedChangesPanel — se necesita aquí para
  // decorar inline (subrayado/tachado) sin tener que abrir el panel de Revisión.
  const { data: fileTrackedChanges } = useQuery({
    queryKey: ["tracked-changes", projectId, selectedFileId],
    queryFn: () => trackedChangesApi.list(projectId, selectedFileId!),
    enabled: !!selectedFileId
  });

  const createFile = useMutation({
    mutationFn: (path: string) => filesApi.create(projectId, { path, type: "tex", content: "" }),
    onSuccess: (file) => {
      void queryClient.invalidateQueries({ queryKey: ["files", projectId] });
      openFileInTab(file.id);
    },
    onError: (err) => pushToast({ kind: "error", message: err instanceof Error ? err.message : "No se pudo crear el fichero." })
  });

  const createFolder = useMutation({
    mutationFn: (folderPath: string) =>
      filesApi.create(projectId, { path: `${folderPath.replace(/\/+$/, "")}/${FOLDER_MARKER_FILENAME}`, type: "other", content: "" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["files", projectId] })
  });

  const uploadFiles = useMutation({
    mutationFn: async (entries: { file: File; path: string; overwrite: boolean }[]) => {
      await Promise.all(entries.map(({ file, path, overwrite }) => filesApi.upload(projectId, path, file, overwrite)));
    },
    onError: (err) => pushToast({ kind: "error", message: err instanceof Error ? err.message : "No se pudo subir el fichero." }),
    // También tras un error: de una subida múltiple pueden haber entrado algunos ficheros.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["files", projectId] })
  });

  function onNewFileSubmit(path: string) {
    setShowNewFileDialog(false);
    createFile.mutate(path);
  }

  function onNewFolderSubmit(path: string) {
    setShowNewFolderDialog(false);
    createFolder.mutate(path);
  }

  function onUploadFiles(droppedFiles: File[], folderPath?: string) {
    const existingPaths = new Set((files ?? []).map((f) => f.path));
    const entries = droppedFiles.map((file) => ({ file, path: folderPath ? `${folderPath}/${file.name}` : file.name }));
    const fresh = entries.filter((e) => !existingPaths.has(e.path)).map((e) => ({ ...e, overwrite: false }));
    const conflicts = entries.filter((e) => existingPaths.has(e.path)).map((e) => ({ ...e, overwrite: true }));
    if (fresh.length > 0) uploadFiles.mutate(fresh);
    if (conflicts.length > 0) setOverwriteTarget(conflicts);
  }

  function onOverwriteConfirm() {
    if (overwriteTarget) uploadFiles.mutate(overwriteTarget);
    setOverwriteTarget(null);
  }

  const invalidateFiles = () => queryClient.invalidateQueries({ queryKey: ["files", projectId] });

  const renameFile = useMutation({
    mutationFn: ({ fileId, path }: { fileId: string; path: string }) => filesApi.update(projectId, fileId, { path }),
    onSuccess: invalidateFiles
  });

  const renameFolderMutation = useMutation({
    mutationFn: ({ path, newPath }: { path: string; newPath: string }) => foldersApi.rename(projectId, path, newPath),
    onSuccess: invalidateFiles
  });

  const setMainFile = useMutation({
    mutationFn: (fileId: string) => filesApi.update(projectId, fileId, { isMainFile: true }),
    onSuccess: invalidateFiles
  });

  const unwrapFolderMutation = useMutation({
    mutationFn: (path: string) => foldersApi.unwrap(projectId, path),
    onSuccess: invalidateFiles,
    onError: (err) => pushToast({ kind: "error", message: err instanceof Error ? err.message : "No se pudo extraer la carpeta." })
  });

  const deleteFile = useMutation({
    mutationFn: (fileId: string) => filesApi.remove(projectId, fileId),
    onSuccess: (_data, fileId) => {
      // También cierra los diffs abiertos de este fichero: sus versiones se
      // borran en cascada junto con él (ver schema.prisma), así que dejarían
      // de poder calcularse.
      closeTabsMatching((t) => t.fileId === fileId);
      void invalidateFiles();
    }
  });

  const deleteFolderMutation = useMutation({
    mutationFn: (path: string) => foldersApi.remove(projectId, path),
    onSuccess: (_data, path) => {
      closeTabsMatching((t) => {
        const f = visibleFiles.find((vf) => vf.id === t.fileId);
        return !!f && (f.path === path || f.path.startsWith(`${path}/`));
      });
      void invalidateFiles();
    }
  });

  function onRenameSubmit(newName: string) {
    if (!renameTarget) return;
    const parent = parentPathOf(renameTarget.path);
    const newPath = parent ? `${parent}/${newName}` : newName;
    if (renameTarget.kind === "file") {
      renameFile.mutate({ fileId: renameTarget.fileId!, path: newPath });
    } else {
      renameFolderMutation.mutate({ path: renameTarget.path, newPath });
    }
    setRenameTarget(null);
  }

  function onDeleteConfirm() {
    if (!deleteTarget) return;
    if (deleteTarget.kind === "file") {
      deleteFile.mutate(deleteTarget.fileId!);
    } else {
      deleteFolderMutation.mutate(deleteTarget.path);
    }
    setDeleteTarget(null);
  }

  function onUnwrapConfirm() {
    if (!unwrapTarget) return;
    unwrapFolderMutation.mutate(unwrapTarget.path);
    setUnwrapTarget(null);
  }

  /** Compilaciones del proyecto en cola o en curso que se conocen: lo que detiene «Cancelar». */
  const activeJobsRef = useRef(new Set<string>());
  /** Las ya cerradas: un aviso o una respuesta que llegue tarde no las reactiva. */
  const finishedJobsRef = useRef(new Set<string>());
  /** true mientras se pide una compilación y aún no se conoce su id. */
  const startPendingRef = useRef(false);
  /** Se ha pulsado «Cancelar» antes de conocer ese id. */
  const cancelStartRef = useRef(false);

  function stopIndicator() {
    setCompiling(false);
    setCancelling(false);
  }

  function trackJob(jobId: string) {
    if (finishedJobsRef.current.has(jobId)) return;
    activeJobsRef.current.add(jobId);
    setCompiling(true);
  }

  function finishJob(jobId: string) {
    finishedJobsRef.current.add(jobId);
    activeJobsRef.current.delete(jobId);
    if (activeJobsRef.current.size === 0 && !startPendingRef.current) stopIndicator();
  }

  /** Resultado de una compilación, llegue por el canal de estado o al consultarlo. */
  const handleJobEnd = (job: CompileJob) => {
    if (finishedJobsRef.current.has(job.id)) return;
    finishJob(job.id);
    if (job.status === "cancelled") {
      pushToast({ kind: "info", message: "Compilación cancelada." });
      return;
    }
    setCompileJob(job);
    if (job.status === "success") {
      void compileApi.pdfBlob(projectId, job.id).then(setPdfBlob);
    } else {
      // Notificación clara e inmediata de que la compilación ha fallado
      // — el registro (bajo el PDF) queda ahí para quien lo abra, pero no
      // todo el mundo se fija en la insignia del botón de consola.
      const errorCount = job.log.filter((e) => e.severity === "error").length;
      pushToast({
        kind: "error",
        message: errorCount > 0 ? `La compilación ha fallado: ${errorCount} error${errorCount === 1 ? "" : "es"}.` : "La compilación ha fallado.",
        actionLabel: "Ver registro",
        onAction: () => setShowLog(true)
      });
    }
  };

  const cancelJob = async (jobId: string) => {
    try {
      // La respuesta basta, sin esperar al canal de estado, que puede estar cortado.
      handleJobEnd(await compileApi.cancel(projectId, jobId));
    } catch (err) {
      setCancelling(false);
      pushToast({ kind: "error", message: err instanceof Error ? `No se pudo cancelar: ${err.message}` : "No se pudo cancelar." });
    }
  };

  const startCompile = useMutation({
    // `automatic`: la lanzada sola al entrar en el proyecto.
    mutationFn: async (options: { fromScratch?: boolean; automatic?: boolean } | void) => {
      // Fuerza el guardado de lo tecleado: el compilador lee el Y.Doc
      // persistido, que el servidor de colaboración escribe con retraso.
      await flushCollabDocs();
      if (cancelStartRef.current) return null;
      return compileApi.start(projectId, { fromScratch: options?.fromScratch });
    },
    onMutate: () => {
      startPendingRef.current = true;
      cancelStartRef.current = false;
      setCancelling(false);
      setCompiling(true);
    },
    onError: (err) => {
      startPendingRef.current = false;
      if (activeJobsRef.current.size === 0) stopIndicator();
      pushToast({ kind: "error", message: err instanceof Error ? err.message : "No se pudo compilar." });
    },
    onSuccess: (response, options) => {
      startPendingRef.current = false;
      // Cancelada antes de llegar a pedirse.
      if (!response) {
        if (activeJobsRef.current.size === 0) stopIndicator();
        return;
      }
      const { jobId, job } = response;
      // Sin cambios: no hay compilación, llega directamente la que ya existía.
      if (job) {
        handleJobEnd(job); // no hace nada si ya se está mostrando
        if (activeJobsRef.current.size === 0) stopIndicator();
        if (!options?.automatic) pushToast({ kind: "info", message: "No hay cambios desde la última compilación." });
        return;
      }
      if (finishedJobsRef.current.has(jobId)) {
        if (activeJobsRef.current.size === 0) stopIndicator();
        return;
      }
      // No se vacía el PDF: se conserva el anterior (y su posición de scroll)
      // hasta que llegue el nuevo.
      setCompileJob(null);
      trackJob(jobId);
      if (cancelStartRef.current) void cancelJob(jobId);
    }
  });

  const handleCancelCompile = () => {
    setCancelling(true);
    // Si la petición sigue en vuelo, onSuccess cancela el job en cuanto sepa su id.
    cancelStartRef.current = startPendingRef.current;
    const jobIds = [...activeJobsRef.current];
    if (jobIds.length === 0 && !startPendingRef.current) stopIndicator();
    else jobIds.forEach((jobId) => void cancelJob(jobId));
  };

  // Suscripción al canal de estado de compilación mientras la página está montada.
  useEffect(() => {
    const unsubscribe = subscribeToCompileStatus(projectId, (event) => {
      if (event.type === "compile:queued" || event.type === "compile:started") {
        trackJob(event.jobId);
        return;
      }
      handleJobEnd(event.job);
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trackJob y handleJobEnd solo dependen de projectId, refs y setters de estado
  }, [projectId]);

  // Red de seguridad: si se pierde el aviso final (p.ej. corte del websocket)
  // el botón no se queda para siempre en «Cancelar».
  useEffect(() => {
    if (!compiling) return;
    const timer = window.setInterval(() => {
      activeJobsRef.current.forEach((jobId) => {
        compileApi.status(projectId, jobId).then(
          (job) => {
            if (job.status !== "queued" && job.status !== "running") handleJobEnd(job);
          },
          () => undefined // se reintenta en la siguiente vuelta
        );
      });
    }, COMPILE_CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleJobEnd solo depende de projectId, refs y setters de estado
  }, [compiling, projectId]);

  // Errores de la última compilación que caen en el fichero abierto. latexmk
  // informa rutas relativas al proyecto (a veces con "./"), así que se compara
  // normalizando y admitiendo que una ruta sea sufijo de la otra.
  const errorLines = useMemo(() => {
    if (!compileJob || !selectedFile) return undefined;
    return compileJob.log
      .filter((e) => e.severity === "error" && e.file && e.line && logPathMatches(e.file, selectedFile.path))
      .map((e) => ({ line: e.line!, message: e.message }));
  }, [compileJob, selectedFile]);

  const mainFile = useMemo(() => visibleFiles.find((f) => f.isMainFile), [visibleFiles]);

  // Compila automáticamente en cuanto se entra al proyecto (una sola vez por
  // visita) para que la vista previa no empiece en blanco — solo si se puede
  // editar: compilar requiere rol de editor en el backend (los viewers verán
  // el PDF de la última compilación que haga otra persona).
  useEffect(() => {
    if (autoCompiledRef.current || !mainFile || readOnly) return;
    autoCompiledRef.current = true;
    startCompile.mutate({ automatic: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startCompile.mutate es estable entre renders; el guard autoCompiledRef evita relanzarlo
  }, [mainFile, readOnly]);

  // Ctrl/Cmd+S recompila en vez de disparar el "Guardar página" nativo del
  // navegador (los cambios ya se guardan solos vía Yjs). Captura en fase de
  // captura a nivel de documento para ganarle al navegador y a cualquier
  // atajo interno de CodeMirror. Usamos refs porque un listener registrado
  // una sola vez no debe reconstruirse en cada render.
  const startCompileRef = useRef(startCompile);
  startCompileRef.current = startCompile;
  const canCompileRef = useRef(false);
  canCompileRef.current = Boolean(mainFile) && !readOnly;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      event.stopPropagation();
      const compile = startCompileRef.current;
      if (!canCompileRef.current || compile.isPending) return;
      compile.mutate();
    }
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  // Sincronización código→PDF: Ctrl/Cmd + doble clic en el editor.
  // (const/arrow, no `function`: así conservan el estrechamiento de tipo de
  // `projectId` a `string` hecho por el `if (!projectId) return null;` de
  // arriba — con una función declarada TS lo trata como potencialmente
  // invocable antes de esa comprobación y lo pierde.)
  const handleForwardSync = async (filePath: string, line: number, column: number) => {
    if (!compileJob || compileJob.status !== "success") return;
    const result = await compileApi.synctexForward(projectId, compileJob.id, { file: filePath, line, column });
    if (result.found) pdfPreviewRef.current?.scrollToPosition(result.page, result.y);
  };

  // Sincronización PDF→código: Ctrl/Cmd + doble clic en una página del PDF.
  // El resultado trae la ruta del fichero (no el id) — se resuelve contra los
  // ficheros ya cargados del proyecto.
  const handleBackwardSync = async (page: number, x: number, y: number) => {
    if (!compileJob || compileJob.status !== "success") return;
    const result = await compileApi.synctexBackward(projectId, compileJob.id, { page, x, y });
    if (!result.found) return;

    const normalized = result.file.replace(/^\.\//, "");
    const targetFile = visibleFiles.find((f) => f.path === normalized);
    if (!targetFile) return;

    if (targetFile.id === selectedFileId) {
      editorRef.current?.scrollToLine(result.line);
    } else {
      setPendingScroll({ fileId: targetFile.id, line: result.line });
      openFileInTab(targetFile.id);
    }
  };

  // Clic en una entrada del registro de compilación: abre el fichero y salta a
  // la línea del error (mismo mecanismo diferido que PDF→código).
  const handleLogEntryClick = (entry: CompileLogEntry) => {
    if (!entry.file || !entry.line) return;
    const target = visibleFiles.find((f) => logPathMatches(entry.file!, f.path));
    if (!target) return;
    if (target.id === selectedFileId && activeTab?.kind === "file") {
      editorRef.current?.scrollToLine(entry.line);
    } else {
      setPendingScroll({ fileId: target.id, line: entry.line });
      openFileInTab(target.id);
    }
  };

  // Scroll sincronizado código ↔ PDF (opcional, ver "Scroll sincronizado" en la
  // barra bajo el editor). Cada lado traduce su posición con SyncTeX y mueve
  // al otro con desplazamiento suave (lib/smooth-scroll.ts). Mover un lado por código dispara también su propio
  // evento de scroll: se ignora durante una ventana corta (`ignore*Until`) para
  // no entrar en bucle. `seq` descarta respuestas de SyncTeX que llegan tarde.
  // Cada fotograma de la animación renueva la ventana; al terminar quedan estos ms de margen.
  const IGNORE_SCROLL_MS = 150;
  const ignoreEditorScrollUntil = useRef(0);
  const ignorePdfScrollUntil = useRef(0);
  const scrollSyncTimer = useRef<number | undefined>(undefined);
  const scrollSyncSeq = useRef(0);
  const canSyncScroll = syncScroll && compileJob?.status === "success" && !!selectedFile;
  useEffect(() => () => window.clearTimeout(scrollSyncTimer.current), []);

  const handleEditorScrollLine = (line: number) => {
    recordEditorLine(line);
    if (!canSyncScroll || !compileJob || !selectedFile || Date.now() < ignoreEditorScrollUntil.current) return;
    window.clearTimeout(scrollSyncTimer.current);
    const seq = ++scrollSyncSeq.current;
    scrollSyncTimer.current = window.setTimeout(async () => {
      try {
        const result = await compileApi.synctexForward(projectId, compileJob.id, { file: selectedFile.path, line, column: 1 });
        if (seq !== scrollSyncSeq.current || !result.found) return;
        pdfPreviewRef.current?.scrollToPositionSilently(result.page, result.y, () => {
          ignorePdfScrollUntil.current = Date.now() + IGNORE_SCROLL_MS;
        });
      } catch {
        // sin SyncTeX para este punto: el PDF se queda donde está
      }
    }, 120);
  };

  const handlePdfScrollPosition = (page: number, x: number, y: number) => {
    if (!canSyncScroll || !compileJob || !selectedFile || Date.now() < ignorePdfScrollUntil.current) return;
    window.clearTimeout(scrollSyncTimer.current);
    const seq = ++scrollSyncSeq.current;
    scrollSyncTimer.current = window.setTimeout(async () => {
      try {
        const result = await compileApi.synctexBackward(projectId, compileJob.id, { page, x, y });
        if (seq !== scrollSyncSeq.current || !result.found || !logPathMatches(result.file, selectedFile.path)) return;
        editorRef.current?.scrollLineToTop(result.line, () => {
          ignoreEditorScrollUntil.current = Date.now() + IGNORE_SCROLL_MS;
        });
      } catch {
        // idem
      }
    }, 120);
  };

  // Botón flotante "Comentar" tras seleccionar texto en el editor: abre (o
  // cambia a) el panel de Comentarios con el formulario ya listo para ese rango.
  function handleRequestComment(from: number, to: number) {
    setPendingCommentDraft({ from, to });
    setActivePanel("comments");
  }

  // Clic sobre el punto de una línea con comentarios en el margen del editor.
  function handleCommentGutterClick() {
    setActivePanel("comments");
  }

  // Completa un salto pendiente en cuanto el editor del fichero de destino
  // tiene su contenido sincronizado (ver handleBackwardSync).
  useEffect(() => {
    const synced = syncedFileIdRef.current;
    if (!pendingScroll || pendingScroll.fileId !== synced || selectedFileId !== synced) return;
    editorRef.current?.scrollToLine(pendingScroll.line);
    setPendingScroll(null);
  }, [syncedFileId, selectedFileId, pendingScroll]);

  // Presencia a nivel de proyecto: quién está conectado y en qué fichero/línea.
  const presenceLocation = useMemo(() => {
    if (!selectedFileId || activeTab?.kind !== "file") return null;
    const line = isTextFile && cursorLine?.fileId === selectedFileId ? cursorLine.line : undefined;
    return { fileId: selectedFileId, filePath: selectedFile?.path ?? "", line };
  }, [selectedFileId, activeTab?.kind, isTextFile, cursorLine, selectedFile?.path]);
  const onlineUsers = useProjectPresence(projectId, currentUser, presenceLocation);

  /** Clic en un colaborador conectado: abre el fichero en el que está y salta a su línea. */
  function goToCollaborator(user: PresenceUser) {
    const location = user.location;
    if (!location) return;
    const target = visibleFiles.find((f) => f.id === location.fileId);
    if (!target) {
      pushToast({ kind: "error", message: `${user.name} está en un fichero que ya no existe.` });
      return;
    }
    if (target.id === selectedFileId && activeTab?.kind === "file") {
      if (location.line) editorRef.current?.scrollToLine(location.line);
      return;
    }
    if (location.line) setPendingScroll({ fileId: target.id, line: location.line });
    openFileInTab(target.id);
  }

  function saveBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const handleDownloadFile = async (file: ProjectFile) => {
    try {
      await flushCollabDocs(); // el servidor lee el Y.Doc persistido (con debounce): se fuerza el guardado de lo recién tecleado
      saveBlob(await filesApi.download(projectId, file.id), file.path.split("/").pop() || file.path);
    } catch (err) {
      pushToast({ kind: "error", message: err instanceof Error ? `No se pudo descargar el fichero: ${err.message}` : "No se pudo descargar el fichero." });
    }
  };

  const handleDownloadProject = async () => {
    try {
      await flushCollabDocs();
      saveBlob(await projectsApi.downloadZip(projectId), `${project?.name ?? "proyecto"}.zip`);
    } catch (err) {
      pushToast({ kind: "error", message: err instanceof Error ? `No se pudo descargar el proyecto: ${err.message}` : "No se pudo descargar el proyecto." });
    }
  };

  // Cierra el menú "⋮" del panel de Ficheros al hacer clic fuera.
  useEffect(() => {
    if (!fileTreeMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (!(e.target as HTMLElement).closest(".file-tree-menu")) setFileTreeMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [fileTreeMenuOpen]);

  // Mientras compila, el botón de compilar sirve para cancelar (salvo a quien solo lee).
  const canCancelCompile = compiling && !readOnly;
  const logErrorCount = compileJob?.log.filter((e) => e.severity === "error").length ?? 0;

  return (
    <div className="editor-layout">
      <header className="editor-header">
        <Link to="/" className="editor-home" title="Volver a Proyectos" aria-label="Volver a Proyectos">
          <LogoMark />
        </Link>
        {editingProjectName ? (
          <input
            ref={projectNameInputRef}
            className="project-title-input"
            value={projectNameDraft}
            onChange={(e) => setProjectNameDraft(e.target.value)}
            onBlur={submitProjectNameEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitProjectNameEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setEditingProjectName(false);
              }
            }}
          />
        ) : (
          <h1>
            {canRenameProject ? (
              <button type="button" className="project-title-editable" onClick={startEditingProjectName} title="Cambiar el nombre del proyecto">
                {project?.name}
              </button>
            ) : (
              project?.name
            )}
          </h1>
        )}
        {isTextFile && (
          <span className={`sync-status sync-status-${syncStatus}`} role="status">
            {SYNC_LABEL[syncStatus]}
          </span>
        )}
        <div className="editor-actions">
          <OnlineUsers
            users={onlineUsers}
            pathForFile={(fileId) => visibleFiles.find((f) => f.id === fileId)?.path}
            onSelect={goToCollaborator}
          />
          <ThemeToggle />
          <div className="compile-split">
            <button
              type="button"
              className={`${canCancelCompile ? "danger-button" : "primary-button"} compile-button`}
              onClick={(event) => {
                // El segundo clic de un doble clic cancelaría lo que acaba de lanzar el primero.
                if (event.detail > 1) return;
                if (canCancelCompile) handleCancelCompile();
                else startCompile.mutate();
              }}
              disabled={readOnly || (compiling ? cancelling : !mainFile)}
            >
              {canCancelCompile && !cancelling ? (
                <>
                  <StopIcon width={14} height={14} />
                  Cancelar compilación
                </>
              ) : compiling ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  {cancelling ? "Cancelando…" : "Compilando…"}
                </>
              ) : (
                <>
                  <PlayIcon width={14} height={14} />
                  Recompilar
                  <kbd aria-hidden="true">{COMPILE_SHORTCUT}</kbd>
                </>
              )}
            </button>
            {!readOnly && (
              <CompileMenu
                className={canCancelCompile ? "danger-button" : "primary-button"}
                disabled={compiling || !mainFile}
                onCompileFromScratch={() => startCompile.mutate({ fromScratch: true })}
              />
            )}
          </div>
        </div>
      </header>

      <div className="editor-workspace" ref={workspaceRef}>
        <IconRail active={activePanel} onSelect={setActivePanel} onOpenSettings={() => setShowSettings(true)} />

        {activePanel === "files" && (
          <>
            <aside className="side-panel" style={{ width: sidePanelWidth }}>
              <div className="side-panel-body">
              <div className="file-tree-header">
                <h3>Ficheros</h3>
                <div className="file-tree-header-actions">
                  {!readOnly && (
                    <>
                      <button
                        className="panel-action-button panel-action-button-icon"
                        onClick={() => setShowNewFolderDialog(true)}
                        title="Nueva carpeta"
                        aria-label="Nueva carpeta"
                      >
                        <NewFolderIcon width={14} height={14} />
                      </button>
                      <button
                        className="panel-action-button panel-action-button-icon"
                        onClick={() => setShowNewFileDialog(true)}
                        title="Nuevo fichero"
                        aria-label="Nuevo fichero"
                      >
                        <AddIcon width={14} height={14} />
                      </button>
                    </>
                  )}
                  <div className="file-tree-menu">
                    <button
                      className="panel-action-button panel-action-button-icon"
                      onClick={() => setFileTreeMenuOpen((v) => !v)}
                      title="Más opciones"
                      aria-label="Más opciones del panel de ficheros"
                    >
                      <MoreIcon width={14} height={14} />
                    </button>
                    {fileTreeMenuOpen && (
                      <div className="file-tree-menu-dropdown">
                        <label className="file-tree-menu-item">
                          <input
                            type="checkbox"
                            checked={showHiddenFiles}
                            onChange={(e) => setShowHiddenFiles(e.target.checked)}
                          />
                          Mostrar ficheros ocultos
                        </label>
                        <button
                          className="file-tree-menu-item"
                          onClick={() => {
                            setFileTreeMenuOpen(false);
                            void handleDownloadProject();
                          }}
                        >
                          <DownloadArrowIcon width={14} height={14} />
                          Descargar proyecto (.zip)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <FileTreeView
                files={files ?? []}
                selectedFileId={selectedFileId}
                onSelectFile={openFileInTab}
                onUploadFiles={onUploadFiles}
                onRequestRename={setRenameTarget}
                onRequestDelete={setDeleteTarget}
                onSetMainFile={(fileId) => setMainFile.mutate(fileId)}
                onRequestUnwrap={setUnwrapTarget}
                onDownloadFile={handleDownloadFile}
                showHiddenFiles={showHiddenFiles}
                readOnly={readOnly}
              />
              </div>
              {activeTab?.kind === "file" && isTextFile && selectedFileId && (
                <OutlinePanel
                  key={selectedFileId}
                  editorRef={editorRef}
                  onGoToLine={(line) => editorRef.current?.scrollToLine(line)}
                />
              )}
            </aside>
            <ResizeHandle onDrag={(dx) => setSidePanelWidth((w) => clamp(w + dx, MIN_SIDE_PANEL, getMaxSidePanelWidth()))} />
          </>
        )}

        {activePanel === "comments" && selectedFileId && (
          <>
            <aside className="side-panel" style={{ width: sidePanelWidth }}>
              <div className="side-panel-body">
              <CommentsPanel
                projectId={projectId}
                fileId={selectedFileId}
                currentUserId={currentUser.id}
                editorRef={editorRef}
                externalDraft={pendingCommentDraft}
                onExternalDraftConsumed={() => setPendingCommentDraft(null)}
              />
              </div>
            </aside>
            <ResizeHandle onDrag={(dx) => setSidePanelWidth((w) => clamp(w + dx, MIN_SIDE_PANEL, getMaxSidePanelWidth()))} />
          </>
        )}

        {activePanel === "history" && selectedFileId && (
          <>
            <aside className="side-panel" style={{ width: sidePanelWidth }}>
              <div className="side-panel-body">
              <VersionsPanel
                projectId={projectId}
                fileId={selectedFileId}
                onOpenDiff={({ fileId, from, to }) => openDiffTab(fileId, from, to, versionLabel(from), versionLabel(to))}
              />
              </div>
            </aside>
            <ResizeHandle onDrag={(dx) => setSidePanelWidth((w) => clamp(w + dx, MIN_SIDE_PANEL, getMaxSidePanelWidth()))} />
          </>
        )}

        {activePanel === "review" && selectedFileId && (
          <>
            <aside className="side-panel" style={{ width: sidePanelWidth }}>
              <div className="side-panel-body">
              <TrackedChangesPanel projectId={projectId} fileId={selectedFileId} editorRef={editorRef} />
              </div>
            </aside>
            <ResizeHandle onDrag={(dx) => setSidePanelWidth((w) => clamp(w + dx, MIN_SIDE_PANEL, getMaxSidePanelWidth()))} />
          </>
        )}

        <main className={trackChangesEnabled ? "editor-column review-mode" : "editor-column"} style={{ width: editorWidth }}>
          <EditorTabs
            tabs={tabDescriptors}
            activeTabId={activeTabId}
            onSelect={setActiveTabId}
            onClose={closeTab}
            onCloseOthers={closeOtherTabs}
            onCloseToRight={closeTabsToRight}
            onCloseToLeft={closeTabsToLeft}
            onCloseAll={closeAllTabs}
          />
          {activeTab?.kind === "file" && isTextFile && (
            <EditorToolbar
              editorRef={editorRef}
              disabled={readOnly || !selectedFileId}
              trackChangesEnabled={trackChangesEnabled}
              onTrackChangesChange={setTrackChangesEnabled}
            />
          )}
          {activeTab?.kind === "file" && isTextFile && (
            <CollaborativeEditor
              key={selectedFileId}
              ref={editorRef}
              projectId={projectId}
              fileId={selectedFileId!}
              filePath={selectedFile?.path ?? ""}
              userId={currentUser.id}
              userName={currentUser.name}
              readOnly={readOnly}
              lineWrap={lineWrap}
              comments={fileComments}
              trackChangesEnabled={trackChangesEnabled}
              trackedChanges={fileTrackedChanges}
              errorLines={errorLines}
              onScrollLine={handleEditorScrollLine}
              onSyncStatusChange={setSyncStatus}
              onCursorLine={(line) => setCursorLine({ fileId: selectedFileId!, line })}
              onSyncedChange={(synced) => handleEditorSyncedChange(synced ? selectedFileId : null)}
              onForwardSync={handleForwardSync}
              onCommentGutterClick={handleCommentGutterClick}
              onRequestComment={handleRequestComment}
            />
          )}
          {activeTab?.kind === "file" && !isTextFile && selectedFile && <FileViewer projectId={projectId} file={selectedFile} />}
          {activeTab?.kind === "diff" && (
            <VersionDiffView
              fromVersionId={activeTab.fromVersionId}
              toVersionId={activeTab.toVersionId}
              fromLabel={activeTab.fromLabel}
              toLabel={activeTab.toLabel}
            />
          )}
          {activeTab?.kind === "file" && isTextFile ? (
            <EditorStatusBar
              lineWrap={lineWrap}
              onToggleLineWrap={() => setLineWrap((w) => !w)}
              syncScroll={syncScroll}
              onToggleSyncScroll={() => setSyncScroll((v) => !v)}
              onOpenWordCount={() => setShowWordCount(true)}
              wordCountDisabled={!mainFile}
            />
          ) : (
            <div className="panel-footer-bar" />
          )}
        </main>

        <ResizeHandle onDrag={(dx) => setEditorWidth((w) => clamp(w + dx, MIN_EDITOR_WIDTH, getMaxEditorWidth()))} />

        <section className="preview-column">
          <PdfPreview
            ref={pdfPreviewRef}
            blob={pdfBlob}
            compiling={compiling}
            downloadFileName={mainFile?.path.split("/").pop()?.replace(/\.tex$/i, ".pdf") ?? "documento.pdf"}
            onBackwardSync={handleBackwardSync}
            onScrollPosition={canSyncScroll ? handlePdfScrollPosition : undefined}
            initialView={initialView}
            onViewChange={queueViewState}
          />
          {compileJob && showLog && <CompileLogPanel log={compileJob.log} onSelect={handleLogEntryClick} />}
          <div className="panel-footer-bar">
            <button
              className={showLog ? "footer-toggle-button active" : "footer-toggle-button"}
              onClick={() => setShowLog((v) => !v)}
              disabled={!compileJob}
              title={showLog ? "Ocultar registro de compilación" : "Mostrar registro de compilación"}
            >
              <TerminalIcon width={14} height={14} />
              Consola
              {!showLog && logErrorCount > 0 && <span className="pdf-toolbar-badge">{logErrorCount}</span>}
            </button>
          </div>
        </section>
      </div>

      {showSettings && project && (
        <ProjectSettingsModal
          projectId={projectId}
          projectName={project.name}
          compileEngine={project.compileEngine}
          myRole={myRole}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showWordCount && (
        <WordCountModal
          projectId={projectId}
          mainFileId={mainFile?.id}
          onClose={() => setShowWordCount(false)}
        />
      )}

      {showNewFileDialog && (
        <PromptDialog
          title="Nuevo fichero"
          label="Ruta del nuevo fichero"
          placeholder="secciones/intro.tex"
          confirmLabel="Crear"
          onSubmit={onNewFileSubmit}
          onCancel={() => setShowNewFileDialog(false)}
        />
      )}

      {showNewFolderDialog && (
        <PromptDialog
          title="Nueva carpeta"
          label="Ruta de la nueva carpeta"
          placeholder="secciones"
          confirmLabel="Crear"
          onSubmit={onNewFolderSubmit}
          onCancel={() => setShowNewFolderDialog(false)}
        />
      )}

      {renameTarget && (
        <PromptDialog
          title={renameTarget.kind === "file" ? "Renombrar fichero" : "Renombrar carpeta"}
          label="Nuevo nombre"
          initialValue={renameTarget.currentName}
          confirmLabel="Renombrar"
          onSubmit={onRenameSubmit}
          onCancel={() => setRenameTarget(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.kind === "file" ? "Borrar fichero" : "Borrar carpeta"}
          message={
            deleteTarget.kind === "file"
              ? `¿Borrar "${deleteTarget.name}"? No se puede deshacer.`
              : `¿Borrar la carpeta "${deleteTarget.name}" y todo su contenido? No se puede deshacer.`
          }
          confirmLabel="Borrar"
          danger
          onConfirm={onDeleteConfirm}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {overwriteTarget && (
        <ConfirmDialog
          title="Sobrescribir ficheros"
          message={
            overwriteTarget.length === 1
              ? `Ya existe "${overwriteTarget[0]!.path}". ¿Quieres sobrescribirlo?`
              : `Ya existen estos ficheros: ${overwriteTarget.map((e) => `"${e.path}"`).join(", ")}. ¿Quieres sobrescribirlos?`
          }
          confirmLabel="Sobrescribir"
          danger
          onConfirm={onOverwriteConfirm}
          onCancel={() => setOverwriteTarget(null)}
        />
      )}

      {unwrapTarget && (
        <ConfirmDialog
          title="Extraer contenido de la carpeta"
          message={`El contenido de "${unwrapTarget.name}" pasará a la carpeta superior y "${unwrapTarget.name}" desaparecerá. No se borra ningún fichero.`}
          confirmLabel="Extraer"
          onConfirm={onUnwrapConfirm}
          onCancel={() => setUnwrapTarget(null)}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
