export type AiProviderName = 'gemini' | 'groq' | 'openrouter';

export interface ProviderConfig {
  geminiKey?: string;
  groqKey?: string;
  openrouterKey?: string;
  hfToken?: string;
  appUrl?: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface OpenAiChunkResult {
  delta?: string;
  done?: boolean;
}

export interface PersonalizationConfig {
  replyStyle?: string;
  focusContext?: string;
}

const REPLY_STYLE_GUIDES: Record<string, string> = {
  balanced: 'Use a balanced, clear, and approachable tone.',
  'step-by-step': 'Break explanations and plans down into clear numbered steps.',
  concise: 'Be brief, direct, and punchy. Lead with the answer first.',
  creative: 'Act like a strategic creative partner, offering bold ideas and concrete angles.',
};

export function buildPersonalizedSystemInstruction(
  baseInstruction: string,
  personalization?: PersonalizationConfig
): string {
  if (!personalization || typeof personalization !== 'object') {
    return baseInstruction;
  }

  const additions: string[] = [];
  const styleKey =
    typeof personalization.replyStyle === 'string'
      ? personalization.replyStyle.trim().toLowerCase()
      : '';
  if (styleKey && REPLY_STYLE_GUIDES[styleKey]) {
    additions.push(`Preferred reply style: ${REPLY_STYLE_GUIDES[styleKey]}`);
  }

  const focus =
    typeof personalization.focusContext === 'string'
      ? personalization.focusContext.replace(/[\r\n]+/g, ' ').trim().slice(0, 400)
      : '';
  if (focus) {
    additions.push(`User background & active goals to keep in mind: ${focus}`);
  }

  if (additions.length === 0) {
    return baseInstruction;
  }

  return `${baseInstruction}\n\nPersonalization preferences:\n- ${additions.join('\n- ')}`;
}

export const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

export const GROQ_TEXT_MODEL = 'llama-3.3-70b-versatile';
export const GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
export const OPENROUTER_FREE_MODEL = 'google/gemma-4-31b-it:free';
export const OPENROUTER_FREE_VISION_MODEL = 'google/gemma-4-31b-it:free';
export const OPENROUTER_FREE_FALLBACK_MODELS = [
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
];
export const OPENROUTER_FREE_VISION_MODELS = [
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
];

export type GeminiThinkingLevel = 'low' | 'medium' | 'high';

export function resolveGeminiThinkingLevel(params: {
  tier?: string;
  depth?: 'fast' | 'deep' | 'plan';
  task?: 'chat' | 'analysis' | 'polish';
}): GeminiThinkingLevel {
  if (params.task === 'polish' || params.depth === 'fast') {
    return 'low';
  }
  if (params.depth === 'deep' || params.depth === 'plan') {
    return params.tier === 'Ultimate' || params.tier === 'Admin' || params.tier === 'Pro'
      ? 'high'
      : 'medium';
  }
  if (params.task === 'analysis') {
    return params.tier === 'Ultimate' || params.tier === 'Admin' ? 'high' : 'medium';
  }
  if (params.tier === 'Ultimate' || params.tier === 'Admin') {
    return 'medium';
  }
  return 'low';
}

export function getAvailableProviders(config: ProviderConfig): AiProviderName[] {
  const providers: AiProviderName[] = [];
  if (config.geminiKey && config.geminiKey.trim()) providers.push('gemini');
  if (config.groqKey && config.groqKey.trim()) providers.push('groq');
  if (config.openrouterKey && config.openrouterKey.trim()) providers.push('openrouter');
  return providers;
}

export function shouldFallbackFromGemini(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    raw.includes('free tier is not available') ||
    raw.includes('billing') ||
    raw.includes('permission_denied') ||
    raw.includes('api_key_invalid') ||
    raw.includes('403') ||
    raw.includes('not configured') ||
    raw.includes('resource_exhausted') ||
    raw.includes('429') ||
    raw.includes('503') ||
    raw.includes('502') ||
    raw.includes('504') ||
    raw.includes('overloaded') ||
    raw.includes('temporarily unavailable')
  );
}

