import type { Template } from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export const templatesApi = {
  list: (): Promise<Template[]> => apiRequest("/templates"),
  get: (id: string): Promise<Template> => apiRequest(`/templates/${id}`)
};
