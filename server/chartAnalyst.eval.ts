import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { AiGateway } from './aiGateway.ts';
import {
  buildCompactAnalystPrompt,
  buildQuantFallbackAnalysis,
  CHART_ANALYSIS_JSON_SCHEMA,
  computeServerChartSummary,
  findBannedPhrases,
  findUngroundedNumbers,
  validateStructuredChartAnalysis,
} from './chartAnalyst.ts';
import { extractJsonObject } from './aiRouter.ts';
import type { MarketCandle } from '../src/utils/tradingEngine.ts';

interface FixtureCase {
  id: string;
  symbol: string;
  timeframe: string;
  candles: MarketCandle[];
}

const LATENCY_TARGET_MS = Number(process.env.EVAL_LATENCY_TARGET_MS || '12000');

async function main() {
  const fixturePath = path.resolve(process.cwd(), 'server/fixtures/candles.json');
  const fixtures = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as FixtureCase[];
  const useLiveAi = process.argv.includes('--live');
  const gateway = new AiGateway();

  let failures = 0;
  for (const fx of fixtures) {
    const t0 = Date.now();
    const summary = computeServerChartSummary(fx.candles, fx.symbol, fx.timeframe);
    let analysis = buildQuantFallbackAnalysis(summary);
    let mode = 'quant_fallback';

    if (useLiveAi) {
      const prompt = buildCompactAnalystPrompt({ summary, preset: 'explain_move' });
      try {
        const res = await gateway.generateText({
          feature: 'eval_chart_analyst',
          tier: 'Standard',
          config: {
            geminiKey: process.env.GEMINI_API_KEY,
            groqKey: process.env.GROQ_API_KEY,
            openrouterKey: process.env.OPENROUTER_API_KEY,
            appUrl: process.env.APP_URL,
          },
          prompt,
          systemInstruction: 'Concise trading technical analyst. Strict JSON only. Match supplied numbers exactly.',
          jsonSchema: CHART_ANALYSIS_JSON_SCHEMA,
          jsonMode: true,
          timeoutMs: LATENCY_TARGET_MS,
          fallbackMessages: [
            { role: 'system', content: 'Concise trading technical analyst. Return strict JSON only.' },
            { role: 'user', content: prompt },
          ],
        });
        const parsed = extractJsonObject(res.text);
        const check = validateStructuredChartAnalysis(parsed, summary);
        if (!check.valid) {
          console.error(`FAIL [${fx.id}] schema/style:`, check.errors);
          failures += 1;
          continue;
        }
        analysis = check.data;
        mode = `${res.provider}/${res.model}`;
      } catch (err) {
        console.warn(`WARN [${fx.id}] live call failed, checking fallback:`, err instanceof Error ? err.message : err);
      }
    }

    const elapsedMs = Date.now() - t0;
    const ungrounded = findUngroundedNumbers(analysis, summary);
    const banned = findBannedPhrases(
      [
        analysis.summary,
        ...analysis.evidence,
        analysis.invalidation,
        ...analysis.risks,
        analysis.confidence.reason,
      ].join(' ')
    );

    const issues: string[] = [];
    if (ungrounded.length > 0) issues.push(`ungrounded numbers: ${ungrounded.join(', ')}`);
    if (banned.length > 0) issues.push(`banned phrases: ${banned.join(', ')}`);
    if (elapsedMs > LATENCY_TARGET_MS) issues.push(`latency ${elapsedMs}ms > ${LATENCY_TARGET_MS}ms`);
    if (summary.thinData && analysis.confidence.level !== 'low') {
      issues.push(`thin data fixture expected low confidence, got ${analysis.confidence.level}`);
    }

    if (issues.length > 0) {
      failures += 1;
      console.error(`FAIL [${fx.id}] (${mode}, ${elapsedMs}ms): ${issues.join(' | ')}`);
    } else {
      console.log(`PASS [${fx.id}] (${mode}, ${elapsedMs}ms) bias=${analysis.bias} conf=${analysis.confidence.level}`);
    }
  }

  if (failures > 0) {
    process.exit(1);
  }
}

void main();
