import { prisma } from "@localtex/db";
import type { AuthUser, UserRole } from "@localtex/shared-types";
import { env } from "../../env.js";
import { verifyPassword } from "./password.js";
import { generateRefreshToken, hashRefreshToken, signAccessToken } from "./tokens.js";
import { parseDurationMs } from "./duration.js";
import { AppError } from "../../errors.js";
import { findUserByEmail } from "./users.js";

export class AuthError extends AppError {
  constructor(message: string, statusCode: 400 | 401 | 403 | 409 = 401) {
    super(message, statusCode);
  }
}

export class AccountDisabledError extends AuthError {
  constructor() {
    super("Esta cuenta está desactivada", 403);
  }
}

function assertEnabled(user: { disabledAt: Date | null }): void {
  if (user.disabledAt) throw new AccountDisabledError();
}

function toAuthUser(user: { id: string; email: string; name: string; role: UserRole; createdAt: Date }): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt.toISOString()
  };
}

export async function loginUser(input: { email: string; password: string }) {
  const user = await findUserByEmail(input.email);
  // Cuentas solo-Keycloak no tienen contraseña: mismo error genérico para no revelar que existen.
  if (!user?.passwordHash) throw new AuthError("Credenciales inválidas");

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) throw new AuthError("Credenciales inválidas");
  // Se comprueba tras la contraseña: solo quien la conoce sabe que la cuenta está desactivada.
  assertEnabled(user);

  const session = await issueSession(user.id);
  return { user: toAuthUser(user), ...session };
}

export interface OidcProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

/**
 * Resuelve el usuario local para una identidad de Keycloak:
 * 1) por `keycloakSub`; 2) por email, solo si Keycloak lo marca como verificado
 * (si no, cualquiera podría apropiarse de una cuenta ajena registrando su email);
 * 3) crea uno nuevo sin contraseña.
 */
export async function findOrCreateOidcUser(profile: OidcProfile) {
  const bySub = await prisma.user.findUnique({ where: { keycloakSub: profile.sub } });
  if (bySub) return bySub;

  const byEmail = await findUserByEmail(profile.email);
  if (byEmail) {
    if (!profile.emailVerified) throw new AuthError("El email de Keycloak no está verificado", 401);
    if (byEmail.keycloakSub && byEmail.keycloakSub !== profile.sub) {
      throw new AuthError("Esa cuenta ya está vinculada a otra identidad de Keycloak", 409);
    }
    return prisma.user.update({ where: { id: byEmail.id }, data: { keycloakSub: profile.sub } });
  }

  return prisma.user.create({
    data: { email: profile.email, name: profile.name, keycloakSub: profile.sub }
  });
}

export async function loginWithOidc(profile: OidcProfile) {
  const user = await findOrCreateOidcUser(profile);
  assertEnabled(user);
  const session = await issueSession(user.id);
  return { user: toAuthUser(user), ...session };
}

async function issueSession(userId: string) {
  const { token: refreshToken, tokenHash } = generateRefreshToken();
  await prisma.refreshSession.create({
    data: {
      userId,
      tokenHash,
      expiresAt: new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_TTL))
    }
  });

  return { accessToken: signAccessToken(userId), refreshToken };
}

/** Rotación: el refresh token usado se revoca y se emite uno nuevo (detecta reuso de tokens robados). */
export async function refreshSession(refreshToken: string) {
  const tokenHash = hashRefreshToken(refreshToken);
  const session = await prisma.refreshSession.findUnique({ where: { tokenHash } });

  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw new AuthError("Sesión inválida o expirada, inicia sesión de nuevo");
  }

  await prisma.refreshSession.update({
    where: { tokenHash },
    data: { revokedAt: new Date() }
  });

  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.userId } });
  assertEnabled(user);
  const newSession = await issueSession(user.id);
  return { user: toAuthUser(user), ...newSession };
}

export async function logoutSession(refreshToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(refreshToken);
  await prisma.refreshSession.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() }
  });
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return user ? toAuthUser(user) : null;
}