export function extractJsonObject<T = Record<string, unknown>>(rawText: string): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('The AI returned an empty response.');
  }

  // Strip optional markdown code fences like ```json ... ```
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const sliced = candidate.slice(firstBrace, lastBrace + 1);
      return JSON.parse(sliced) as T;
    }
    throw new Error('Could not parse structured JSON from the AI response.');
  }
}

export function parseOpenAiSseLine(line: string): OpenAiChunkResult | null {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith('data:')) {
    return null;
  }
  const payload = trimmed.slice(5).trim();
  if (!payload) return null;
  if (payload === '[DONE]') {
    return { done: true };
  }
  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
    };
    const delta = parsed.choices?.[0]?.delta?.content;
    if (typeof delta === 'string' && delta.length > 0) {
      return { delta };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatProviderError(
  err: unknown,
  config: ProviderConfig
): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  const hasFallbackKey = Boolean(config.groqKey?.trim() || config.openrouterKey?.trim());

  if (
    !config.geminiKey?.trim() &&
    !hasFallbackKey
  ) {
    return {
      status: 503,
      message:
        'No AI key is configured yet. Add a free GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (lower.includes('free tier is not available') || lower.includes('billing')) {
    return {
      status: 403,
      message: hasFallbackKey
        ? 'All configured AI providers failed on this request. Check your fallback key limits in Settings > Secrets.'
        : 'Gemini billing is restricted on this Google account. Add a free GROQ_API_KEY or OPENROUTER_API_KEY in Settings > Secrets to run BRIVS AI for $0.',
    };
  }

  if (
    lower.includes('invalid api key') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied')
  ) {
    return {
      status: 403,
      message: 'The configured AI key was rejected. Please double-check the value in Settings > Secrets.',
    };
  }

  if (lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Free AI rate limit reached right now. Please wait a few seconds and try again.',
    };
  }

  if (
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('content safety screening') ||
    lower.includes('overloaded') ||
    lower.includes('provider returned error') ||
    lower.includes('upstream')
  ) {
    return {
      status: 503,
      message:
        'The free AI vision provider is momentarily busy or offline. Wait 2–3 seconds and click Analyze Frame Now to retry automatically on the next available model.',
    };
  }

  // Never leak raw provider JSON payloads or internal user IDs to the client UI.
  if (raw.includes('{') && (lower.includes('openrouter') || lower.includes('groq') || lower.includes('user_id'))) {
    return {
      status: 502,
      message:
        'The AI provider returned an unexpected temporary error. Please try again in a few seconds.',
    };
  }

  return {
    status: 500,
    message: raw.slice(0, 260) || 'Unable to complete the AI request.',
  };
}

export type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiContentPart[];
}

function buildOpenAiHeaders(
  provider: 'groq' | 'openrouter',
  apiKey: string,
  appUrl?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey.trim()}`,
    'Content-Type': 'application/json',
  };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = appUrl?.trim() || 'http://localhost:3000';
    headers['X-Title'] = 'BRIVS AI';
  }
  return headers;
}

async function fetchOpenAiCompletionOnce(params: {
  provider: 'groq' | 'openrouter';
  apiKey: string;
  appUrl?: string;
  model: string;
  messages: OpenAiMessage[];
  jsonMode?: boolean;
  isVision?: boolean;
}): Promise<string> {
  const url = params.provider === 'groq' ? GROQ_API_URL : OPENROUTER_API_URL;
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: params.isVision ? 0.35 : 0.6,
    max_tokens: params.isVision ? 1800 : 6144,
  };
  if (params.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), params.isVision ? 18_000 : 45_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: buildOpenAiHeaders(params.provider, params.apiKey, params.appUrl),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.warn(`[AI Router] ${params.provider.toUpperCase()} ${params.model} HTTP ${response.status}`);
    throw new Error(`${params.provider.toUpperCase()} error (${response.status}): ${errText || response.statusText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new Error(`${params.provider.toUpperCase()} returned an empty completion.`);
  }
  return content;
}

