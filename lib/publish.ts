// Publication sur les Pages Facebook et sur LinkedIn.
// Docs : https://developers.facebook.com/docs/pages-api/posts
//        https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
import { prisma } from './prisma';
import { decrypt } from './crypto';

export const PUBLISHABLE_PLATFORMS = ['facebook', 'linkedin'];

const FACEBOOK_VERSION = process.env.FACEBOOK_GRAPH_VERSION || 'v27.0';
const LINKEDIN_VERSION = process.env.LINKEDIN_API_VERSION || '202611';
const TIMEOUT_MS = 20000;
const STALE_PUBLISHING_MS = 10 * 60 * 1000;

export interface PublishImage {
  data: Buffer;
  mimeType: string;
}

export interface PublishInput {
  text: string;
  accessToken: string;
  pageId: string;
  image?: PublishImage | null;
}

async function call(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
}

async function errorFrom(res: Response, platform: string): Promise<Error> {
  const body: any = await res.json().catch(() => ({}));
  const message = body?.error?.message || body?.message || res.statusText;
  return new Error(`${platform} ${res.status}: ${message}`);
}

// ─── Facebook ───
export async function publishFacebook({ text, accessToken, pageId, image }: PublishInput): Promise<string> {
  if (!/^\d+$/.test(pageId)) throw new Error('Facebook: Page ID must be numeric');
  const base = `https://graph.facebook.com/${FACEBOOK_VERSION}/${pageId}`;

  const form = new FormData();
  form.set('access_token', accessToken);
  if (image) {
    form.set('caption', text);
    form.set('source', new Blob([new Uint8Array(image.data)], { type: image.mimeType }), 'visual');
  } else {
    form.set('message', text);
  }

  const res = await call(`${base}/${image ? 'photos' : 'feed'}`, { method: 'POST', body: form });
  if (!res.ok) throw await errorFrom(res, 'Facebook');
  const data: any = await res.json();
  return data.post_id || data.id;
}

// ─── LinkedIn ───

// Le champ "commentary" utilise le format "little text" : les caractères réservés doivent être
// échappés, et un hashtag s'écrit {hashtag|\#|mot}.
export function toLittleText(text: string): string {
  const escape = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, '\\$&');
  return text
    .split(/(#[0-9A-Za-z_\u00C0-\u024F]+)/)
    .map((part, i) => (i % 2 === 1 ? `{hashtag|\\#|${escape(part.slice(1))}}` : escape(part)))
    .join('');
}

export function linkedinAuthor(pageId: string): string {
  const id = pageId.trim();
  if (/^urn:li:(organization|person):[A-Za-z0-9_-]+$/.test(id)) return id;
  if (/^\d+$/.test(id)) return `urn:li:organization:${id}`;
  throw new Error('LinkedIn: use the numeric organization ID or a urn:li:organization / urn:li:person URN');
}

function linkedinHeaders(accessToken: string, json = true): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Linkedin-Version': LINKEDIN_VERSION,
    'X-Restli-Protocol-Version': '2.0.0',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function uploadLinkedinImage(author: string, accessToken: string, image: PublishImage): Promise<string> {
  const init = await call('https://api.linkedin.com/rest/images?action=initializeUpload', {
    method: 'POST',
    headers: linkedinHeaders(accessToken),
    body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
  });
  if (!init.ok) throw await errorFrom(init, 'LinkedIn image');
  const { value }: any = await init.json();

  const host = new URL(value.uploadUrl).hostname;
  if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) throw new Error('LinkedIn image: unexpected upload host');

  const upload = await call(value.uploadUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: new Uint8Array(image.data),
  });
  if (!upload.ok) throw new Error(`LinkedIn image upload ${upload.status}`);
  return value.image;
}

export async function publishLinkedin({ text, accessToken, pageId, image }: PublishInput): Promise<string> {
  const author = linkedinAuthor(pageId);
  const imageUrn = image ? await uploadLinkedinImage(author, accessToken, image) : null;

  const res = await call('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    headers: linkedinHeaders(accessToken),
    body: JSON.stringify({
      author,
      commentary: toLittleText(text),
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(imageUrn ? { content: { media: { id: imageUrn } } } : {}),
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
  });
  if (!res.ok) throw await errorFrom(res, 'LinkedIn');
  return res.headers.get('x-restli-id') || '';
}

// ─── Publication d'un post enregistré ───
export async function publishPost(postId: string): Promise<{ ok: boolean; error?: string }> {
  const post = await prisma.post.findUnique({ where: { id: postId }, include: { image: true, client: true } });
  if (!post) return { ok: false, error: 'Post not found' };
  if (!PUBLISHABLE_PLATFORMS.includes(post.platform)) {
    return { ok: false, error: `Automatic publishing is not available for ${post.platform}` };
  }
  if (post.client.planStatus === 'canceled') return { ok: false, error: 'Client subscription is canceled' };

  // Réservation atomique : deux appels simultanés ne publient pas deux fois.
  const claimed = await prisma.post.updateMany({
    where: {
      id: postId,
      externalId: null,
      OR: [
        { status: { in: ['draft', 'scheduled', 'failed'] } },
        { status: 'publishing', updatedAt: { lt: new Date(Date.now() - STALE_PUBLISHING_MS) } },
      ],
    },
    data: { status: 'publishing', errorMsg: null },
  });
  if (!claimed.count) return { ok: false, error: 'Post already published or being published' };

  try {
    const account = await prisma.socialAccount.findUnique({
      where: { clientId_platform: { clientId: post.clientId, platform: post.platform } },
    });
    if (!account?.accessToken || !account.pageId) {
      throw new Error(`No ${post.platform} access token and page ID saved for this client`);
    }

    const accessToken = decrypt(account.accessToken);
    if (!accessToken) throw new Error(`Saved ${post.platform} token cannot be decrypted: enter it again`);

    const input: PublishInput = {
      text: post.hashtags ? `${post.content}\n\n${post.hashtags}` : post.content,
      accessToken,
      pageId: account.pageId,
      image: post.image ? { data: Buffer.from(post.image.data), mimeType: post.image.mimeType } : null,
    };
    const externalId = post.platform === 'facebook' ? await publishFacebook(input) : await publishLinkedin(input);

    await prisma.post.update({
      where: { id: postId },
      data: { status: 'published', publishedAt: new Date(), externalId },
    });
    await prisma.activity.create({
      data: { clientId: post.clientId, action: 'post_published', details: `${post.platform}: ${post.topic || ''}` },
    });
    return { ok: true };
  } catch (e: any) {
    const error = String(e.message || e).slice(0, 500);
    await prisma.post.update({ where: { id: postId }, data: { status: 'failed', errorMsg: error } });
    await prisma.activity.create({
      data: { clientId: post.clientId, action: 'post_failed', details: `${post.platform}: ${error}`.slice(0, 500) },
    });
    return { ok: false, error };
  }
}

// Publie les posts programmés arrivés à échéance (tâche planifiée).
export async function publishDuePosts(limit = 10) {
  const due = await prisma.post.findMany({
    where: {
      status: 'scheduled',
      scheduledAt: { lte: new Date() },
      platform: { in: PUBLISHABLE_PLATFORMS },
      client: { planStatus: 'active' },
    },
    orderBy: { scheduledAt: 'asc' },
    take: limit,
    select: { id: true },
  });

  const results = [];
  for (const { id } of due) results.push({ id, ...(await publishPost(id)) });
  return results;
}
