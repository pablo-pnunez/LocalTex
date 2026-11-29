import type { FastifyReply, FastifyRequest } from "fastify";
import { verifyAccessToken } from "../modules/auth/tokens.js";

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
  }
}

/**
 * preHandler a usar en cualquier ruta protegida: `{ preHandler: authenticate }`.
 * Espera `Authorization: Bearer <accessToken>`. En fallo corta la petición
 * con 401 (no lanza, porque Fastify trataría eso como error 500 genérico).
 */
export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const header = request.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;

  if (!token) {
    await reply.status(401).send({ error: "No autenticado" });
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    request.userId = payload.sub;
  } catch {
    await reply.status(401).send({ error: "Token inválido o expirado" });
  }
}
