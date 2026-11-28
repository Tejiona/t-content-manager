import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword, createToken, setSessionCookie, clearSessionCookie, getSession, ensureAdmin, passwordVersion, FORBIDDEN_PASSWORDS } from '@/lib/auth';

// POST /api/auth — login
export async function POST(req: NextRequest) {
  try {
    await ensureAdmin();
    const { email, password } = await req.json();
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return NextResponse.json({ error: 'Email and password required' }, { status: 400 });
    }

    if (FORBIDDEN_PASSWORDS.includes(password)) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const admin = await prisma.admin.findUnique({ where: { email } });
    if (!admin || !(await verifyPassword(password, admin.password))) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const token = createToken({
      adminId: admin.id,
      email: admin.email,
      role: admin.role,
      lang: admin.lang,
      pv: passwordVersion(admin.password),
    });

    const res = NextResponse.json({
      success: true,
      admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role, lang: admin.lang },
    });
    res.cookies.set(setSessionCookie(token));
    return res;
  } catch (e: any) {
    console.error('[Auth] login failed:', e.message);
    return NextResponse.json({ error: 'Login failed' }, { status: 500 });
  }
}

// GET /api/auth — check session
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ authenticated: false }, { status: 401 });

  const admin = await prisma.admin.findUnique({
    where: { id: session.adminId },
    select: { id: true, email: true, name: true, role: true, lang: true },
  });
  if (!admin) return NextResponse.json({ authenticated: false }, { status: 401 });

  return NextResponse.json({ authenticated: true, admin });
}

// DELETE /api/auth — logout
export async function DELETE() {
  const res = NextResponse.json({ success: true });
  res.cookies.set(clearSessionCookie());
  return res;
}
