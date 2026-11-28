const TEXT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-2.1';

async function callGemini(model: string, apiKey: string, body: unknown): Promise<any> {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (data.error) throw new Error(data.error.message);
  return data;
}

async function generateJson(apiKey: string, prompt: string): Promise<any> {
  const data = await callGemini(TEXT_MODEL, apiKey, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' },
  });
  const raw = (data.candidates?.[0]?.content?.parts || [])
    .filter((p: any) => p.text && !p.thought)
    .map((p: any) => p.text)
    .join('');
  const cleaned = raw.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  if (!cleaned) throw new Error('Gemini returned no content');
  return JSON.parse(cleaned);
}

interface GenerateOptions {
  topic: string;
  platforms: string[];
  tone: string;
  language: string;
  emojis: string;
  extra?: string;
  brandContext?: {
    name: string;
    industry?: string;
    description?: string;
    keywords?: string;
  };
}

interface PlatformContent {
  text: string;
  hashtags: string;
}

const PLATFORM_LIMITS: Record<string, number> = {
  instagram: 2200,
  facebook: 63206,
  linkedin: 3000,
  x: 280,
};

export async function generateContent(options: GenerateOptions): Promise<Record<string, PlatformContent>> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const { topic, platforms, tone, language, emojis, extra, brandContext } = options;

  const platformSpecs = platforms.map(p =>
    `- ${p.toUpperCase()} (max ${PLATFORM_LIMITS[p] || 2200} characters): adapt style to this platform`
  ).join('\n');

  const brandCtx = brandContext
    ? `\nBrand context:\n- Company: ${brandContext.name}\n- Industry: ${brandContext.industry || 'N/A'}\n- Description: ${brandContext.description || 'N/A'}\n- Usual hashtags: ${brandContext.keywords || 'N/A'}\n`
    : '';

  const prompt = `You are an expert community manager and digital marketing specialist. Generate social media content.

Topic: ${topic}
Tone: ${tone}
Language: ${language}
Emojis: ${emojis}
${extra ? 'Additional instructions: ' + extra : ''}
${brandCtx}
Target platforms:
${platformSpecs}

IMPORTANT: Respond ONLY with valid JSON, no markdown, no backticks. Exact format:
{
${platforms.map(p => `"${p}": {"text": "post content", "hashtags": "#tag1 #tag2 #tag3"}`).join(',\n')}
}

For each platform, adapt the style, length, and format. Use relevant hashtags. For X, stay under 280 characters (text + hashtags).`;

  return generateJson(apiKey, prompt);
}

// Generate content ideas for a week
export async function generateWeeklyPlan(brandContext: {
  name: string;
  industry?: string;
  description?: string;
  keywords?: string;
  tone: string;
  lang: string;
  postsPerWeek: number;
}): Promise<Array<{ day: string; topic: string; platform: string }>> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const prompt = `Generate a weekly social media content plan for:
Company: ${brandContext.name}
Industry: ${brandContext.industry || 'N/A'}
Description: ${brandContext.description || 'N/A'}
Tone: ${brandContext.tone}
Language: ${brandContext.lang === 'fr' ? 'French' : 'English'}
Posts per week: ${brandContext.postsPerWeek}

Return ONLY valid JSON array:
[{"day":"Monday","topic":"...","platform":"instagram"},...]

Distribute across platforms (instagram, facebook, linkedin, x). Vary content types (tips, behind-the-scenes, promotions, engagement questions, industry news).`;

  return generateJson(apiKey, prompt);
}

// Visuel d'un post (forfait Growth). Image carrée, sans texte incrusté.
export async function generateImage(options: {
  topic: string;
  text: string;
  company: string;
  industry?: string;
}): Promise<{ data: Buffer; mimeType: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const prompt = `Create one photorealistic, professional square image to illustrate this social media post.
Company: ${options.company}
Industry: ${options.industry || 'N/A'}
Topic: ${options.topic}
Post: ${options.text.slice(0, 600)}
Do not write any text, letters, logos or watermarks in the image. Do not depict real, identifiable people.`;

  const data = await callGemini(IMAGE_MODEL, apiKey, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '1:1' } },
  });
  const part = (data.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data);
  if (!part) throw new Error('Gemini returned no image');
  return { data: Buffer.from(part.inlineData.data, 'base64'), mimeType: part.inlineData.mimeType || 'image/png' };
}
