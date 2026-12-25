import { GoogleGenAI } from '@google/genai';
import { getPlanConfig, type PlanKey } from '../shared/plans.ts';
import {
  callOpenAiCompatibleText,
  GROQ_TEXT_MODEL,
  GROQ_VISION_MODEL,
  OPENROUTER_FREE_MODEL,
  OPENROUTER_FREE_VISION_MODEL,
  type OpenAiMessage,
  type ProviderConfig,
} from './aiRouter.ts';

export interface GatewayModelMap {
  free: string;
  standard: string;
  pro: string;
  ultimate: string;
  fallbackGemini: string;
  groqText: string;
  groqVision: string;
  openrouterText: string;
  openrouterVision: string;
}

export function getGatewayModels(): GatewayModelMap {
  return {
    free: process.env.AI_MODEL_FREE?.trim() || 'gemini-3.5-flash-lite',
    standard: process.env.AI_MODEL_STANDARD?.trim() || 'gemini-helium',
    pro: process.env.AI_MODEL_PRO?.trim() || 'gemini-helium',
    ultimate: process.env.AI_MODEL_ULTIMATE?.trim() || 'gemini-4-hydrogen',
    fallbackGemini: process.env.AI_FALLBACK_MODEL?.trim() || 'gemini-helium',
    groqText: process.env.GROQ_TEXT_MODEL?.trim() || GROQ_TEXT_MODEL,
    groqVision: process.env.GROQ_VISION_MODEL?.trim() || GROQ_VISION_MODEL,
    openrouterText: process.env.OPENROUTER_TEXT_MODEL?.trim() || OPENROUTER_FREE_MODEL,
    openrouterVision: process.env.OPENROUTER_VISION_MODEL?.trim() || OPENROUTER_FREE_VISION_MODEL,
  };
}

export function pickModelForTier(tier: PlanKey, models = getGatewayModels()): string {
  const cfg = getPlanConfig(tier);
  return models[cfg.modelTier];
}

export interface CircuitState {
  failures: number;
  openUntil: number;
  lastError?: string;
}

export class ProviderCircuitBreaker {
  private readonly states = new Map<string, CircuitState>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(failureThreshold = 3, cooldownMs = 60_000) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
  }

  isOpen(provider: string, now = Date.now()): boolean {
    const s = this.states.get(provider);
    if (!s) return false;
    if (s.openUntil > now) return true;
    // Half-open after cooldown expires
    s.failures = Math.max(0, this.failureThreshold - 1);
    s.openUntil = 0;
    return false;
  }

  recordSuccess(provider: string): void {
    this.states.delete(provider);
  }

  recordFailure(provider: string, errorMessage: string, now = Date.now()): void {
    const prev = this.states.get(provider) ?? { failures: 0, openUntil: 0 };
    const failures = prev.failures + 1;
    this.states.set(provider, {
      failures,
      openUntil: failures >= this.failureThreshold ? now + this.cooldownMs : 0,
      lastError: errorMessage.slice(0, 180),
    });
  }

  snapshot(now = Date.now()): Record<string, { state: 'closed' | 'open'; failures: number; retryInSec: number; lastError?: string }> {
    const out: Record<string, { state: 'closed' | 'open'; failures: number; retryInSec: number; lastError?: string }> = {};
    for (const [provider, s] of this.states.entries()) {
      const open = s.openUntil > now;
      out[provider] = {
        state: open ? 'open' : 'closed',
        failures: s.failures,
        retryInSec: open ? Math.max(1, Math.ceil((s.openUntil - now) / 1000)) : 0,
        lastError: s.lastError,
      };
    }
    return out;
  }
}

export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  createdAt: number;
}

export class AnalysisCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;
  hits = 0;
  misses = 0;

  constructor(maxEntries = 300) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string, now = Date.now()): T | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs = 15 * 60_000, now = Date.now()): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs, createdAt: now });
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      entries: this.store.size,
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total > 0 ? Math.round((this.hits / total) * 1000) / 10 : 0,
    };
  }
}

export interface GatewayLogEntry {
  at: string;
  feature: string;
  tier: string;
  provider: string;
  model: string;
  latencyMs: number;
  estInputTokens: number;
  estOutputTokens: number;
  fallbackUsed: boolean;
  cached: boolean;
  ok: boolean;
  error?: string;
}

