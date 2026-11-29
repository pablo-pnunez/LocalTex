/**
 * Roles de un miembro dentro de un proyecto.
 * - owner: control total, incluida la eliminación del proyecto y gestión de miembros.
 * - editor: puede editar ficheros, compilar, comentar y crear versiones.
 * - viewer: solo lectura (ve el documento y el PDF compilado, no puede editar ni compilar).
 */
export const PROJECT_ROLES = ["owner", "editor", "viewer"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export function canEdit(role: ProjectRole): boolean {
  return role === "owner" || role === "editor";
}

export function canManageMembers(role: ProjectRole): boolean {
  return role === "owner";
}
