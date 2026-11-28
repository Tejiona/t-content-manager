import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'crypto';

// Vercel Cron appelle en GET avec "Authorization: Bearer <CRON_SECRET>".
export function isCronRequest(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
