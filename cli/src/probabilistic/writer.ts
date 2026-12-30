/**
 * The blind move writer (`pinakes moves`).
 *
 * Writes a character's three candidate moves from their brief prompt and
 * nothing else. Whoever writes the moves by hand has read the plan; a model
 * called here has read only the as-of bundle, so a move can't lean on what
 * the character doesn't know yet.
 *
 * Fails closed: no key, a refusal, a `max_tokens` stop or a reply that isn't
 * a valid brief is an error, never a retry or another writer. A brief whose
 * three moves are all masked by held-secret rules is an error too, so it
 * never reaches the sampler.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Config } from '../config.js';
import {
  CharacterBriefSchema,
  ReasoningEffortSchema,
  type CharacterBrief,
  type MoveId,
  type MoveMaskResult,
  type SecretConstraintRule,
} from './schemas.js';
import {
  evaluateDeterministicMask,
  renderWriterBriefPrompt,
  type CharacterBriefPromptBundle,
} from './brief.js';

export type WriterEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Dollars per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
}

/**
 * Anthropic list prices, standard tier, checked on `PRICES_CHECKED`. The
 * Batch API halves them. An estimate for a model not listed here reports
 * tokens without a cost.
 */
export const PRICES_CHECKED = '2026-11-03';
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-fable-5-2': { input: 8, output: 40 },
};

/**
 * Output tokens an estimate assumes per brief: about 350 for the three moves,
 * the rest thinking. Measured on hand-written briefs; `pinakes scene` records
 * the real figure in its manifest.
 */
export const ESTIMATED_OUTPUT_TOKENS = 1200;

const MOVE_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', enum: ['A', 'B', 'C'] },
    tactic: { type: 'string' },
    notice: { type: 'string' },
    say: { type: 'string' },
    holdBack: { type: 'string' },
    physicalTell: { type: 'string' },
  },
  required: ['id', 'tactic', 'notice', 'say', 'holdBack', 'physicalTell'],
  additionalProperties: false,
} as const;

/**
 * The structured-output schema the writer is held to. Only the moves: the
 * character, date, book and chapter come from the bundle, never the model.
 */
export const MOVES_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    moves: { type: 'array', items: MOVE_ITEM_SCHEMA },
  },
  required: ['moves'],
  additionalProperties: false,
} as const;

/** The parts of the Anthropic client the writer uses, so tests can pass a fake. */
export interface WriterClient {
  beta: {
    messages: {
      create(params: any): Promise<any>;
      countTokens(params: any): Promise<{ input_tokens: number }>;
    };
  };
}

export interface WriterSettings {
  model: string;
  effort: WriterEffort;
  maxTokens: number;
  fallbacks: boolean;
  apiKeyEnv: string;
}

export interface WriterUsage {
  inputTokens: number;
  outputTokens: number;
  /** Dollars, when the model is in `MODEL_PRICES`. */
  cost?: number;
}

export interface WriteMovesResult {
  ok: boolean;
  error?: string;
  brief?: CharacterBrief;
  /** The model that answered: differs from the request after a refusal fallback. */
  model?: string;
  usage?: WriterUsage;
  mask?: Record<MoveId, MoveMaskResult>;
}

export interface EstimateLine {
  character: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cost?: number;
}

export interface MovesEstimate {
  lines: EstimateLine[];
  inputTokens: number;
  outputTokens: number;
  cost?: number;
  /** The Batch API price. */
  batchCost?: number;
  pricesChecked: string;
}

const EFFORTS: readonly WriterEffort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Settings for one character: `--model` beats a matching `briefRouting`
 * rule, which beats `probabilistic.writer`. Routing's `none` effort has no
 * Anthropic equivalent and maps to `low`.
 */
