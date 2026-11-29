import type { Hocuspocus } from "@hocuspocus/server";
import { prisma } from "@localtex/db";

const SWEEP_INTERVAL_MS = 5000;

/**
 * La autenticación solo se comprueba al conectar, y las cuentas se desactivan
 * desde apps/api (otro proceso). Este barrido corta las conexiones ya abiertas
 * de usuarios desactivados; al reconectar, onAuthenticate las rechaza.
 */
export function startDisabledUserSweep(server: Hocuspocus): void {
  async function sweep() {
    const connections = [...server.documents.values()].flatMap((document) => document.getConnections());
    const userIds = [...new Set(connections.map((c) => c.context?.userId as string | undefined))].filter(
      (id): id is string => Boolean(id)
    );
    if (userIds.length === 0) return;

    const disabled = await prisma.user.findMany({
      where: { id: { in: userIds }, disabledAt: { not: null } },
      select: { id: true }
    });
    const disabledIds = new Set(disabled.map((u) => u.id));
    for (const connection of connections) {
      if (disabledIds.has(connection.context?.userId)) connection.webSocket.close(4403, "Forbidden");
    }
  }

  setInterval(() => {
    sweep().catch((err) => console.error("[collab] fallo al revisar usuarios desactivados", err));
  }, SWEEP_INTERVAL_MS);
}
