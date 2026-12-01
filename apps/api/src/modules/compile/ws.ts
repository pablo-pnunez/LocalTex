import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { prisma } from "@localtex/db";
import type { CompileWsEvent } from "@localtex/shared-types";
import { verifyAccessToken } from "../auth/tokens.js";
import { isActiveUser } from "../auth/active-user.js";
import { findActiveCompiles } from "./limits.js";

const subscribersByProject = new Map<string, Set<WebSocket>>();
const socketOwners = new WeakMap<WebSocket, string>();

/** Corta los canales abiertos de un usuario (al desactivar su cuenta). */
export function closeUserCompileSockets(userId: string): void {
  for (const sockets of subscribersByProject.values()) {
    for (const socket of sockets) {
      if (socketOwners.get(socket) === userId) socket.close(4001, "unauthorized");
    }
  }
}

export function broadcastCompileEvent(projectId: string, event: CompileWsEvent): void {
  const sockets = subscribersByProject.get(projectId);
  if (!sockets || sockets.size === 0) return;

  const payload = JSON.stringify(event);
  for (const socket of sockets) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}

/**
 * ws://api/ws/projects/:id?token=<accessToken> — notifica compile:queued/
 * started/success/error/cancelled y, al conectar, las compilaciones que ya
 * estén en marcha. Es un canal de solo-lectura (el cliente nunca envía
 * mensajes que el servidor interprete); no confundir con el WS de colaboración
 * Yjs, que vive en apps/collab y usa su propio protocolo binario.
 */
export async function compileStatusWsRoutes(app: FastifyInstance) {
  app.get<{ Params: { id: string }; Querystring: { token?: string } }>(
    "/ws/projects/:id",
    { websocket: true },
    async (socket, req) => {
      const projectId = req.params.id;

      let userId: string;
      try {
        if (!req.query.token) throw new Error("missing token");
        userId = verifyAccessToken(req.query.token).sub;
      } catch {
        socket.close(4001, "unauthorized");
        return;
      }

      const membership = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId } }
      });
      if (!membership || membership.status !== "active") {
        socket.close(4003, "forbidden");
        return;
      }

      // Última comprobación, justo antes de suscribir.
      if (!(await isActiveUser(userId))) {
        socket.close(4001, "unauthorized");
        return;
      }

      socketOwners.set(socket, userId);
      if (!subscribersByProject.has(projectId)) subscribersByProject.set(projectId, new Set());
      subscribersByProject.get(projectId)!.add(socket);

      socket.on("close", () => {
        subscribersByProject.get(projectId)?.delete(socket);
      });

      // Quien entra o recarga con una compilación en marcha debe poder verla y
      // cancelarla. Se consulta ya suscrito, para que ninguna quede entre medias.
      try {
        for (const job of await findActiveCompiles({ projectId })) {
          const type = job.status === "running" ? "compile:started" : "compile:queued";
          if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type, jobId: job.id } satisfies CompileWsEvent));
        }
      } catch (err) {
        req.log.error(err, "no se pudieron consultar las compilaciones en marcha");
      }
    }
  );
}