export class GatewayTelemetry {
  private readonly logs: GatewayLogEntry[] = [];
  private readonly maxLogs = 120;
  private dailySpendDay = '';
  private dailyEstimatedSpendUsd = 0;
  private readonly dailyUserCounts = new Map<string, { day: string; count: number }>();

  private currentDay(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private ensureDay(): void {
    const today = this.currentDay();
    if (this.dailySpendDay !== today) {
      this.dailySpendDay = today;
      this.dailyEstimatedSpendUsd = 0;
    }
  }

  estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
    const m = model.toLowerCase();
    // Conservative rough estimates per 1M tokens for spend ceiling protection
    if (m.includes('flash-lite') || m.includes(':free')) return (inputTokens * 0.1 + outputTokens * 0.4) / 1_000_000;
    if (m.includes('helium')) return (inputTokens * 0.25 + outputTokens * 1.2) / 1_000_000;
    if (m.includes('hydrogen')) return (inputTokens * 0.75 + outputTokens * 3.0) / 1_000_000;
    return (inputTokens * 1.0 + outputTokens * 4.0) / 1_000_000;
  }

  isOverGlobalCeiling(): boolean {
    this.ensureDay();
    const ceiling = Number(process.env.AI_DAILY_SPEND_CEILING_USD || '5');
    if (!Number.isFinite(ceiling) || ceiling <= 0) return false;
    return this.dailyEstimatedSpendUsd >= ceiling;
  }

  checkAndCountUserDailyCap(userKey: string, tier: PlanKey): { allowed: boolean; count: number; cap: number } {
    const today = this.currentDay();
    const cap = getPlanConfig(tier).dailyAiCap;
    const existing = this.dailyUserCounts.get(userKey);
    const count = existing && existing.day === today ? existing.count : 0;
    if (count >= cap) return { allowed: false, count, cap };
    return { allowed: true, count, cap };
  }

  incrementUserDailyCount(userKey: string): void {
    const today = this.currentDay();
    const existing = this.dailyUserCounts.get(userKey);
    const count = existing && existing.day === today ? existing.count + 1 : 1;
    this.dailyUserCounts.set(userKey, { day: today, count });
  }

  record(entry: GatewayLogEntry): void {
    this.ensureDay();
    if (entry.ok && !entry.cached && entry.provider !== 'quant_fallback') {
      this.dailyEstimatedSpendUsd += this.estimateCostUsd(
        entry.model,
        entry.estInputTokens,
        entry.estOutputTokens
      );
    }
    this.logs.unshift(entry);
    if (this.logs.length > this.maxLogs) this.logs.pop();
  }

  snapshot() {
    this.ensureDay();
    const okLogs = this.logs.filter((l) => l.ok && !l.cached);
    const avgLatencyMs =
      okLogs.length > 0
        ? Math.round(okLogs.reduce((s, l) => s + l.latencyMs, 0) / okLogs.length)
        : 0;
    const recentErrors = this.logs
      .filter((l) => !l.ok || l.fallbackUsed)
      .slice(0, 15)
      .map((l) => ({
        at: l.at,
        feature: l.feature,
        tier: l.tier,
        provider: l.provider,
        model: l.model,
        latencyMs: l.latencyMs,
        fallbackUsed: l.fallbackUsed,
        error: l.error || (l.fallbackUsed ? 'Fallback used' : 'Unknown error'),
      }));
    const ceiling = Number(process.env.AI_DAILY_SPEND_CEILING_USD || '5');
    return {
      avgLatencyMs,
      totalLogged: this.logs.length,
      totalInputTokens: this.logs.reduce((s, l) => s + l.estInputTokens, 0),
      totalOutputTokens: this.logs.reduce((s, l) => s + l.estOutputTokens, 0),
      dailySpendUsd: Number(this.dailyEstimatedSpendUsd.toFixed(4)),
      dailyCeilingUsd: Number.isFinite(ceiling) ? ceiling : 5,
      ceilingTriggered: this.isOverGlobalCeiling(),
      recentErrors,
      recentRequests: this.logs.slice(0, 20),
    };
  }
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text || '').length / 4));
}

