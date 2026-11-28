import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { publishPost } from '@/lib/publish';

export const maxDuration = 60;

// POST /api/publish — publier maintenant un post enregistré
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: 'Post ID required' }, { status: 400 });

  const result = await publishPost(id);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
