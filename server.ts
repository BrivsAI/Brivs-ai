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
  generateFluxImageWithHf,
  generateImageWithOpenRouter,
  getAvailableProviders,
  GROQ_TEXT_MODEL,
  GROQ_VISION_MODEL,
  OPENROUTER_FREE_MODEL,
  OPENROUTER_FREE_VISION_MODEL,
  resolveAspectDimensions,
  sanitizeSvgOutput,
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
- Never claim "I cannot generate images" or direct users to third-party generators like DALL-E or Midjourney. BRIVS AI includes a built-in Image Studio (with downloadable PNG & SVG graphic creation and optional AI diffusion photos) and inline image creation inside Ask Anything chat.
- Know BRIVS AI's built-in workspaces: Ask Anything (multimodal chat + inline image creation), Make Something (project & brand blueprints), Image Studio (PNG/SVG graphics & diffusion photos), Notes, Email & Ops (Foundable-style notes with AI specialist roles, AI email composer, client CRM pipeline, and executive daily briefs), Get Things Done (step-by-step workflows), Trading & Markets (technical charts, backtesting, position sizing, chart screenshot vision, watchlist gameplan, paper journal), Research Anything, Work With Files, and Screen Copilot (live tab/screen vision).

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
    hfToken: process.env.HF_TOKEN,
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
          model: params.visionImage ? OPENROUTER_FREE_VISION_MODEL : OPENROUTER_FREE_MODEL,
          messages: params.fallbackMessages,
          jsonMode: false,
          isVision: Boolean(params.visionImage),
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
        hf: Boolean(config.hfToken?.trim()),
      },
      capabilities: {
        imageGraphic: Boolean(
          config.geminiKey?.trim() || config.groqKey?.trim() || config.openrouterKey?.trim()
        ),
        imagePhoto: Boolean(config.hfToken?.trim() || config.openrouterKey?.trim()),
        vision: Boolean(
          config.geminiKey?.trim() || config.groqKey?.trim() || config.openrouterKey?.trim()
        ),
      },
    });
  });

  // 1. Conversational Chat (SSE Streaming with Gemini primary + Groq/OpenRouter free fallback)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const { messages, message, personalization, imageBase64, imageMimeType } = req.body as {
        messages?: ChatTurn[];
        message?: string;
        personalization?: PersonalizationConfig;
        imageBase64?: string;
        imageMimeType?: string;
      };

      const trimmedMessage = typeof message === 'string' ? message.trim() : '';
      if (!trimmedMessage) {
        res.status(400).json({ error: 'Please enter a message.' });
        return;
      }

      const hasImage = Boolean(
        typeof imageBase64 === 'string' &&
          imageBase64.trim() &&
          typeof imageMimeType === 'string' &&
          imageMimeType.startsWith('image/')
      );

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

      const buildChatOpenAiMessages = (): OpenAiMessage[] => {
        if (!hasImage || !imageBase64 || !imageMimeType) {
          return buildOpenAiMessages(history, trimmedMessage, systemInstruction);
        }
        const base = buildOpenAiMessages(history, trimmedMessage, systemInstruction);
        base.pop();
        base.push({
          role: 'user',
          content: [
            { type: 'text', text: trimmedMessage.slice(0, 12000) },
            { type: 'image_url', image_url: { url: `data:${imageMimeType};base64,${imageBase64}` } },
          ],
        });
        return base;
      };

      let lastErr: unknown;
      let completed = false;

      for (const provider of providers) {
        let wroteDelta = false;
        try {
          if (provider === 'gemini' && config.geminiKey) {
            const ai = getGeminiClient(config.geminiKey);
            const inputBlocks: Array<
              | {
                  type: 'user_input';
                  content: Array<
                    | { type: 'text'; text: string }
                    | { type: 'image'; mime_type: string; data: string }
                  >;
                }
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

            const currentUserContent: Array<
              | { type: 'text'; text: string }
              | { type: 'image'; mime_type: string; data: string }
            > = [{ type: 'text', text: trimmedMessage.slice(0, 12000) }];
            if (hasImage && imageBase64 && imageMimeType) {
              currentUserContent.push({
                type: 'image',
                mime_type: imageMimeType,
                data: imageBase64,
              });
            }

            inputBlocks.push({
              type: 'user_input',
              content: currentUserContent,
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
              model: hasImage ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL,
              messages: buildChatOpenAiMessages(),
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
              model: hasImage ? OPENROUTER_FREE_VISION_MODEL : OPENROUTER_FREE_MODEL,
              messages: buildChatOpenAiMessages(),
              isVision: hasImage,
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

  // 9. Image Studio — Prompt Enhancer (Groq / Gemini / OpenRouter)
  app.post('/api/ai/enhance-prompt', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'message');
      if (!guard) return;

      const { idea, style, mode } = req.body as {
        idea?: string;
        style?: string;
        mode?: string;
      };
      if (!idea || !idea.trim()) {
        res.status(400).json({ error: 'Enter a short image idea first.' });
        return;
      }

      const prompt = `Rewrite this image idea into a vivid, crystal-clear visual description (2-3 sentences max, no preamble, no quotes).
Idea: ${idea.trim().slice(0, 600)}
Style: ${style?.trim().slice(0, 120) || 'Modern editorial'}
Output type: ${mode === 'photo' ? 'Photorealistic scene or product photography' : 'Clean layered graphic / logo / illustration'}
Include composition, lighting/depth, focal point, and color balance.`;

      const enhancedPrompt = await runTextWithFallback({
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
      res.json({ enhancedPrompt: enhancedPrompt.trim() });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 10. Image Studio — AI Vector & Brand Graphic (works on Groq/Gemini/OpenRouter) + FLUX Photo (HF_TOKEN)
  app.post('/api/ai/generate-image', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { prompt, mode, style, aspectRatio, palette, personalization, fallbackToGraphic } = req.body as {
        prompt?: string;
        mode?: 'graphic' | 'photo';
        style?: string;
        aspectRatio?: string;
        palette?: string;
        personalization?: PersonalizationConfig;
        fallbackToGraphic?: boolean;
      };

      const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please describe the image you want to create.' });
        return;
      }

      const dims = resolveAspectDimensions(aspectRatio);

      if (mode === 'photo') {
        const fullPhotoPrompt = `${cleanPrompt.slice(0, 1200)}, ${style?.trim() || 'studio photography'}, ${palette?.trim() || 'balanced natural color grading'}, crisp focus`;

        if (config.hfToken?.trim()) {
          const dataUrl = await generateFluxImageWithHf({
            hfToken: config.hfToken,
            prompt: fullPhotoPrompt,
            width: dims.width,
            height: dims.height,
          });
          recordCompletedUsage(guard);
          res.json({
            kind: 'raster',
            dataUrl,
            width: dims.width,
            height: dims.height,
            aspectRatio: dims.label,
          });
          return;
        }

        if (config.openrouterKey?.trim()) {
          try {
            const dataUrl = await generateImageWithOpenRouter({
              openrouterKey: config.openrouterKey,
              appUrl: config.appUrl,
              prompt: fullPhotoPrompt,
              aspectRatio: dims.label,
            });
            recordCompletedUsage(guard);
            res.json({
              kind: 'raster',
              dataUrl,
              width: dims.width,
              height: dims.height,
              aspectRatio: dims.label,
            });
            return;
          } catch (orErr) {
            if (!fallbackToGraphic) {
              const errMsg = orErr instanceof Error ? orErr.message : String(orErr);
              res.status(422).json({
                error: `OpenRouter diffusion could not render a raster photo (${errMsg.slice(0, 160)}). OpenRouter image models require paid credits on your OpenRouter account, or add a free HF_TOKEN—or switch to "AI Graphic · PNG/SVG" which works right away at $0.`,
              });
              return;
            }
          }
        } else if (!fallbackToGraphic) {
          res.status(422).json({
            error:
              'Photorealistic diffusion images need either an OPENROUTER_API_KEY (with image credits) or a free HF_TOKEN. Switch to "AI Graphic · PNG/SVG" mode to generate downloadable images immediately at $0.',
          });
          return;
        }
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        `You are an elite vector graphic designer and brand illustrator inside BRIVS AI. Output ONLY valid, self-contained SVG markup (<svg ...>...</svg>) with zero markdown commentary.`,
        personalization
      );

      const svgPrompt = `Design a high-craft, multi-layered vector artwork in pure SVG.
Subject: ${cleanPrompt.slice(0, 1200)}
Style: ${style?.trim().slice(0, 120) || 'Modern studio graphic'}
Color Palette: ${palette?.trim().slice(0, 120) || 'Deep slate, electric blue, crisp white, warm gold highlights'}
Canvas viewBox: "0 0 ${dims.width} ${dims.height}" (aspect ratio ${dims.label})

Strict design rules:
- Output ONLY the raw <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}">...</svg> code (no markdown fences, no commentary).
- Keep the artwork concise and clean (around 15 to 40 layered <defs>, <linearGradient>/<radialGradient>, <rect>, <circle>, <polygon>, and <path> elements) so </svg> completes cleanly.
- Fill the entire canvas cleanly with a styled background <rect width="${dims.width}" height="${dims.height}" .../>.
- Do NOT include <script>, <foreignObject>, external image links, or inline event handlers.`;

      const requestSvg = async (promptText: string) =>
        runTextWithFallback({
          geminiRun: async (ai) => {
            const interaction = await ai.interactions.create({
              model: 'gemini-4-hydrogen',
              input: promptText,
              system_instruction: systemInstruction,
              store: false,
            });
            return interaction.output_text || '';
          },
          fallbackMessages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: promptText },
          ],
        });

      const rawSvg = await requestSvg(svgPrompt);
      let sanitized: { svg: string; width: number; height: number };
      try {
        sanitized = sanitizeSvgOutput(rawSvg, dims.width, dims.height);
      } catch {
        const retryPrompt = `Return ONLY valid XML starting directly with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}"> and ending with </svg>. Draw a clean, stylish illustration with gradients and bold shapes for: ${cleanPrompt.slice(0, 400)}. Max 25 elements, zero prose.`;
        const retrySvg = await requestSvg(retryPrompt);
        sanitized = sanitizeSvgOutput(retrySvg, dims.width, dims.height);
      }

      recordCompletedUsage(guard);
      res.json({
        kind: 'svg',
        svg: sanitized.svg,
        width: sanitized.width,
        height: sanitized.height,
        aspectRatio: dims.label,
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 11. Trading & Markets — Chart Screenshot Vision Analysis
  app.post('/api/ai/analyze-chart-image', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { imageBase64, mimeType, symbol, timeframe, question } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        symbol?: string;
        timeframe?: string;
        question?: string;
      };

      if (!imageBase64 || !mimeType || !mimeType.startsWith('image/')) {
        res.status(400).json({ error: 'Upload or paste a chart screenshot image first.' });
        return;
      }

      const promptText = `Analyze this trading chart screenshot for educational market structure study.
Symbol: ${symbol?.trim().slice(0, 30) || 'From chart'}
Timeframe: ${timeframe?.trim().slice(0, 30) || 'From chart'}
Trader Question: ${question?.trim().slice(0, 800) || 'Identify trend structure, visible support/resistance zones, momentum clues, and balanced Bull vs Bear invalidation levels.'}

Boundaries: Educational technical analysis only. Do NOT issue financial advice, buy/sell commands, or guaranteed outcomes.`;

      const analysis = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: [
              { type: 'image', mime_type: mimeType, data: imageBase64 },
              { type: 'text', text: promptText },
            ],
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
          });
          return interaction.output_text || '';
        },
        fallbackMessages: [
          { role: 'system', content: BRIVS_SYSTEM_INSTRUCTION },
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
            ],
          },
        ],
        visionImage: { mimeType, base64Data: imageBase64 },
      });

      recordCompletedUsage(guard);
      res.json({ analysis });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 12. Trading & Markets — AI Backtest Strategy Critique
  app.post('/api/ai/backtest-review', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { strategyName, symbol, stats, recentTrades } = req.body as {
        strategyName?: string;
        symbol?: string;
        stats?: Record<string, unknown>;
        recentTrades?: Array<Record<string, unknown>>;
      };

      if (!stats) {
        res.status(400).json({ error: 'Run a strategy simulation before requesting an AI critique.' });
        return;
      }

      const prompt = `Critique this simulated historical backtest for educational strategy research (not live trading advice).
Strategy: ${strategyName || 'Rule-based test'}
Dataset: ${symbol || 'Historical CSV'}

Backtest Metrics:
${JSON.stringify(stats, null, 2).slice(0, 4000)}

Sample Simulated Trades:
${JSON.stringify((recentTrades || []).slice(0, 20), null, 2).slice(0, 8000)}

Provide:
1. Strengths & Edge Assessment (profit factor, win/loss payoff asymmetry)
2. Drawdown & Overfitting Risks (sample size, regime dependency)
3. Three concrete refinements to test next on out-of-sample data`;

      const critique = await runTextWithFallback({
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
      res.json({ critique });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 13. Trading & Markets — AI Multi-Ticker Watchlist Session Gameplan
  app.post('/api/ai/watchlist-plan', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { items, marketNotes } = req.body as {
        items?: Array<Record<string, unknown>>;
        marketNotes?: string;
      };

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Add at least one symbol to your watchlist first.' });
        return;
      }

      const prompt = `Organize a disciplined Pre-Market / Session Watchlist Gameplan from the trader's own levels and bias notes. Educational planning only—do not issue buy/sell calls.

Market Context Notes:
${marketNotes?.trim().slice(0, 1200) || 'None provided'}

Watchlist Items:
${JSON.stringify(items.slice(0, 20), null, 2).slice(0, 8000)}

Structure with:
1. Priority Focus List (which tickers have clearest levels/invalidation)
2. Key If-Then Scenarios per ticker (confirmation vs invalidation)
3. Risk & Discipline Reminders for the session`;

      const plan = await runTextWithFallback({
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
      res.json({ plan });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 14. Screen & Tab Copilot — Live Display Snapshot Vision Analysis
  app.post('/api/ai/analyze-screen', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { imageBase64, mimeType, focusMode, goal } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        focusMode?: 'assist' | 'trading' | 'tasks';
        goal?: string;
      };

      if (!imageBase64 || !mimeType || !mimeType.startsWith('image/')) {
        res.status(400).json({ error: 'Share your screen or browser tab and capture a frame first.' });
        return;
      }

      const modeInstruction =
        focusMode === 'trading'
          ? 'Focus on visible charts, price levels, indicators, timeframes, order/risk panels, and structural invalidation (educational analysis only).'
          : focusMode === 'tasks'
          ? 'Extract actionable tasks, open loops, deadlines, or data rows visible on screen into clear checklist steps.'
          : 'Describe what is visible in the shared browser tab or window and give exact, plain-English next steps the user should click or do.';

      const promptText = `You are BRIVS Screen Copilot observing a frame from the user's shared browser tab or desktop window.
Mode: ${modeInstruction}
User Goal: ${goal?.trim().slice(0, 800) || 'Inspect what is on screen and guide me on the best next steps.'}

Respond strictly with valid JSON matching this shape:
{
  "summary": "1-2 sentence overview of what is currently on screen",
  "observations": ["bullet 1", "bullet 2", "bullet 3"],
  "nextActions": ["exact step 1", "exact step 2", "exact step 3"],
  "workflowTitle": "short title if turned into a workflow",
  "workflowSteps": ["actionable checklist step 1", "actionable checklist step 2"]
}`;

      const rawText = await runTextWithFallback({
        geminiRun: async (ai) => {
          const interaction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: [
              { type: 'image', mime_type: mimeType, data: imageBase64 },
              { type: 'text', text: promptText },
            ],
            system_instruction: BRIVS_SYSTEM_INSTRUCTION,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  summary: { type: 'string' },
                  observations: { type: 'array', items: { type: 'string' } },
                  nextActions: { type: 'array', items: { type: 'string' } },
                  workflowTitle: { type: 'string' },
                  workflowSteps: { type: 'array', items: { type: 'string' } },
                },
                required: ['summary', 'observations', 'nextActions', 'workflowTitle', 'workflowSteps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${BRIVS_SYSTEM_INSTRUCTION}\nReturn valid JSON only.` },
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
            ],
          },
        ],
        jsonMode: true,
        visionImage: { mimeType, base64Data: imageBase64 },
      });

      const parsed = extractJsonObject(rawText);
      recordCompletedUsage(guard);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 15. Notes & Specialist Colleague Assist (Summarize, Action Items, Polish, Critique)
  app.post('/api/ai/workspace-assist', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { role, title, content, personalization } = req.body as {
        role?: 'summarizer' | 'actions' | 'editor' | 'critic';
        title?: string;
        content?: string;
        personalization?: PersonalizationConfig;
      };

      if (!content || !content.trim()) {
        res.status(400).json({ error: 'Write some note content first.' });
        return;
      }

      const roleInstructions: Record<string, string> = {
        summarizer: 'Act as the Summarizer colleague: produce a sharp executive summary and 3-5 key takeaways.',
        actions: 'Act as the Planner colleague: extract concrete, ordered next action items ready to turn into a workflow.',
        editor: 'Act as the Editor colleague: rewrite and elevate this note into crisp, structured, client-ready prose.',
        critic: 'Act as the Critic colleague: point out blind spots, assumptions, risks, and 3 questions to resolve next.',
      };

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );
      const prompt = `${roleInstructions[role || 'summarizer'] || roleInstructions.summarizer}

Note Title: ${title?.trim().slice(0, 200) || 'Untitled Note'}
Note Content:
${content.trim().slice(0, 14000)}

Respond strictly with valid JSON matching this shape:
{
  "result": "markdown formatted output",
  "steps": ["optional short action item 1", "optional short action item 2"]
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
                  result: { type: 'string' },
                  steps: { type: 'array', items: { type: 'string' } },
                },
                required: ['result', 'steps'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: prompt },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject<{ result?: string; steps?: string[] }>(rawText);
      recordCompletedUsage(guard);
      res.json({
        result: parsed.result || '',
        steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 16. AI Email & Outreach Studio
  app.post('/api/ai/draft-email', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const {
        mode,
        recipientName,
        recipientContext,
        goal,
        tone,
        currentSubject,
        currentBody,
        personalization,
      } = req.body as {
        mode?: 'draft' | 'shorter' | 'warmer' | 'followup';
        recipientName?: string;
        recipientContext?: string;
        goal?: string;
        tone?: string;
        currentSubject?: string;
        currentBody?: string;
        personalization?: PersonalizationConfig;
      };

      const promptGoal = goal?.trim() || currentBody?.trim();
      if (!promptGoal) {
        res.status(400).json({ error: 'Describe the email goal or write a draft to refine.' });
        return;
      }

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const modeDirective =
        mode === 'shorter'
          ? 'Rewrite the existing email draft to be concise, punchy, and half the length while keeping all value.'
          : mode === 'warmer'
          ? 'Rewrite the existing email draft with a warmer, more personable, human-first tone.'
          : mode === 'followup'
          ? 'Write a polite, high-converting follow-up email plus a short 2nd touch (Day 5) option in the followUpNote field.'
          : 'Write a clear, natural, persuasive email tailored to the recipient and goal.';

      const prompt = `${modeDirective}
Recipient Name: ${recipientName?.trim().slice(0, 120) || 'Client / Contact'}
Recipient / Business Context: ${recipientContext?.trim().slice(0, 600) || 'General business contact'}
Email Goal: ${goal?.trim().slice(0, 1200) || 'Refine existing draft'}
Preferred Tone: ${tone?.trim().slice(0, 120) || 'Warm, clear, professional'}
${currentSubject ? `Current Subject: ${currentSubject.slice(0, 200)}` : ''}
${currentBody ? `Current Draft:\n${currentBody.slice(0, 4000)}` : ''}

Respond strictly with valid JSON matching this shape:
{
  "subject": "primary recommended subject line",
  "altSubjects": ["alternative subject 1", "alternative subject 2"],
  "body": "clean email body ready to send with greeting and sign-off",
  "followUpTip": "optional 1-2 sentence follow-up suggestion"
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
                  subject: { type: 'string' },
                  altSubjects: { type: 'array', items: { type: 'string' } },
                  body: { type: 'string' },
                  followUpTip: { type: 'string' },
                },
                required: ['subject', 'altSubjects', 'body', 'followUpTip'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: prompt },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject<{
        subject?: string;
        altSubjects?: string[];
        body?: string;
        followUpTip?: string;
      }>(rawText);
      recordCompletedUsage(guard);
      res.json({
        subject: parsed.subject || 'Following up',
        altSubjects: Array.isArray(parsed.altSubjects) ? parsed.altSubjects : [],
        body: parsed.body || '',
        followUpTip: parsed.followUpTip || '',
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, config);
      res.status(status).json({ error: message });
    }
  });

  // 17. Executive Daily Brief (Synthesizes Notes, Workflows, Clients & Trades)
  app.post('/api/ai/daily-brief', async (req: Request, res: Response) => {
    const config = getProviderConfig();
    try {
      const guard = await authorizeAiRequest(req, res, 'analysis');
      if (!guard) return;

      const { notes, workflows, clients, journalSummary, personalization } = req.body as {
        notes?: Array<{ title?: string; category?: string; snippet?: string }>;
        workflows?: Array<{ title?: string; pendingSteps?: string[] }>;
        clients?: Array<{ name?: string; stage?: string; nextFollowUp?: string }>;
        journalSummary?: Record<string, unknown>;
        personalization?: PersonalizationConfig;
      };

      const systemInstruction = buildPersonalizedSystemInstruction(
        BRIVS_SYSTEM_INSTRUCTION,
        personalization
      );

      const prompt = `Prepare an executive Daily Brief (like an AI Chief of Staff / Foundable brief) based on the user's live workspace snapshot.

Notes (${Array.isArray(notes) ? notes.length : 0}):
${JSON.stringify((notes || []).slice(0, 10), null, 2).slice(0, 3000)}

Active Workflows (${Array.isArray(workflows) ? workflows.length : 0}):
${JSON.stringify((workflows || []).slice(0, 8), null, 2).slice(0, 3000)}

Clients & Leads (${Array.isArray(clients) ? clients.length : 0}):
${JSON.stringify((clients || []).slice(0, 12), null, 2).slice(0, 3000)}

Trading Journal Snapshot:
${JSON.stringify(journalSummary || {}, null, 2).slice(0, 1500)}

Respond strictly with valid JSON matching this shape:
{
  "headline": "concise 1-sentence brief focus",
  "briefMarkdown": "structured markdown brief with Priorities, Client Outreach, and Execution Focus",
  "topPriorities": ["priority 1", "priority 2", "priority 3"]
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
                  headline: { type: 'string' },
                  briefMarkdown: { type: 'string' },
                  topPriorities: { type: 'array', items: { type: 'string' } },
                },
                required: ['headline', 'briefMarkdown', 'topPriorities'],
              },
            },
          });
          return interaction.output_text || '{}';
        },
        fallbackMessages: [
          { role: 'system', content: `${systemInstruction}\nReturn valid JSON only.` },
          { role: 'user', content: prompt },
        ],
        jsonMode: true,
      });

      const parsed = extractJsonObject<{
        headline?: string;
        briefMarkdown?: string;
        topPriorities?: string[];
      }>(rawText);
      recordCompletedUsage(guard);
      res.json({
        headline: parsed.headline || 'Daily Workspace Brief',
        briefMarkdown: parsed.briefMarkdown || '',
        topPriorities: Array.isArray(parsed.topPriorities) ? parsed.topPriorities : [],
      });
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