export function isRetryableProviderError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('abort') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('overloaded')
  );
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const retries = opts.retries ?? 2;
  const baseDelayMs = opts.baseDelayMs ?? 350;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= retries || !isRetryableProviderError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 200);
      const delay = baseDelayMs * 2 ** attempt + jitter;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

export interface GatewayCallResult {
  text: string;
  provider: 'gemini' | 'groq' | 'openrouter';
  model: string;
  latencyMs: number;
  fallbackUsed: boolean;
  estInputTokens: number;
  estOutputTokens: number;
}

export class AiGateway {
  readonly circuit = new ProviderCircuitBreaker(3, 60_000);
  readonly cache = new AnalysisCache(300);
  readonly telemetry = new GatewayTelemetry();

  async generateText(params: {
    feature: string;
    tier: PlanKey;
    config: ProviderConfig;
    prompt: string;
    systemInstruction: string;
    timeoutMs?: number;
    jsonSchema?: Record<string, unknown>;
    jsonMode?: boolean;
    visionImage?: { mimeType: string; base64Data: string };
    fallbackMessages: OpenAiMessage[];
  }): Promise<GatewayCallResult> {
    const models = getGatewayModels();
    const planCfg = getPlanConfig(params.tier);
    const overCeiling = this.telemetry.isOverGlobalCeiling();
    const effectiveTier: PlanKey =
      overCeiling && params.tier !== 'Admin' ? 'Free' : params.tier;
    const primaryGeminiModel =
      effectiveTier === 'Free' && overCeiling ? models.free : pickModelForTier(effectiveTier, models);
    const timeoutMs = params.timeoutMs ?? (params.visionImage ? 14_000 : 12_000);
    const estInputTokens = estimateTokens(`${params.systemInstruction}\n${params.prompt}`);
    const startedAt = Date.now();

    const geminiModels = Array.from(
      new Set([primaryGeminiModel, models.fallbackGemini].filter(Boolean))
    );

    type AttemptTarget = { provider: 'gemini' | 'groq' | 'openrouter'; model: string };
    const chain: AttemptTarget[] = [];

    if (params.config.geminiKey?.trim()) {
      for (const m of geminiModels) {
        chain.push({ provider: 'gemini', model: m });
      }
    }
    if (params.config.groqKey?.trim()) {
      chain.push({
        provider: 'groq',
        model: params.visionImage ? models.groqVision : models.groqText,
      });
    }
    if (params.config.openrouterKey?.trim()) {
      chain.push({
        provider: 'openrouter',
        model: params.visionImage ? models.openrouterVision : models.openrouterText,
      });
    }

    if (chain.length === 0) {
      const err = new Error('No AI provider key is configured.');
      this.telemetry.record({
        at: new Date().toISOString(),
        feature: params.feature,
        tier: params.tier,
        provider: 'none',
        model: 'none',
        latencyMs: 0,
        estInputTokens,
        estOutputTokens: 0,
        fallbackUsed: false,
        cached: false,
        ok: false,
        error: err.message,
      });
      throw err;
    }

    let lastErr: unknown;
    let attemptIndex = 0;

    for (const target of chain) {
      if (this.circuit.isOpen(`${target.provider}:${target.model}`)) {
        attemptIndex += 1;
        continue;
      }
      const isFallback = attemptIndex > 0 || overCeiling;
      const attemptStart = Date.now();
      try {
        const text = await retryWithBackoff(
          () =>
            withTimeout(
              this.invokeTarget(target, {
                config: params.config,
                prompt: params.prompt,
                systemInstruction: params.systemInstruction,
                jsonSchema: params.jsonSchema,
                jsonMode: params.jsonMode,
                visionImage: params.visionImage,
                fallbackMessages: params.fallbackMessages,
                thinkingLevel: overCeiling ? 'minimal' : planCfg.thinkingLevel,
              }),
              timeoutMs,
              `${target.provider}/${target.model}`
            ),
          { retries: attemptIndex === 0 ? 1 : 0, baseDelayMs: 300 }
        );

        const latencyMs = Date.now() - startedAt;
        const estOutputTokens = estimateTokens(text);
        this.circuit.recordSuccess(`${target.provider}:${target.model}`);
        this.telemetry.record({
          at: new Date().toISOString(),
          feature: params.feature,
          tier: params.tier,
          provider: target.provider,
          model: target.model,
          latencyMs,
          estInputTokens,
          estOutputTokens,
          fallbackUsed: isFallback,
          cached: false,
          ok: true,
        });
        console.log(
          JSON.stringify({
            event: 'ai_gateway_ok',
            feature: params.feature,
            tier: params.tier,
            provider: target.provider,
            model: target.model,
            latencyMs,
            estInputTokens,
            estOutputTokens,
            fallbackUsed: isFallback,
          })
        );
        return {
          text,
          provider: target.provider,
          model: target.model,
          latencyMs,
          fallbackUsed: isFallback,
          estInputTokens,
          estOutputTokens,
        };
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        this.circuit.recordFailure(`${target.provider}:${target.model}`, msg);
        console.warn(
          JSON.stringify({
            event: 'ai_gateway_attempt_failed',
            feature: params.feature,
            provider: target.provider,
            model: target.model,
            elapsedMs: Date.now() - attemptStart,
            error: msg.slice(0, 180),
          })
        );
        attemptIndex += 1;
      }
    }

    const totalLatency = Date.now() - startedAt;
    const finalMsg = lastErr instanceof Error ? lastErr.message : 'All AI providers failed.';
    this.telemetry.record({
      at: new Date().toISOString(),
      feature: params.feature,
      tier: params.tier,
      provider: chain[chain.length - 1]?.provider || 'none',
      model: chain[chain.length - 1]?.model || 'none',
      latencyMs: totalLatency,
      estInputTokens,
      estOutputTokens: 0,
      fallbackUsed: true,
      cached: false,
      ok: false,
      error: finalMsg.slice(0, 220),
    });
    throw lastErr ?? new Error(finalMsg);
  }

