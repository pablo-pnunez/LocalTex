import type { FastifyInstance } from "fastify";
import { prisma } from "@localtex/db";

export async function healthRoutes(app: FastifyInstance) {
  // Liveness: el proceso responde.
  app.get("/health", async () => ({ status: "ok" }));

  // Readiness: además, la base de datos es alcanzable. Usado por el
  // healthcheck de Docker Compose para no marcar "healthy" antes de tiempo.
  app.get("/health/ready", async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: "ready" };
    } catch (err) {
      app.log.error(err, "readiness check failed");
      return reply.status(503).send({ status: "not-ready" });
    }
  });
}
