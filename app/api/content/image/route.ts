import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { generateImage } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// POST /api/content/image — créer (ou remplacer) le visuel IA d'un post (forfait Growth)
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { postId } = await req.json();
  if (!postId) return NextResponse.json({ error: 'Post ID required' }, { status: 400 });

  const post = await prisma.post.findUnique({ where: { id: postId }, include: { client: true } });
  if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 });
  if (post.client.plan !== 'growth') {
    return NextResponse.json({ error: 'AI visuals are included in the Growth plan only' }, { status: 403 });
  }
  if (post.status === 'published' || post.status === 'publishing') {
    return NextResponse.json({ error: 'Post already published' }, { status: 409 });
  }

  try {
    const image = await generateImage({
      topic: post.topic || '',
      text: post.content,
      company: post.client.company || post.client.name,
      industry: post.client.industry || undefined,
    });
    await prisma.postImage.upsert({
      where: { postId },
      create: { postId, data: image.data, mimeType: image.mimeType },
      update: { data: image.data, mimeType: image.mimeType, createdAt: new Date() },
    });
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 502 });
  }
}

// GET /api/content/image?postId=xxx — afficher le visuel dans le tableau de bord
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const postId = new URL(req.url).searchParams.get('postId');
  const image = postId ? await prisma.postImage.findUnique({ where: { postId } }) : null;
  if (!image) return NextResponse.json({ error: 'No image' }, { status: 404 });

  return new NextResponse(new Uint8Array(image.data), {
    headers: { 'Content-Type': image.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
