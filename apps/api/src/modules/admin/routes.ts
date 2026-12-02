import type { FastifyInstance } from "fastify";
import { createUserRequestSchema, updateAdminUserRequestSchema, updateInstanceSettingsRequestSchema } from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireAdmin } from "../../plugins/require-admin.js";
import { getInstanceSettings, updateInstanceSettings } from "../settings/service.js";
import { createUser, deleteUser, exportUserZip, listUsers, updateUser } from "./service.js";

export async function adminRoutes(app: FastifyInstance) {
  // Hooks encapsulados: protegen todas las rutas de este plugin, y solo esas.
  app.addHook("preHandler", authenticate);
  app.addHook("preHandler", requireAdmin);

  app.get("/admin/users", async () => listUsers());

  app.post("/admin/users", async (req, reply) => {
    const user = await createUser(createUserRequestSchema.parse(req.body));
    return reply.status(201).send(user);
  });

  app.patch<{ Params: { userId: string } }>("/admin/users/:userId", async (req) => {
    return updateUser(req.params.userId, updateAdminUserRequestSchema.parse(req.body));
  });

  app.get<{ Params: { userId: string } }>("/admin/users/:userId/export-zip", async (req, reply) => {
    const zip = await exportUserZip(req.params.userId);
    reply.header("Content-Type", "application/zip");
    return reply.send(zip);
  });

  app.delete<{ Params: { userId: string } }>("/admin/users/:userId", async (req, reply) => {
    await deleteUser(req.params.userId);
    return reply.status(204).send();
  });

  app.get("/admin/settings", async () => getInstanceSettings());

  app.patch("/admin/settings", async (req) =>
    updateInstanceSettings(updateInstanceSettingsRequestSchema.parse(req.body))
  );
}
