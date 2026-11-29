import type { FastifyReply, FastifyRequest } from "fastify";
import { isActiveUser } from "../modules/auth/active-user.js";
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

  let userId: string;
  try {
    userId = verifyAccessToken(token).sub;
  } catch {
    await reply.status(401).send({ error: "Token inválido o expirado" });
    return;
  }

  // El token sigue siendo válido hasta que expira: hay que mirar la BD para
  // que desactivar una cuenta tenga efecto inmediato.
  if (!(await isActiveUser(userId))) {
    await reply.status(401).send({ error: "Cuenta desactivada o inexistente" });
    return;
  }
  request.userId = userId;
}
