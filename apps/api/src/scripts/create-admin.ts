// Crea una cuenta de administrador con contraseña. Es la forma de arrancar una
// instalación sin Keycloak: no hay registro público.
//
//   pnpm admin:create <email> "<nombre>"      (pide la contraseña)
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { prisma } from "@localtex/db";
import { createUserRequestSchema } from "@localtex/shared-types";
import { findUserByEmail } from "../modules/auth/users.js";
import { hashPassword } from "../modules/auth/password.js";
import { isPasswordLoginEnabled } from "../modules/auth/oidc.js";

const USAGE = 'Uso: create-admin <email> "<nombre>"';

/** Lee una línea sin mostrarla en pantalla (también admite la contraseña por tubería). */
function askPassword(): Promise<string> {
  process.stderr.write("Contraseña (mín. 8 caracteres, no se muestra): ");
  const muted = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({ input: process.stdin, output: muted, terminal: Boolean(process.stdin.isTTY) });
  return new Promise((resolve, reject) => {
    reader.once("line", (line) => {
      resolve(line);
      reader.close();
    });
    reader.once("close", () => {
      process.stderr.write("\n");
      reject(new Error("No se ha introducido ninguna contraseña")); // sin efecto si ya se resolvió
    });
  });
}

async function main() {
  const [email, name, ...rest] = process.argv.slice(2);
  if (!email || !name || rest.length > 0) throw new Error(USAGE);

  // Con el acceso por contraseña desactivado la cuenta no lleva ninguna: entrará por Keycloak, vinculada por email.
  const withPassword = isPasswordLoginEnabled();
  const parsed = createUserRequestSchema.safeParse({ email, name, password: withPassword ? await askPassword() : undefined });
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
  const { password, ...data } = parsed.data;

  if (await findUserByEmail(data.email)) {
    throw new Error(`Ya existe una cuenta con "${data.email}": usa "pnpm admin:set-role ${data.email} admin"`);
  }
  await prisma.user.create({ data: { ...data, role: "admin", passwordHash: withPassword ? await hashPassword(password!) : null } });
  console.log(`Administrador creado: ${data.name} <${data.email}>`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
