import { prisma } from "@localtex/db";
import type { Comment, CreateCommentRequest } from "@localtex/shared-types";
import { AppError } from "../../errors.js";

export class CommentError extends AppError {
  constructor(message: string, statusCode: 400 | 403 | 404 = 404) {
    super(message, statusCode);
  }
}

const commentInclude = {
  author: true,
  replies: { include: { author: true }, orderBy: { createdAt: "asc" as const } }
};

type CommentWithRelations = Awaited<ReturnType<typeof prisma.comment.findFirstOrThrow<{ include: typeof commentInclude }>>>;

function toComment(c: CommentWithRelations): Comment {
  return {
    id: c.id,
    projectId: c.projectId,
    fileId: c.fileId,
    authorId: c.authorId,
    authorName: c.author.name,
    anchor: { from: c.anchorFrom, to: c.anchorTo },
    content: c.content,
    resolved: c.resolved,
    createdAt: c.createdAt.toISOString(),
    replies: c.replies.map((r) => ({
      id: r.id,
      authorId: r.authorId,
      authorName: r.author.name,
      content: r.content,
      createdAt: r.createdAt.toISOString()
    }))
  };
}

export async function listComments(projectId: string, fileId: string): Promise<Comment[]> {
  const comments = await prisma.comment.findMany({
    where: { projectId, fileId },
    include: commentInclude,
    orderBy: { createdAt: "asc" }
  });
  return comments.map(toComment);
}

export async function createComment(
  projectId: string,
  fileId: string,
  authorId: string,
  input: CreateCommentRequest
): Promise<Comment> {
  const comment = await prisma.comment.create({
    data: {
      projectId,
      fileId,
      authorId,
      anchorFrom: input.anchor.from,
      anchorTo: input.anchor.to,
      content: input.content
    },
    include: commentInclude
  });
  return toComment(comment);
}

/** Carga un comentario con su projectId, para que las rutas no anidadas bajo /projects/:id puedan comprobar acceso. */
export async function getCommentForAccessCheck(commentId: string) {
  const comment = await prisma.comment.findUnique({ where: { id: commentId }, select: { id: true, projectId: true, authorId: true } });
  if (!comment) throw new CommentError("Comentario no encontrado");
  return comment;
}

export async function setResolved(commentId: string, resolved: boolean): Promise<Comment> {
  const comment = await prisma.comment.update({ where: { id: commentId }, data: { resolved }, include: commentInclude });
  return toComment(comment);
}

export async function deleteComment(commentId: string): Promise<void> {
  await prisma.comment.delete({ where: { id: commentId } });
}

export async function addReply(commentId: string, authorId: string, content: string): Promise<Comment> {
  await prisma.commentReply.create({ data: { commentId, authorId, content } });
  const comment = await prisma.comment.findUniqueOrThrow({ where: { id: commentId }, include: commentInclude });
  return toComment(comment);
}