  private async invokeTarget(
    target: { provider: 'gemini' | 'groq' | 'openrouter'; model: string },
    params: {
      config: ProviderConfig;
      prompt: string;
      systemInstruction: string;
      jsonSchema?: Record<string, unknown>;
      jsonMode?: boolean;
      visionImage?: { mimeType: string; base64Data: string };
      fallbackMessages: OpenAiMessage[];
      thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
    }
  ): Promise<string> {
    if (target.provider === 'gemini') {
      const apiKey = params.config.geminiKey?.trim();
      if (!apiKey) throw new Error('Gemini API key missing.');
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const supportsMinimal =
        target.model.includes('flash-lite') || target.model.includes('helium');
      const resolvedThinking =
        params.thinkingLevel === 'minimal' && !supportsMinimal
          ? 'low'
          : params.thinkingLevel;

      const input = params.visionImage
        ? [
            {
              type: 'image' as const,
              mime_type: params.visionImage.mimeType,
              data: params.visionImage.base64Data,
            },
            { type: 'text' as const, text: params.prompt },
          ]
        : params.prompt;

      const interaction = await ai.interactions.create({
        model: target.model,
        input,
        system_instruction: params.systemInstruction,
        generation_config: { thinking_level: resolvedThinking },
        ...(params.jsonSchema
          ? {
              response_format: {
                type: 'text' as const,
                mime_type: 'application/json' as const,
                schema: params.jsonSchema,
              },
            }
          : {}),
        store: false,
      });

      const text = interaction.output_text || '';
      if (!text.trim()) throw new Error(`Gemini (${target.model}) returned empty output.`);
      return text;
    }

    if (target.provider === 'groq') {
      return callOpenAiCompatibleText({
        provider: 'groq',
        apiKey: params.config.groqKey || '',
        appUrl: params.config.appUrl,
        model: target.model,
        messages: params.fallbackMessages,
        jsonMode: Boolean(params.jsonMode || params.jsonSchema),
        isVision: Boolean(params.visionImage),
      });
    }

    return callOpenAiCompatibleText({
      provider: 'openrouter',
      apiKey: params.config.openrouterKey || '',
      appUrl: params.config.appUrl,
      model: target.model,
      messages: params.fallbackMessages,
      jsonMode: false,
      isVision: Boolean(params.visionImage),
    });
  }
}