export function resolveWriterSettings(
  config: Config,
  bundle: Pick<CharacterBriefPromptBundle, 'route'>,
  override: { model?: string; effort?: WriterEffort } = {}
): WriterSettings {
  const w = config.probabilistic.writer;
  const routed = bundle.route.reasoningEffort;
  const routedEffort: WriterEffort | undefined =
    routed === 'none' ? 'low' : routed && (EFFORTS as readonly string[]).includes(routed) ? (routed as WriterEffort) : undefined;
  return {
    model: override.model ?? bundle.route.model ?? w.model,
    effort: override.effort ?? routedEffort ?? w.effort,
    maxTokens: w.maxTokens,
    fallbacks: w.fallbacks,
    apiKeyEnv: w.apiKeyEnv,
  };
}

/** Builds the real client. No key in `apiKeyEnv` is an error, never a fallback. */
export function createWriterClient(apiKeyEnv: string): WriterClient {
  const apiKey = process.env[apiKeyEnv];
  if (!apiKey) {
    throw new Error(
      `No move writer key: set ${apiKeyEnv} (probabilistic.writer.apiKeyEnv), or write the moves files by hand.`
    );
  }
  return writerClientForKey(apiKey);
}

/**
 * Builds the real client from a key the caller holds, for a host that is
 * handed one per request (the hosted worker's `X-Anthropic-Key`) and must not
 * put it in its environment. An empty key is an error, never a fallback to
 * the SDK's own `ANTHROPIC_API_KEY` lookup: on a shared host that would bill
 * the operator for someone else's call.
 */
export function writerClientForKey(apiKey: string): WriterClient {
  if (!apiKey.trim()) throw new Error('No move writer key: the key given is empty.');
  return new Anthropic({ apiKey: apiKey.trim() }) as unknown as WriterClient;
}

export function priceFor(model: string, inputTokens: number, outputTokens: number): number | undefined {
  const p = MODEL_PRICES[model];
  if (!p) return undefined;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

function requestBody(prompt: string, settings: WriterSettings): Record<string, unknown> {
  return {
    model: settings.model,
    max_tokens: settings.maxTokens,
    ...(settings.fallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    output_config: {
      effort: settings.effort,
      format: { type: 'json_schema', schema: MOVES_OUTPUT_SCHEMA },
    },
    messages: [{ role: 'user', content: prompt }],
  };
}

/**
 * Turns three moves from any blind writer into a checked brief. The identity
 * fields come from the bundle, never the writer. Invalid moves, or three that
 * are all masked by held-secret rules, are an error.
 */
export function briefFromMoves(
  bundle: CharacterBriefPromptBundle,
  moves: unknown,
  rules: SecretConstraintRule[],
  audit: { model?: string; effort?: string } = {}
): { brief?: CharacterBrief; mask?: Record<MoveId, MoveMaskResult>; error?: string } {
  const name = bundle.character.displayName;
  const candidate = {
    character: name,
    asOf: bundle.asOf,
    book: bundle.book,
    chapter: bundle.chapter,
    ...(bundle.beatType ? { beatType: bundle.beatType } : {}),
    ...(audit.model ? { briefModel: audit.model } : {}),
    ...(ReasoningEffortSchema.safeParse(audit.effort).success ? { reasoningEffort: audit.effort } : {}),
    moves,
  };
  const checked = CharacterBriefSchema.safeParse(candidate);
  if (!checked.success) {
    const why = checked.error.issues.map((i) => `${i.path.join('.') || 'brief'}: ${i.message}`).join('; ');
    return { error: `${name}: the writer's reply is not a valid brief (${why}).` };
  }
  const brief = checked.data;
  const mask = evaluateDeterministicMask(brief, rules);
  if (mask.A.masked && mask.B.masked && mask.C.masked) {
    return { brief, mask, error: `${name}: all three written moves are masked by held-secret rules. Rewrite the moves.` };
  }
  return { brief, mask };
}

/**
 * Writes one character's brief. The request carries exactly
 * `renderCharacterBriefPrompt(bundle)` as its only message: no system prompt,
 * no plan, no other character.
 */
export async function writeCharacterMoves(
  client: WriterClient,
  bundle: CharacterBriefPromptBundle,
  settings: WriterSettings,
  rules: SecretConstraintRule[]
): Promise<WriteMovesResult> {
  const prompt = renderWriterBriefPrompt(bundle);
  const name = bundle.character.displayName;
  let response: any;
  try {
    response = await client.beta.messages.create(requestBody(prompt, settings));
  } catch (e: any) {
    return { ok: false, error: `${name}: the writer call failed: ${e?.message ?? String(e)}` };
  }

  const model: string = response?.model ?? settings.model;
  const usage: WriterUsage = {
    inputTokens: response?.usage?.input_tokens ?? 0,
    outputTokens: response?.usage?.output_tokens ?? 0,
  };
  const cost = priceFor(model, usage.inputTokens, usage.outputTokens);
  if (cost !== undefined) usage.cost = cost;

  if (response?.stop_reason === 'refusal') {
    const category = response?.stop_details?.category;
    return { ok: false, model, usage, error: `${name}: the writer refused${category ? ` (${category})` : ''}.` };
  }
  if (response?.stop_reason === 'max_tokens') {
    return {
      ok: false,
      model,
      usage,
      error: `${name}: the writer hit max_tokens (${settings.maxTokens}) before finishing. Raise probabilistic.writer.maxTokens.`,
    };
  }

  const text = (response?.content ?? [])
    .filter((b: any) => b?.type === 'text')
    .map((b: any) => b.text)
    .join('');
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, model, usage, error: `${name}: the writer's reply was not JSON.` };
  }

  const { brief, mask, error } = briefFromMoves(bundle, parsed?.moves, rules, { model, effort: settings.effort });
  if (error) return { ok: false, model, usage, error, ...(brief ? { brief } : {}), ...(mask ? { mask } : {}) };
  return { ok: true, brief, model, usage, mask };
}

