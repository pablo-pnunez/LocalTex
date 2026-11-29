import { z } from "zod";

/**
 * El ancla de un comentario se guarda como una posición relativa de Yjs
 * codificada (ver Y.encodeRelativePosition / Y.createRelativePositionFromTypeIndex),
 * de modo que se recalcula automáticamente aunque el texto anterior cambie.
 * Se transporta como base64 del buffer binario que produce Yjs.
 */
export const commentAnchorSchema = z.object({
  from: z.string(), // relative position codificada (base64)
  to: z.string() // relative position codificada (base64)
});
export type CommentAnchor = z.infer<typeof commentAnchorSchema>;

export const createCommentRequestSchema = z.object({
  anchor: commentAnchorSchema,
  content: z.string().min(1).max(5000)
});
export type CreateCommentRequest = z.infer<typeof createCommentRequestSchema>;

export const commentReplySchema = z.object({
  id: z.string().uuid(),
  authorId: z.string().uuid(),
  authorName: z.string(),
  content: z.string(),
  createdAt: z.string().datetime()
});
export type CommentReply = z.infer<typeof commentReplySchema>;

export const commentSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  fileId: z.string().uuid(),
  authorId: z.string().uuid(),
  authorName: z.string(),
  anchor: commentAnchorSchema,
  content: z.string(),
  resolved: z.boolean(),
  createdAt: z.string().datetime(),
  replies: z.array(commentReplySchema)
});
export type Comment = z.infer<typeof commentSchema>;
