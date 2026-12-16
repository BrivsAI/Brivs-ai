export type AiProviderName = 'gemini' | 'groq' | 'openrouter';

export interface ProviderConfig {
  geminiKey?: string;
  groqKey?: string;
  openrouterKey?: string;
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
export const OPENROUTER_FREE_MODEL = 'openrouter/free';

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
    raw.includes('429')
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

  return {
    status: 500,
    message: raw || 'Unable to complete the AI request.',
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

export async function callOpenAiCompatibleText(params: {
  provider: 'groq' | 'openrouter';
  apiKey: string;
  appUrl?: string;
  model: string;
  messages: OpenAiMessage[];
  jsonMode?: boolean;
}): Promise<string> {
  const url = params.provider === 'groq' ? GROQ_API_URL : OPENROUTER_API_URL;
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: 0.6,
  };
  if (params.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: buildOpenAiHeaders(params.provider, params.apiKey, params.appUrl),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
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

export async function streamOpenAiCompatibleChat(params: {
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
      stream: true,
    }),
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

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const parsed = parseOpenAiSseLine(line);
      if (parsed?.delta) {
        params.onDelta(parsed.delta);
      }
      if (parsed?.done) {
        return;
      }
    }
  }
}
