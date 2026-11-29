import { prisma } from "@localtex/db";

/**
 * Busca por email tal cual y, si no, en minúsculas: las cuentas creadas por un
 * admin se guardan en minúsculas, escriba como lo escriba quien entra (o lo
 * devuelva como lo devuelva Keycloak).
 */
export async function findUserByEmail(email: string) {
  return (
    (await prisma.user.findUnique({ where: { email } })) ??
    (await prisma.user.findUnique({ where: { email: email.toLowerCase() } }))
  );
}
