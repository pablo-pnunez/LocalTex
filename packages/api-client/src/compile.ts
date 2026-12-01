import type {
  CompileJob,
  CompileLogEntry,
  CompileRequest,
  CompileStartResponse,
  CompileWsEvent,
  SyncTexForwardResult,
  SyncTexBackwardResult,
  WordCountJobResult
} from "@localtex/shared-types";
import { apiRequest, getAccessToken, getApiBaseUrl } from "./http.js";

export const compileApi = {
  start: (projectId: string, options: CompileRequest = {}): Promise<CompileStartResponse> =>
    apiRequest(`/projects/${projectId}/compile`, { method: "POST", body: options }),
  /** Detiene una compilación en cola o en curso; si ya había terminado, devuelve su estado sin cambiarlo. */
  cancel: (projectId: string, jobId: string): Promise<CompileJob> =>
    apiRequest(`/projects/${projectId}/compile/${jobId}/cancel`, { method: "POST" }),
  wordCount: (projectId: string, mainFileId?: string): Promise<WordCountJobResult> =>
    apiRequest(`/projects/${projectId}/wordcount`, { method: "POST", body: { mainFileId } }),
  status: (projectId: string, jobId: string): Promise<CompileJob> =>
    apiRequest(`/projects/${projectId}/compile/${jobId}`),
  log: (projectId: string, jobId: string): Promise<CompileLogEntry[]> =>
    apiRequest(`/projects/${projectId}/compile/${jobId}/log`),
  pdfBlob: (projectId: string, jobId: string): Promise<Blob> =>
    apiRequest(`/projects/${projectId}/compile/${jobId}/pdf`),
  /** Código → PDF: dada una línea del editor, dónde aparece en el PDF compilado. */
  synctexForward: (
    projectId: string,
    jobId: string,
    params: { file: string; line: number; column?: number }
  ): Promise<{ found: false } | SyncTexForwardResult> =>
    apiRequest(
      `/projects/${projectId}/compile/${jobId}/synctex/forward?file=${encodeURIComponent(params.file)}&line=${params.line}&column=${params.column ?? 0}`
    ),
  /** PDF → código: dado un punto (página+coords en puntos) del PDF, a qué fichero/línea corresponde. */
  synctexBackward: (
    projectId: string,
    jobId: string,
    params: { page: number; x: number; y: number }
  ): Promise<{ found: false } | SyncTexBackwardResult> =>
    apiRequest(`/projects/${projectId}/compile/${jobId}/synctex/backward?page=${params.page}&x=${params.x}&y=${params.y}`)
};

/**
 * Abre el WS de estado de compilación para un proyecto. Devuelve una función
 * de limpieza. El token va en el query string porque los navegadores no
 * permiten cabeceras custom en el handshake de WebSocket.
 */
export function subscribeToCompileStatus(projectId: string, onEvent: (event: CompileWsEvent) => void): () => void {
  const wsBase = getApiBaseUrl().replace(/^http/, "ws");
  const token = getAccessToken() ?? "";
  const socket = new WebSocket(`${wsBase}/ws/projects/${projectId}?token=${encodeURIComponent(token)}`);

  socket.addEventListener("message", (evt) => {
    try {
      onEvent(JSON.parse(evt.data as string) as CompileWsEvent);
    } catch {
      // mensaje no-JSON inesperado, se ignora
    }
  });

  return () => socket.close();
}
