import type { Comment, CreateCommentRequest } from "@localtex/shared-types";
import { apiRequest } from "./http.js";

export const commentsApi = {
  list: (projectId: string, fileId: string): Promise<Comment[]> =>
    apiRequest(`/projects/${projectId}/files/${fileId}/comments`),
  create: (projectId: string, fileId: string, input: CreateCommentRequest): Promise<Comment> =>
    apiRequest(`/projects/${projectId}/files/${fileId}/comments`, { method: "POST", body: input }),
  setResolved: (commentId: string, resolved: boolean): Promise<Comment> =>
    apiRequest(`/comments/${commentId}`, { method: "PATCH", body: { resolved } }),
  remove: (commentId: string): Promise<void> => apiRequest(`/comments/${commentId}`, { method: "DELETE" }),
  reply: (commentId: string, content: string): Promise<Comment> =>
    apiRequest(`/comments/${commentId}/replies`, { method: "POST", body: { content } })
};
