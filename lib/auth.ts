import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { createHash } from 'crypto';
import { requireSecret } from './secret';
import { prisma } from './prisma';

const TOKEN_NAME = 'tcm_token';
const TOKEN_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export interface AuthPayload {
  adminId: string;
  email: string;
  role: string;
  lang: string;
  pv?: string; // empreinte du mot de passe : changer le mot de passe invalide les sessions
}

// Mot de passe de l'ancien code (public sur GitHub) : refusé partout.
export const FORBIDDEN_PASSWORDS = ['admin123'];
const MIN_ADMIN_PASSWORD = 12;

export function passwordVersion(hash: string): string {
  return createHash('sha256').update(hash).digest('hex').slice(0, 16);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function createToken(payload: AuthPayload): string {
  return jwt.sign(payload, requireSecret(), { expiresIn: TOKEN_MAX_AGE });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    return jwt.verify(token, requireSecret()) as AuthPayload;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<AuthPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_NAME)?.value;
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  const admin = await prisma.admin.findUnique({ where: { id: payload.adminId }, select: { password: true } });
  if (!admin || payload.pv !== passwordVersion(admin.password)) return null;
  return payload;
}

export function setSessionCookie(token: string) {
  return {
    name: TOKEN_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: TOKEN_MAX_AGE,
    path: '/',
  };
}

export function clearSessionCookie() {
  return {
    name: TOKEN_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: 0,
    path: '/',
  };
}

// Les variables ADMIN_EMAIL / ADMIN_PASSWORD font foi. Aucun mot de passe par défaut :
// sans ADMIN_PASSWORD, aucun compte n'est créé ni modifié.
export async function ensureAdmin() {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < MIN_ADMIN_PASSWORD || FORBIDDEN_PASSWORDS.includes(password)) return;

  const email = process.env.ADMIN_EMAIL || 'solutions@tejiona.com';
  const admin = await prisma.admin.findUnique({ where: { email } });
  if (!admin) {
    await prisma.admin.create({
      data: { email, password: await hashPassword(password), name: 'Admin TEJIONA', role: 'super_admin', lang: 'fr' },
    });
    console.log('[Auth] Admin created from environment');
  } else if (!(await verifyPassword(password, admin.password))) {
    await prisma.admin.update({ where: { id: admin.id }, data: { password: await hashPassword(password) } });
    console.log('[Auth] Admin password reset from environment');
  }
}
