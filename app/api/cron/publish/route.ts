import { NextRequest, NextResponse } from 'next/server';
import { isCronRequest } from '@/lib/cron';
import { publishDuePosts } from '@/lib/publish';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// GET /api/cron/publish — publie les posts programmés arrivés à échéance
export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const results = await publishDuePosts();
  return NextResponse.json({ published: results.filter((r) => r.ok).length, total: results.length, results });
}
