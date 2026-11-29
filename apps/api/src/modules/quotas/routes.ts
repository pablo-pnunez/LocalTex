import type { FastifyInstance } from "fastify";
import { authenticate } from "../../plugins/authenticate.js";
import { getUserQuota } from "./service.js";

export async function quotaRoutes(app: FastifyInstance) {
  app.get("/quota", { preHandler: authenticate }, async (req) => getUserQuota(req.userId));
}
