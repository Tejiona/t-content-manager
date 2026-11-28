import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { encrypt } from '@/lib/crypto';
import { PUBLISHABLE_PLATFORMS } from '@/lib/publish';

// PUT /api/clients/social — enregistrer la connexion Facebook / LinkedIn d'un client
export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { clientId, platform, pageId, accessToken } = await req.json();
  if (!clientId || !PUBLISHABLE_PLATFORMS.includes(platform)) {
    return NextResponse.json({ error: 'Client and platform required' }, { status: 400 });
  }

  const current = await prisma.socialAccount.findUnique({ where: { clientId_platform: { clientId, platform } } });
  const nextPageId = String(pageId || '').trim() || current?.pageId || null;
  const nextToken = accessToken ? encrypt(String(accessToken).trim()) : current?.accessToken || null;
  const data = { pageId: nextPageId, accessToken: nextToken, connected: !!(nextPageId && nextToken) };

  await prisma.socialAccount.upsert({
    where: { clientId_platform: { clientId, platform } },
    create: { clientId, platform, ...data },
    update: data,
  });
  await prisma.activity.create({
    data: { clientId, action: 'social_connected', details: platform },
  });
  return NextResponse.json({ success: true, connected: data.connected });
}
