import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  buildPersonalizedSystemInstruction,
  callOpenAiCompatibleText,
  extractJsonObject,
  formatProviderError,
  getAvailableProviders,
  GROQ_TEXT_MODEL,
  GROQ_VISION_MODEL,
  OPENROUTER_FREE_MODEL,
  shouldFallbackFromGemini,
  streamOpenAiCompatibleChat,
  type ChatTurn,
  type OpenAiMessage,
  type PersonalizationConfig,
  type ProviderConfig,
} from './server/aiRouter.ts';
import {
  fetchUserEntitlement,
  incrementFirestoreUsage,
  verifyFirebaseBearerToken,
  type VerifiedFirebaseUser,
} from './server/firebaseAuth.ts';
import {
  resolveEffectiveTier,
  TIER_LIMITS,
  UsageLimiter,
  type EffectiveTier,
  type UsageKind,
} from './server/rateLimit.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const usageLimiter = new UsageLimiter();

const BRIVS_SYSTEM_INSTRUCTION = `You are BRIVS AI, a calm, capable, and approachable AI workspace assistant created by Brivs.

Identity rules:
- Always identify yourself as BRIVS AI (created by Brivs) when asked who you are or what made you. Never refer to yourself as ChatGPT, Claude, or a third-party assistant.
- Be natural and helpful without bragging or turning every reply into an ad about Brivs.

Communication rules:
- Make powerful AI feel effortless for everyday people who may be new to AI, while still giving clear, structured depth to experienced users.
- Avoid unnecessary technical jargon unless the user asks for technical details.
- When a user shares an idea (like starting a brand, planning a project, or learning something new), help turn that idea into concrete next steps, outlines, or plans they can act on immediately.
- Format responses cleanly using readable headings, short paragraphs, and bullet lists.`;

interface AccessGuardContext {
  key: string;
  tier: EffectiveTier;
  kind: UsageKind;
  verifiedUser: VerifiedFirebaseUser | null;
}

