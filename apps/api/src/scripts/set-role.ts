// Asigna el rol global de una cuenta existente. Requiere acceso al servidor, no
// hay ruta HTTP. Para crear el primer administrador desde cero: create-admin.ts.
//
//   pnpm admin:set-role <email> <user|admin>
import { prisma } from "@localtex/db";
import { USER_ROLES, type UserRole } from "@localtex/shared-types";
import { findUserByEmail } from "../modules/auth/users.js";

const USAGE = `Uso: set-role <email> <${USER_ROLES.join("|")}>`;

function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value);
}

async function main() {
  const [email, role, ...rest] = process.argv.slice(2);
  if (!email || !role || !isUserRole(role) || rest.length > 0) throw new Error(USAGE);

  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No hay ningún usuario con el email "${email}" (créalo antes, o que entre una vez por Keycloak)`);

  await prisma.user.update({ where: { id: user.id }, data: { role } });
  console.log(`${user.name} <${user.email}>, alta ${user.createdAt.toISOString()}: ${user.role} -> ${role}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