export async function callOpenAiCompatibleText(params: {
  provider: 'groq' | 'openrouter';
  apiKey: string;
  appUrl?: string;
  model: string;
  messages: OpenAiMessage[];
  jsonMode?: boolean;
  isVision?: boolean;
}): Promise<string> {
  if (params.provider === 'groq') {
    return fetchOpenAiCompletionOnce(params);
  }

  const candidateModels = params.isVision
    ? OPENROUTER_FREE_VISION_MODELS
    : Array.from(new Set([params.model, ...OPENROUTER_FREE_FALLBACK_MODELS]));

  let lastErr: unknown;
  const maxPasses = params.isVision ? 2 : 1;
  for (let pass = 0; pass < maxPasses; pass++) {
    for (const model of candidateModels) {
      try {
        return await fetchOpenAiCompletionOnce({
          ...params,
          model,
        });
      } catch (err) {
        lastErr = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        // Fatal auth/billing errors should stop retrying immediately.
        if (msg.includes('error (401)') || msg.includes('error (402)') || msg.includes('error (403)')) {
          throw err;
        }
      }
    }
    if (pass < maxPasses - 1) {
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
  }
  throw lastErr ?? new Error('OPENROUTER could not complete this request.');
}

async function streamOpenAiOnce(params: {
  provider: 'groq' | 'openrouter';
  apiKey: string;
  appUrl?: string;
  model: string;
  messages: OpenAiMessage[];
  onDelta: (delta: string) => void;
}): Promise<void> {
  const url = params.provider === 'groq' ? GROQ_API_URL : OPENROUTER_API_URL;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildOpenAiHeaders(params.provider, params.apiKey, params.appUrl),
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      temperature: 0.6,
      max_tokens: 6144,
      stream: true,
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`${params.provider.toUpperCase()} error (${response.status}): ${errText || response.statusText}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error(`${params.provider.toUpperCase()} stream body is unavailable.`);
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let emittedAny = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const parsed = parseOpenAiSseLine(line);
      if (parsed?.delta) {
        emittedAny = true;
        params.onDelta(parsed.delta);
      }
      if (parsed?.done) {
        if (!emittedAny) {
          throw new Error(`${params.provider.toUpperCase()} stream completed without text.`);
        }
        return;
      }
    }
  }

  if (!emittedAny) {
    throw new Error(`${params.provider.toUpperCase()} stream returned no text.`);
  }
}

export async function streamOpenAiCompatibleChat(params: {
  provider: 'groq' | 'openrouter';
  apiKey: string;
  appUrl?: string;
  model: string;
  messages: OpenAiMessage[];
  onDelta: (delta: string) => void;
  isVision?: boolean;
}): Promise<void> {
  if (params.provider === 'groq') {
    return streamOpenAiOnce(params);
  }

  const candidateModels = params.isVision
    ? OPENROUTER_FREE_VISION_MODELS
    : Array.from(new Set([params.model, ...OPENROUTER_FREE_FALLBACK_MODELS]));

  let lastErr: unknown;
  for (const model of candidateModels) {
    let wrote = false;
    try {
      await streamOpenAiOnce({
        ...params,
        model,
        onDelta: (d) => {
          wrote = true;
          params.onDelta(d);
        },
      });
      return;
    } catch (err) {
      lastErr = err;
      if (wrote) throw err;
    }
  }
  throw lastErr ?? new Error('OPENROUTER streaming failed.');
}

export function resolveAspectDimensions(aspectRatio?: string): {
  width: number;
  height: number;
  label: string;
} {
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720, label: '16:9' };
    case '4:3':
      return { width: 1200, height: 900, label: '4:3' };
    case '9:16':
      return { width: 720, height: 1280, label: '9:16' };
    case '1:1':
    default:
      return { width: 1024, height: 1024, label: '1:1' };
  }
}

export function sanitizeSvgOutput(
  rawText: string,
  fallbackWidth = 1024,
  fallbackHeight = 1024
): { svg: string; width: number; height: number } {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:svg|xml|html)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch
    ? fenceMatch[1].trim()
    : trimmed.replace(/^```(?:svg|xml|html)?\s*/i, '').replace(/\s*```$/i, '').trim();

  let svg = '';
  const svgMatch = candidate.match(/<svg[\s\S]*?<\/svg>/i);

  if (svgMatch) {
    svg = svgMatch[0];
  } else {
    const startIdx = candidate.search(/<svg\b/i);
    if (startIdx === -1) {
      throw new Error('The AI did not return a valid SVG graphic. Try simplifying your description.');
    }
    const partial = candidate.slice(startIdx);
    const lastClosingBracket = partial.lastIndexOf('>');
    if (lastClosingBracket === -1) {
      throw new Error('The AI did not return a valid SVG graphic. Try simplifying your description.');
    }
    svg = `${partial.slice(0, lastClosingBracket + 1)}\n</svg>`;
  }

  // Strip dangerous tags and event/script attributes
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*["']\s*(?:javascript:|data:text\/html)[^"']*["']/gi, '');

  if (!/\sxmlns=/.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  if (!/\sviewBox=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, `<svg viewBox="0 0 ${fallbackWidth} ${fallbackHeight}"`);
  }

  return { svg, width: fallbackWidth, height: fallbackHeight };
}

export async function generateFluxImageWithHf(params: {
  hfToken: string;
  prompt: string;
  width: number;
  height: number;
}): Promise<string> {
  const url = 'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell';
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.hfToken.trim()}`,
      'Content-Type': 'application/json',
      Accept: 'image/png',
    },
    body: JSON.stringify({
      inputs: params.prompt,
      parameters: {
        width: Math.min(1024, Math.max(512, Math.round(params.width / 16) * 16)),
        height: Math.min(1024, Math.max(512, Math.round(params.height / 16) * 16)),
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Hugging Face image error (${response.status}): ${errText || response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || 'image/png';
  const arrBuf = await response.arrayBuffer();
  const base64 = Buffer.from(arrBuf).toString('base64');
  if (!base64) {
    throw new Error('Hugging Face returned an empty image.');
  }
  return `data:${contentType.split(';')[0]};base64,${base64}`;
}

export async function generateImageWithOpenRouter(params: {
  openrouterKey: string;
  appUrl?: string;
  prompt: string;
  aspectRatio?: string;
}): Promise<string> {
  const models = [
    'black-forest-labs/flux-3-image-klein',
    'bytedance-seed/seedream-5-0-flash',
    'recraft/recraft-v4.1-flash-v2',
  ];

  let lastErr: unknown;

  for (const model of models) {
    try {
      const response = await fetch(OPENROUTER_API_URL, {
        method: 'POST',
        headers: buildOpenAiHeaders('openrouter', params.openrouterKey, params.appUrl),
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: params.prompt }],
          modalities: ['image', 'text'],
          ...(params.aspectRatio ? { image_config: { aspect_ratio: params.aspectRatio } } : {}),
        }),
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const err = new Error(`OPENROUTER image error (${response.status}): ${errText || response.statusText}`);
        if (response.status === 401 || response.status === 402 || response.status === 403) {
          throw Object.assign(err, { fatalBillingOrAuth: true });
        }
        throw err;
      }

      const data = (await response.json()) as {
        choices?: Array<{
          message?: {
            images?: Array<{ image_url?: { url?: string } }>;
            content?: string | Array<{ type?: string; image_url?: { url?: string } }>;
          };
        }>;
      };

      const msg = data.choices?.[0]?.message;
      const directUrl = msg?.images?.[0]?.image_url?.url;
      if (directUrl && (directUrl.startsWith('data:image/') || directUrl.startsWith('https://'))) {
        return directUrl;
      }

      if (Array.isArray(msg?.content)) {
        const partUrl = msg.content.find((p) => p.image_url?.url)?.image_url?.url;
        if (partUrl && (partUrl.startsWith('data:image/') || partUrl.startsWith('https://'))) {
          return partUrl;
        }
      }

      throw new Error(`OpenRouter model ${model} did not return image data.`);
    } catch (err) {
      lastErr = err;
      if (err && typeof err === 'object' && 'fatalBillingOrAuth' in err) {
        break;
      }
    }
  }

  throw lastErr ?? new Error('OpenRouter image generation failed.');
}