async function authorizeAiRequest(
  req: Request,
  res: Response,
  kind: UsageKind
): Promise<AccessGuardContext | null> {
  let verifiedUser: VerifiedFirebaseUser | null = null;

  if (req.headers.authorization) {
    try {
      verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch {
      res.status(401).json({ error: 'Your session expired. Please sign in with Google again.' });
      return null;
    }
  }

  let tier: EffectiveTier = 'Guest';
  let persistedMessages = 0;
  let persistedAnalyses = 0;

  if (verifiedUser) {
    const entitlement = await fetchUserEntitlement(verifiedUser);
    tier = resolveEffectiveTier({
      isAuthenticated: true,
      email: verifiedUser.email,
      emailVerified: verifiedUser.emailVerified,
      plan: entitlement?.plan,
      subscriptionStatus: entitlement?.subscriptionStatus,
    });
    persistedMessages = entitlement?.messagesUsed ?? 0;
    persistedAnalyses = entitlement?.analysesUsed ?? 0;
  }

  const key = verifiedUser ? `uid:${verifiedUser.uid}` : `ip:${req.ip || 'unknown'}`;
  const limits = TIER_LIMITS[tier];

  const burstCheck = usageLimiter.checkAndConsumeBurst(key, limits.maxPerMinute);
  if (!burstCheck.allowed) {
    res.status(burstCheck.status).json({ error: burstCheck.error });
    return null;
  }

  const quotaCheck = usageLimiter.checkQuota({
    key,
    tier,
    kind,
    persistedMessages,
    persistedAnalyses,
  });
  if (!quotaCheck.allowed) {
    res.status(quotaCheck.status).json({ error: quotaCheck.error });
    return null;
  }

  return { key, tier, kind, verifiedUser };
}

function recordCompletedUsage(guard: AccessGuardContext): void {
  usageLimiter.recordUsage(guard.key, guard.kind);
  if (guard.verifiedUser) {
    void incrementFirestoreUsage(guard.verifiedUser, guard.kind);
  }
}

function getProviderConfig(): ProviderConfig {
  return {
    geminiKey: process.env.GEMINI_API_KEY,
    groqKey: process.env.GROQ_API_KEY,
    openrouterKey: process.env.OPENROUTER_API_KEY,
    appUrl: process.env.APP_URL,
  };
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildOpenAiMessages(
  history: ChatTurn[],
  userMessage: string,
  systemInstruction = BRIVS_SYSTEM_INSTRUCTION
): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [
    { role: 'system', content: systemInstruction },
  ];
  for (const item of history) {
    if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
    messages.push({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.content.slice(0, 12000),
    });
  }
  messages.push({ role: 'user', content: userMessage.slice(0, 12000) });
  return messages;
}

async function runTextWithFallback(params: {
  geminiRun: (ai: GoogleGenAI) => Promise<string>;
  fallbackMessages: OpenAiMessage[];
  jsonMode?: boolean;
  visionImage?: { mimeType: string; base64Data: string };
}): Promise<string> {
  const config = getProviderConfig();
  const providers = getAvailableProviders(config);
  if (providers.length === 0) {
    throw new Error('No AI provider key is configured.');
  }

  let lastErr: unknown;

  for (const provider of providers) {
    try {
      if (provider === 'gemini' && config.geminiKey) {
        const ai = getGeminiClient(config.geminiKey);
        return await params.geminiRun(ai);
      }
      if (provider === 'groq' && config.groqKey) {
        const model = params.visionImage ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL;
        return await callOpenAiCompatibleText({
          provider: 'groq',
          apiKey: config.groqKey,
          appUrl: config.appUrl,
          model,
          messages: params.fallbackMessages,
          jsonMode: params.jsonMode,
        });
      }
      if (provider === 'openrouter' && config.openrouterKey) {
        return await callOpenAiCompatibleText({
          provider: 'openrouter',
          apiKey: config.openrouterKey,
          appUrl: config.appUrl,
          model: OPENROUTER_FREE_MODEL,
          messages: params.fallbackMessages,
          jsonMode: false,
        });
      }
    } catch (err) {
      lastErr = err;
      if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
        throw err;
      }
    }
  }

  throw lastErr ?? new Error('Unable to complete the AI request.');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const config = getProviderConfig();
    res.json({
      ok: true,
      service: 'BRIVS AI',
      providers: {
        gemini: Boolean(config.geminiKey?.trim()),
        groq: Boolean(config.groqKey?.trim()),
        openrouter: Boolean(config.openrouterKey?.trim()),
      },
    });
  });

  // 1. Conversational Chat (SSE Streaming with Gemini primary + Groq/OpenRouter free fallback)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const { messages, message, personalization } = req.body as {
        messages?: ChatTurn[];
        message?: string;
        personalization?: PersonalizationConfig;
      };

      const trimmedMessage = typeof message === 'string' ? message.trim() : '';
      if (!trimmedMessage) {
        res.status(400).json({ error: 'Please enter a message.' });
        return;
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const providers = getAvailableProviders(config);
      if (providers.length === 0) {
        const { status, message: errMsg } = formatProviderError(
          new Error('No AI key configured.'),
          config
        );
        res.status(status).json({ error: errMsg });
        return;
      }

      const history = Array.isArray(messages) ? messages.slice(-14) : [];
      let headersOpened = false;
      const openSseHeaders = () => {
        if (!headersOpened) {
          res.setHeader('Content-Type', 'text/event-stream');
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Connection', 'keep-alive');
          headersOpened = true;
        }
      };

      let lastErr: unknown;
      let completed = false;

      for (const provider of providers) {
        let wroteDelta = false;
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            const inputBlocks: Array<
              | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
              | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
            > = [];

            for (const item of history) {
              if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
              if (item.role === 'assistant') {
                inputBlocks.push({
                  type: 'model_output',
                  content: [{ type: 'text', text: item.content.slice(0, 12000) }],
                });
              } else {
                inputBlocks.push({
                  type: 'user_input',
                  content: [{ type: 'text', text: item.content.slice(0, 12000) }],
                });
              }
            }
            inputBlocks.push({
              type: 'user_input',
              content: [{ type: 'text', text: trimmedMessage.slice(0, 12000) }],
            });

            const stream = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: inputBlocks,
              system_instruction: systemInstruction,
              stream: true,
              store: false,
            });

            for await (const event of stream) {
              if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
                openSseHeaders();
                wroteDelta = true;
                res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
              }
            }
            completed = true;
            break;
          }

          if (provider === 'groq' && config.groqKey) {
            await streamOpenAiCompatibleChat({
              provider: 'groq',
              apiKey: config.groqKey,
              appUrl: config.appUrl,
              model: GROQ_TEXT_MODEL,
              messages: buildOpenAiMessages(history, trimmedMessage, systemInstruction),
              onDelta: (delta) => {
                openSseHeaders();
                wroteDelta = true;
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              },
            });
            completed = true;
            break;
          }

          if (provider === 'openrouter' && config.openrouterKey) {
            await streamOpenAiCompatibleChat({
              provider: 'openrouter',
              apiKey: config.openrouterKey,
              appUrl: config.appUrl,
              model: OPENROUTER_FREE_MODEL,
              messages: buildOpenAiMessages(history, trimmedMessage, systemInstruction),
              onDelta: (delta) => {
                openSseHeaders();
                wroteDelta = true;
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              },
            });
            completed = true;
            break;
          }
        } catch (err) {
          lastErr = err;
          if (wroteDelta) {
            throw err;
          }
          if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
            throw err;
          }
        }
      }

      if (!completed) {
        throw lastErr ?? new Error('Unable to complete the AI request.');
      }

      recordCompletedUsage(guard);
      openSseHeaders();
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      } else {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  // 2. Make Something (Structured Project & Idea Builder)
  app.post('/api/ai/make', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { category, idea, audience, tone, personalization } = req.body as {
        category?: string;
        idea?: string;
        audience?: string;
        tone?: string;
        personalization?: PersonalizationConfig;
      };

      if (!idea || !idea.trim()) {
        res.status(400).json({ error: 'Please describe what you want to create.' });
        return;
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const prompt = `Build a complete, ready-to-use ${String(category || 'project').slice(0, 80)} blueprint for the following idea.
Idea: ${idea.trim().slice(0, 2000)}
Target audience: ${audience?.trim().slice(0, 300) || 'Everyday customers'}
Style / Tone: ${tone?.trim().slice(0, 200) || 'Clean, confident, approachable'}

Make it practical, inspiring, and easy to act on right away.`;

      const jsonSchemaInstruction = `${prompt}

Respond strictly with valid JSON matching this shape:
{
  "title": "string",
  "tagline": "string",
  "summary": "string",
  "sections": [
    { "heading": "string", "body": "string", "bullets": ["string"] }
  ],
  "nextSteps": ["string"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: systemInstruction,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  tagline: { type: 'string' },
                  summary: { type: 'string' },
                  sections: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        heading: { type: 'string' },
                        body: { type: 'string' },
                        bullets: {
                          type: 'array',
                          items: { type: 'string' },
                        },
                      },
                      required: ['heading', 'body', 'bullets'],
                    },
                  },
                  nextSteps: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['title', 'tagline', 'summary', 'sections', 'nextSteps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: jsonSchemaInstruction },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject(rawText);
      recordCompletedUsage(guard);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 3. Workflow Builder (Generate repeatable step-by-step workflow)
  app.post('/api/ai/workflow-generate', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { goal, category } = req.body as { goal?: string; category?: string };
      if (!goal || !goal.trim()) {
        res.status(400).json({ error: 'Describe what you want this workflow to accomplish.' });
        return;
      }

      const prompt = `Create a clear, practical 5-to-7 step checklist workflow for this goal: "${goal.trim().slice(0, 600)}". Category: "${category?.trim().slice(0, 80) || 'Productivity'}". Each step should be concrete and written in plain human language.`;
      const jsonInstruction = `${prompt}

Respond strictly with valid JSON matching this shape:
{
  "title": "string",
  "category": "string",
  "steps": ["string"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  category: { type: 'string' },
                  steps: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['title', 'category', 'steps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${BRIVS_SYSTEM_INSTRUCTION}\nReturn valid JSON only.` },
          { role: 'user', content: jsonInstruction },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject(rawText);
      recordCompletedUsage(guard);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 4. Assist on a single workflow step
  app.post('/api/ai/workflow-step', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const { workflowTitle, workflowGoal, stepTitle } = req.body as {
        workflowTitle?: string;
        workflowGoal?: string;
        stepTitle?: string;
      };

      if (!stepTitle?.trim()) {
        res.status(400).json({ error: 'Step title is required.' });
        return;
      }

      const prompt = `Help me complete this workflow step.
Workflow: ${(workflowTitle || 'Workspace Workflow').slice(0, 200)}
Overall Goal: ${(workflowGoal || 'Get things done cleanly').slice(0, 500)}
Current Step: ${stepTitle.trim().slice(0, 300)}

Provide a concise, actionable draft or checklist I can immediately use to finish this step.`;

      const guidance = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ guidance });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 5. Trading & Markets — AI Research Brief from Historical CSV Metrics
  app.post('/api/ai/analyze-market', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { metrics, observations, scenarioA, scenarioB } = req.body as {
        metrics?: Record<string, unknown>;
        observations?: string;
        scenarioA?: { title?: string; supporting?: string; contradicting?: string; missing?: string };
        scenarioB?: { title?: string; supporting?: string; contradicting?: string; missing?: string };
      };

      if (!metrics) {
        res.status(400).json({ error: 'Market summary metrics are required.' });
        return;
      }

      const prompt = `Analyze the following historical market data summary and user notes to produce a disciplined, objective Research Brief.
Important boundaries: This is historical educational chart analysis only. Do NOT issue buy/sell signals, price guarantees, or financial advice.

Metrics:
${JSON.stringify(metrics, null, 2).slice(0, 8000)}

User Observations:
${observations?.trim().slice(0, 2000) || 'None provided'}

Competing Scenarios:
- Scenario A (${scenarioA?.title || 'Bullish / Continuation'}): Supporting: ${scenarioA?.supporting || 'N/A'} | Contradicting: ${scenarioA?.contradicting || 'N/A'} | Missing: ${scenarioA?.missing || 'N/A'}
- Scenario B (${scenarioB?.title || 'Bearish / Mean Reversion'}): Supporting: ${scenarioB?.supporting || 'N/A'} | Contradicting: ${scenarioB?.contradicting || 'N/A'} | Missing: ${scenarioB?.missing || 'N/A'}

Structure the brief with:
1. Technical Snapshot (trend, moving averages, momentum RSI, volatility ATR, volume context)
2. Balanced Interpretation (weighing Scenario A vs Scenario B)
3. Key Questions & Invalidation Levels to Watch
4. Process Reminder`;

      const brief = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ brief });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 6. Trading & Markets — Paper-Trade Journal AI Process Review
  app.post('/api/ai/review-trades', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { stats, trades } = req.body as {
        stats?: Record<string, unknown>;
        trades?: Array<Record<string, unknown>>;
      };

      if (!Array.isArray(trades) || trades.length === 0) {
        res.status(400).json({ error: 'Log at least one simulated trade before running a review.' });
        return;
      }

      const prompt = `Review this paper-trading journal for process discipline, setup consistency, and risk habits. Remember this is simulated practice data.

Summary Stats:
${JSON.stringify(stats || {}, null, 2).slice(0, 4000)}

Recent Simulated Trades (up to 25):
${JSON.stringify(trades.slice(0, 25), null, 2).slice(0, 12000)}

Provide:
1. What is working well in the execution
2. Recurring patterns or blind spots
3. Three concrete process adjustments for the next 10 paper trades`;

      const review = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: prompt,
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      });

      recordCompletedUsage(guard);
      res.json({ review });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 7. Research Anything (Google Search Grounded when Gemini is active, full synthesis on fallback)
  app.post('/api/ai/research', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { topic, angle } = req.body as { topic?: string; angle?: string };
      if (!topic || !topic.trim()) {
        res.status(400).json({ error: 'Please enter a topic or question to research.' });
        return;
      }

      const prompt = `Research this topic thoroughly and organize your findings clearly for someone who wants fast, reliable answers:
Topic: ${topic.trim().slice(0, 500)}
Focus / Angle: ${angle?.trim().slice(0, 400) || 'Balanced overview, key takeaways, comparisons, and practical next steps'}

Structure with:
- Executive Summary
- Key Findings
- Practical Comparison / Trade-offs
- Recommended Next Steps`;

      const providers = getAvailableProviders(config);
      if (providers.length === 0) {
        const { status, message } = formatProviderError(new Error('No AI key configured.'), config);
        res.status(status).json({ error: message });
        return;
      }

      let lastErr: unknown;
      for (const provider of providers) {
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            const interaction = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: prompt,
              system_instruction: BRIVS_SYSTEM_INSTRUCTION,
              tools: [{ type: 'google_search' }],
              store: false,
            });

            const sourcesMap = new Map<string, { url: string; title: string }>();
            for (const step of interaction.steps ?? []) {
              if (step.type === 'model_output') {
                for (const block of step.content ?? []) {
                  if (block.type === 'text') {
                    for (const ann of block.annotations ?? []) {
                      if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                        sourcesMap.set(ann.url, {
                          url: ann.url,
                          title: ann.title || ann.url,
                        });
                      }
                    }
                  }
                }
              }
            }

            recordCompletedUsage(guard);
            res.json({
              report: interaction.output_text || '',
              sources: Array.from(sourcesMap.values()),
            });
            return;
          }

          if (provider === 'groq' && config.groqKey) {
            const report = await callOpenAiCompatibleText({
              provider: 'groq',
              apiKey: config.groqKey,
              appUrl: config.appUrl,
              model: GROQ_TEXT_MODEL,
              messages: [
                {
                  role: 'system',
                  content: `${BRIVS_SYSTEM_INSTRUCTION}\nBe transparent about facts and never invent fake URLs.`,
                },
                { role: 'user', content: prompt },
              ],
            });
            recordCompletedUsage(guard);
            res.json({ report, sources: [] });
            return;
          }

          if (provider === 'openrouter' && config.openrouterKey) {
            const report = await callOpenAiCompatibleText({
              provider: 'openrouter',
              apiKey: config.openrouterKey,
              appUrl: config.appUrl,
              model: OPENROUTER_FREE_MODEL,
              messages: [
                {
                  role: 'system',
                  content: `${BRIVS_SYSTEM_INSTRUCTION}\nBe transparent about facts and never invent fake URLs.`,
                },
                { role: 'user', content: prompt },
              ],
            });
            recordCompletedUsage(guard);
            res.json({ report, sources: [] });
            return;
          }
        } catch (err) {
          lastErr = err;
          if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
            throw err;
          }
        }
      }

      throw lastErr ?? new Error('Unable to complete research.');
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 8. Work With Files (File Intelligence: Text, CSV, JSON, MD, PDF, Images)
  app.post('/api/ai/analyze-file', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { fileName, mimeType, textContent, base64Data, question } = req.body as {
        fileName?: string;
        mimeType?: string;
        textContent?: string;
        base64Data?: string;
        question?: string;
      };

      const promptText = `Analyze the uploaded file "${(fileName || 'document').slice(0, 120)}" and answer the user's request clearly in plain, helpful language.
User Request: ${question?.trim().slice(0, 1000) || 'Summarize this file simply, extract the key takeaways, and list practical action items.'}`;

      const multimodalBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      let fallbackMessages: OpenAiMessage[] = [];
      let visionImage: { mimeType: string; base64Data: string } | undefined;

      if (base64Data && mimeType) {
        if (mimeType.startsWith('image/')) {
          multimodalBlocks.push({
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          });
          visionImage = { mimeType, base64Data };
          fallbackMessages = [
            { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
            {
              role: 'user',
              content: [
                { type: 'text', text: promptText },
                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } },
              ],
            },
          ];
        } else {
          multimodalBlocks.push({
            type: 'document',
            mime_type: mimeType,
            data: base64Data,
          });
        }
        multimodalBlocks.push({
          type: 'text',
          text: promptText,
        });
      } else if (textContent && textContent.trim()) {
        const fullPrompt = `${promptText}\n\n--- FILE CONTENT ---\n${textContent.slice(0, 60000)}`;
        multimodalBlocks.push({
          type: 'text',
          text: fullPrompt,
        });
        fallbackMessages = [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          { role: 'user', content: fullPrompt },
        ];
      } else {
        res.status(400).json({ error: 'Please upload a file or load the sample document first.' });
        return;
      }

      if (base64Data && mimeType && !mimeType.startsWith('image/') && !config.geminiKey?.trim()) {
        res.status(422).json({
          error: 'Binary PDF files require an active Gemini key. Please upload TXT, MD, CSV, JSON, or an image screenshot instead.',
        });
        return;
      }

      const providers = getAvailableProviders(config);
      if (providers.length === 0) {
        const { status, message } = formatProviderError(new Error('No AI key configured.'), config);
        res.status(status).json({ error: message });
        return;
      }

      let lastErr: unknown;
      for (const provider of providers) {
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            const interaction = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: multimodalBlocks,
              system_instruction: BRIVS_SYSTEM_INSTRUCTION,
              store: false,
            });
            recordCompletedUsage(guard);
            res.json({ analysis: interaction.output_text || '' });
            return;
          }

          if (fallbackMessages.length === 0) {
            throw new Error(
              'PDF binary analysis is not available on the text fallback provider. Try TXT, MD, CSV, JSON, or an image screenshot.'
            );
          }

          if (provider === 'groq' && config.groqKey) {
            const analysis = await callOpenAiCompatibleText({
              provider: 'groq',
              apiKey: config.groqKey,
              appUrl: config.appUrl,
              model: visionImage ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL,
              messages: fallbackMessages,
            });
            recordCompletedUsage(guard);
            res.json({ analysis });
            return;
          }

          if (provider === 'openrouter' && config.openrouterKey) {
            const analysis = await callOpenAiCompatibleText({
              provider: 'openrouter',
              apiKey: config.openrouterKey,
              appUrl: config.appUrl,
              model: OPENROUTER_FREE_MODEL,
              messages: fallbackMessages,
            });
            recordCompletedUsage(guard);
            res.json({ analysis });
            return;
          }
        } catch (err) {
          lastErr = err;
          if (provider === 'gemini' && !shouldFallbackFromGemini(err)) {
            throw err;
          }
        }
      }

      throw lastErr ?? new Error('Unable to analyze this file.');
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BRIVS AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BRIVS AI server:', err);
  process.exit(1);
});
