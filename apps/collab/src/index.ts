import { Server } from "@hocuspocus/server";
import jwt from "jsonwebtoken";
import { prisma } from "@localtex/db";
import { parseYjsDocName, PRESENCE_DOC_FILE_ID } from "@localtex/shared-types";
import { env } from "./env.js";
import { databaseExtension } from "./persistence.js";
import { startDisabledUserSweep } from "./disabled-users.js";

interface AccessTokenPayload {
  sub: string; // userId
}

const server = Server.configure({
  port: env.COLLAB_PORT,
  extensions: [databaseExtension],

  /**
   * documentName = "${projectId}:${fileId}" (ver yjsDocName en shared-types).
   * Verifica el JWT y que el usuario sea miembro activo de ESE proyecto
   * concreto — no basta con tener un token válido para cualquier documento.
   * Los viewers se conectan en modo solo-lectura (Hocuspocus rechaza sus
   * updates a nivel de protocolo, no solo de UI).
   */
  async onAuthenticate(data) {
    const { token, documentName, connection } = data;

    let userId: string;
    try {
      userId = (jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload).sub;
    } catch {
      throw new Error("Token inválido o expirado");
    }

    const parsed = parseYjsDocName(documentName);
    if (!parsed) throw new Error("Nombre de documento inválido");

    const membership = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: parsed.projectId, userId } },
      include: { user: { select: { disabledAt: true } } }
    });
    if (membership?.user.disabledAt) throw new Error("Cuenta desactivada");
    if (!membership || membership.status !== "active") {
      throw new Error("No tienes acceso a este proyecto");
    }

    // El documento de presencia solo transporta awareness (quién está y
    // dónde): nadie, ni siquiera un editor, puede escribir contenido en él.
    connection.readOnly = membership.role === "viewer" || parsed.fileId === PRESENCE_DOC_FILE_ID;

    return { userId, role: membership.role };
  },

  /**
   * El cliente pide "flush" justo antes de compilar: la compilación lee el
   * Y.Doc de Postgres, y el guardado normal va con debounce. Se guarda ya y
   * se responde "flushed" cuando termina.
   */
  async onStateless({ payload, document, connection }) {
    if (payload !== "flush") return;
    await server.storeDocumentHooks(
      document,
      {
        clientsCount: document.getConnectionsCount(),
        context: {},
        document,
        documentName: document.name,
        instance: server,
        requestHeaders: {},
        requestParameters: new URLSearchParams(),
        socketId: "server"
      },
      true
    );
    connection.sendStateless("flushed");
  },

  // Healthcheck HTTP plano para Docker Compose, respondido antes del upgrade a WebSocket.
  // Hocuspocus corta la cadena de hooks (y no aplica su respuesta 200 "OK" por
  // defecto) si el hook rechaza la promesa con un valor "falsy" — rechazar con
  // un Error real haría que Hocuspocus lo relanzase y tumbase el proceso.
  async onRequest(data) {
    if (data.request.url === "/health") {
      data.response.writeHead(200, { "Content-Type": "application/json" });
      data.response.end(JSON.stringify({ status: "ok" }));
      return Promise.reject();
    }
  }
});

server.listen();
startDisabledUserSweep(server);
