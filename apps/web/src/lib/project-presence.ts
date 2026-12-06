import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { presenceDocName } from "@localtex/shared-types";
import { getAccessToken, getCollabUrl } from "@localtex/api-client";
import { colorForUser } from "./awareness-colors.js";

const LOCATION_DEBOUNCE_MS = 250;

/** Dónde está trabajando un colaborador ahora mismo. */
export interface PresenceLocation {
  fileId: string;
  /** Ruta en el momento de reportarla — solo de respaldo: el receptor resuelve la actual por fileId. */
  filePath: string;
  /** Línea (1-based) del cursor; ausente si el fichero no es de texto o aún no hay cursor. */
  line?: number;
}

export interface PresenceUser {
  userId: string;
  name: string;
  color: string;
  location: PresenceLocation | null;
  /** true para el propio usuario (en esta u otra pestaña). */
  isSelf: boolean;
}

interface PresenceState {
  user?: { userId: string; name: string; color: string };
  location?: PresenceLocation | null;
  /** Marca de tiempo del último cambio de ubicación — con varias pestañas del mismo usuario, gana la más reciente. */
  at?: number;
}

/**
 * Presencia a nivel de PROYECTO: todos los colaboradores conectados, estén en
 * el fichero que estén, y en qué fichero/línea tienen el cursor. Viaja por la
 * awareness de un Y.Doc vacío propio del proyecto (ver presenceDocName), así
 * que la desconexión de un colaborador se refleja sola (timeout de awareness).
 */
export function useProjectPresence(
  projectId: string,
  user: { id: string; name: string },
  location: PresenceLocation | null
): PresenceUser[] {
  const [users, setUsers] = useState<PresenceUser[]>([]);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: getCollabUrl(),
      name: presenceDocName(projectId),
      document: ydoc,
      token: getAccessToken() ?? "",
      // Igual que en CollaborativeEditor: cada pestaña con su propia identidad.
      broadcast: false
    });
    providerRef.current = provider;
    provider.awareness?.setLocalState({
      user: { userId: user.id, name: user.name, color: colorForUser(user.id) },
      location: locationRef.current,
      at: Date.now()
    } satisfies PresenceState);

    const emit = () => {
      const byUser = new Map<string, PresenceUser & { at: number }>();
      provider.awareness?.getStates().forEach((raw) => {
        const state = raw as PresenceState;
        if (!state.user) return;
        const at = state.at ?? 0;
        const prev = byUser.get(state.user.userId);
        if (prev && prev.at >= at) return;
        byUser.set(state.user.userId, {
          ...state.user,
          location: state.location ?? null,
          isSelf: state.user.userId === user.id,
          at
        });
      });
      // Uno mismo primero; el resto en orden estable por nombre.
      const list = [...byUser.values()]
        .sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.name.localeCompare(b.name))
        .map(({ at: _at, ...u }) => u);
      setUsers(list);
    };
    provider.awareness?.on("change", emit);
    emit();

    return () => {
      provider.awareness?.off("change", emit);
      provider.destroy();
      ydoc.destroy();
      providerRef.current = null;
    };
  }, [projectId, user.id, user.name]);

  // Mover el cursor de línea en línea no debe mandar un mensaje por cada
  // pulsación: se agrupa en uno cada LOCATION_DEBOUNCE_MS.
  const { fileId, filePath, line } = location ?? {};
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const awareness = providerRef.current?.awareness;
      if (!awareness) return;
      awareness.setLocalState({
        ...(awareness.getLocalState() as PresenceState | null),
        location: fileId ? { fileId, filePath: filePath ?? "", line } : null,
        at: Date.now()
      } satisfies PresenceState);
    }, LOCATION_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [fileId, filePath, line]);

  return users;
}
