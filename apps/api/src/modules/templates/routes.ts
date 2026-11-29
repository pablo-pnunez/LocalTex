import type { FastifyInstance } from "fastify";
import { authenticate } from "../../plugins/authenticate.js";
import * as templates from "./service.js";

export async function templateRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get("/templates", async () => templates.listTemplates());
  app.get("/templates/:id", async (req: any) => templates.getTemplate(req.params.id));
}