/**
 * Counts each brief's input tokens with the token-counting endpoint and
 * prices them. Makes no generation call.
 */
export async function estimateMoves(
  client: WriterClient,
  items: { bundle: CharacterBriefPromptBundle; settings: WriterSettings }[]
): Promise<MovesEstimate> {
  const lines: EstimateLine[] = [];
  for (const { bundle, settings } of items) {
    const body = requestBody(renderWriterBriefPrompt(bundle), settings);
    const counted = await client.beta.messages.countTokens({
      model: body.model,
      messages: body.messages,
      output_config: { format: (body.output_config as any).format },
    });
    const line: EstimateLine = {
      character: bundle.character.displayName,
      model: settings.model,
      inputTokens: counted.input_tokens,
      outputTokens: ESTIMATED_OUTPUT_TOKENS,
    };
    const cost = priceFor(settings.model, line.inputTokens, line.outputTokens);
    if (cost !== undefined) line.cost = cost;
    lines.push(line);
  }
  const inputTokens = lines.reduce((n, l) => n + l.inputTokens, 0);
  const outputTokens = lines.reduce((n, l) => n + l.outputTokens, 0);
  const priced = lines.every((l) => l.cost !== undefined);
  const cost = priced ? lines.reduce((n, l) => n + (l.cost ?? 0), 0) : undefined;
  return {
    lines,
    inputTokens,
    outputTokens,
    ...(cost !== undefined ? { cost, batchCost: cost / 2 } : {}),
    pricesChecked: PRICES_CHECKED,
  };
}

export function renderEstimateMarkdown(est: MovesEstimate): string {
  const money = (n?: number) => (n === undefined ? 'unpriced' : `$${n.toFixed(4)}`);
  const out = [
    '| Character | Model | Input tokens | Output tokens (assumed) | Cost |',
    '|---|---|---:|---:|---:|',
    ...est.lines.map(
      (l) => `| ${l.character} | \`${l.model}\` | ${l.inputTokens} | ${l.outputTokens} | ${money(l.cost)} |`
    ),
    `| **Total** | | ${est.inputTokens} | ${est.outputTokens} | ${money(est.cost)} |`,
    '',
    `Batch API: ${money(est.batchCost)}. Output assumes ${ESTIMATED_OUTPUT_TOKENS} tokens a brief, thinking included. Prices checked ${est.pricesChecked}.`,
  ];
  return out.join('\n') + '\n';
}
