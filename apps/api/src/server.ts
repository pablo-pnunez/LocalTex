import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import { ZodError } from "zod";
import { AppError } from "./errors.js";
import { env } from "./env.js";
import { allowedOrigins } from "./plugins/cors-origins.js";
import { healthRoutes } from "./modules/health/routes.js";
import { authRoutes } from "./modules/auth/routes.js";
import { projectRoutes } from "./modules/projects/routes.js";
import { fileRoutes } from "./modules/files/routes.js";
import { compileRoutes } from "./modules/compile/routes.js";
import { compileStatusWsRoutes } from "./modules/compile/ws.js";
import { commentRoutes } from "./modules/comments/routes.js";
import { trackedChangeRoutes } from "./modules/tracked-changes/routes.js";
import { versionRoutes } from "./modules/versions/routes.js";
import { templateRoutes } from "./modules/templates/routes.js";
import { viewStateRoutes } from "./modules/view-state/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { quotaRoutes } from "./modules/quotas/routes.js";

export async function buildServer() {
  const app = Fastify({
    logger: true,
    // Se confía en los TRUST_PROXY saltos más cercanos (0 = en ninguno).
    trustProxy: (_address: string, hop: number) => hop < env.TRUST_PROXY
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: "Datos de entrada inválidos", details: err.flatten() });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.message });
    }
    // Errores propios de Fastify (body JSON mal formado/vacío, payload
    // demasiado grande, etc.) ya traen un statusCode 4xx correcto — sin este
    // check se devolvían todos como 500 genérico, ocultando el motivo real.
    const fastifyErr = err as { statusCode?: number; message: string };
    if (typeof fastifyErr.statusCode === "number" && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      return reply.status(fastifyErr.statusCode).send({ error: fastifyErr.message });
    }
    req.log.error(err);
    return reply.status(500).send({ error: "Error interno del servidor" });
  });

  // Lista cerrada: reflejar cualquier origen dejaría a otra web leer respuestas
  // pedidas con la cookie de sesión.
  await app.register(cors, { origin: allowedOrigins(env.WEB_URL, env.CORS_ORIGINS), credentials: true });
  await app.register(cookie);
  // Límite generoso pero explícito: por defecto @fastify/multipart no limita
  // el tamaño de fichero, lo que en un self-host expuesto sería un vector de
  // abuso trivial (subir ficheros/zips arbitrariamente grandes).
  await app.register(multipart, { limits: { fileSize: 100 * 1024 * 1024 } });
  await app.register(websocket);

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(projectRoutes);
  await app.register(fileRoutes);
  await app.register(compileRoutes);
  await app.register(compileStatusWsRoutes);
  await app.register(commentRoutes);
  await app.register(trackedChangeRoutes);
  await app.register(versionRoutes);
  await app.register(templateRoutes);
  await app.register(viewStateRoutes);
  await app.register(adminRoutes);
  await app.register(quotaRoutes);

  return app;
}
