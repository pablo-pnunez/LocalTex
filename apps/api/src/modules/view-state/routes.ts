import type { FastifyInstance } from "fastify";
import { projectViewStateSchema } from "@localtex/shared-types";
import { authenticate } from "../../plugins/authenticate.js";
import { requireProjectMember } from "../../plugins/project-access.js";
import * as viewState from "./service.js";

export async function viewStateRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  // Cualquier miembro (también viewers): es estado personal, no modifica el proyecto.
  app.get("/projects/:id/view-state", { preHandler: requireProjectMember }, async (req: any) =>
    viewState.getViewState(req.params.id, req.userId)
  );

  app.put("/projects/:id/view-state", { preHandler: requireProjectMember }, async (req: any) => {
    const patch = projectViewStateSchema.parse(req.body);
    return viewState.updateViewState(req.params.id, req.userId, patch);
  });
}
