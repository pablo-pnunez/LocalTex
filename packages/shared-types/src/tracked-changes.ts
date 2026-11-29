import { z } from "zod";
import { commentAnchorSchema } from "./comments.js";

export const TRACKED_CHANGE_KINDS = ["insert", "delete", "replace"] as const;
export type TrackedChangeKind = (typeof TRACKED_CHANGE_KINDS)[number];

export const TRACKED_CHANGE_STATUSES = ["pending", "accepted", "rejected"] as const;
export type TrackedChangeStatus = (typeof TRACKED_CHANGE_STATUSES)[number];

/** Misma forma que CommentAnchor: posición relativa de Yjs codificada en base64 (ver comments.ts). */
export const createTrackedChangeRequestSchema = z.object({
  kind: z.enum(TRACKED_CHANGE_KINDS),
  anchor: commentAnchorSchema,
  /** Solo "replace": posición relativa donde acaba el texto original (tachado) y empieza el nuevo. */
  split: z.string().optional()
});
export type CreateTrackedChangeRequest = z.infer<typeof createTrackedChangeRequestSchema>;

export const trackedChangeSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  fileId: z.string().uuid(),
  authorId: z.string().uuid(),
  authorName: z.string(),
  kind: z.enum(TRACKED_CHANGE_KINDS),
  anchor: commentAnchorSchema,
  split: z.string().nullable(),
  status: z.enum(TRACKED_CHANGE_STATUSES),
  createdAt: z.string().datetime(),
  resolvedByName: z.string().nullable(),
  resolvedAt: z.string().datetime().nullable()
});
export type TrackedChange = z.infer<typeof trackedChangeSchema>;
