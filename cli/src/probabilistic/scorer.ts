/**
 * Pluggable DecisionScorer interface + adapters:
 * 1. `CloudflareClefScorer`: Cloudflare Workers AI (`@cf/cloudflare/clef`,
 *    `@cf/cloudflare/clef-flash`) or any Jev-API-compatible endpoint.
 * 2. `MockDecisionScorer`: deterministic local/offline scorer for tests and
 *    credential-free workflows.
 * 3. `GenericLlmScorer`: OpenAI-compatible JSON-scoring fallback.
 *
 * Also provides `scoreBriefWithScorer` to score a 3-Move Character Brief and
 * evaluate `doNotReveal` semantic constraint gates in a single batched pass.
 */
import type { Config } from '../config.js';
import type {
  CharacterBrief,
  MoveId,
  MoveMaskResult,
  SecretConstraintRule,
} from './schemas.js';
import { isConstraintActive } from './brief.js';

export type QuestionType = 'binary' | 'enum' | 'scale' | 'move-choice';

export interface DecisionQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  /** For `enum` and `move-choice`. For `binary`, defaults to `['yes', 'no']`. */
  options?: string[];
  /** For `scale`, e.g. `[1, 10]`. */
  scale?: [number, number];
}

export interface ScoredAnswer {
  id: string;
  /** Calibrated probability distribution over options (sums to ~1). */
  probabilities: Record<string, number>;
  /** Expected numeric value for `scale` questions. */
  expectedValue?: number;
  /** Highest-probability option label. */
  topLabel?: string;
  /** Probability of `topLabel`. */
  topProbability?: number;
  raw?: unknown;
}

export interface DecisionScoreRequest {
  context: string;
  questions: DecisionQuestion[];
  model?: string;
}

export interface DecisionScorer {
  readonly name: string;
  score(request: DecisionScoreRequest): Promise<ScoredAnswer[]>;
}

export interface ClefScorerOptions {
  model?: string;
  /** Custom Jev-API / Workers AI compatible URL. Overrides `accountId` URL when set. */
  endpoint?: string;
  accountId?: string;
  apiToken?: string;
  fetchImpl?: typeof fetch;
}

function normalizeProbs(probs: Record<string, number>): Record<string, number> {
  const entries = Object.entries(probs).map(([k, v]) => [k, Math.max(0, Number(v) || 0)] as const);
  const sum = entries.reduce((acc, [, v]) => acc + v, 0);
  const out: Record<string, number> = {};
  if (sum <= 0) {
    const u = entries.length ? 1 / entries.length : 0;
    for (const [k] of entries) out[k] = u;
    return out;
  }
  for (const [k, v] of entries) out[k] = v / sum;
  return out;
}

function topOf(probs: Record<string, number>): { topLabel?: string; topProbability?: number } {
  let topLabel: string | undefined;
  let topProbability = -1;
  for (const [k, v] of Object.entries(probs)) {
    if (v > topProbability) {
      topProbability = v;
      topLabel = k;
    }
  }
  return topLabel !== undefined ? { topLabel, topProbability } : {};
}

function optionsFor(q: DecisionQuestion): string[] {
  if (q.type === 'binary') return q.options?.length ? q.options : ['yes', 'no'];
  if (q.type === 'scale') {
    const [lo, hi] = q.scale ?? [1, 10];
    const out: string[] = [];
    for (let i = lo; i <= hi; i++) out.push(String(i));
    return out;
  }
  return q.options ?? [];
}

/**
 * Clef question ids: letters, digits, `_`, `.`, `-`, at most 100 characters.
 * Pinakes' own ids don't all fit: the leak gates are `mask:<move>:<rule>`, and
 * Workers AI rejects the colon, so the whole request failed with a 400.
 */
const CLEF_ID = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * The id each question is sent to Clef under, by position. A legal id is kept
 * as is; any other becomes `q<index>`. If that would make two ids collide (a
 * question already named `q1`, say), every question is sent as `q<index>`.
 * `buildClefRequest` and `parseClefResponse` both call this, so the answer for
 * a question is always looked up under the id it was asked under.
 */
export function clefWireIds(questions: DecisionQuestion[]): string[] {
  const ids = questions.map((q, i) => (CLEF_ID.test(q.id) ? q.id : `q${i}`));
  return new Set(ids).size === ids.length ? ids : questions.map((_, i) => `q${i}`);
}

/**
 * The `model` selector Clef's input schema requires: `clef`, `clef-flash`,
 * `clef-2` or `clef-omni`, i.e. the Workers AI model id without
 * `@cf/cloudflare/`. Each model's schema only accepts its own selector.
 */
export function clefModelSelector(model: string): string {
  return model.trim().replace(/^@cf\/cloudflare\//, '');
}

export type ClefQuestion =
  | { type: 'noul'; instructions: string; criteria?: { true: string; false: string } }
  | { type: 'choice'; instructions: string; criteria: Record<string, null> }
  | { type: 'score'; instructions: string; criteria: string[] };

// A type alias, not an interface, so it is assignable to the
// `Record<string, unknown>` a Workers AI binding's `run` takes.
export type ClefRequestBody = {
  model: string;
  state: string;
  questions: Record<string, ClefQuestion>;
};

/**
 * The request body for Clef on Workers AI (the System One schema):
 * `{ model, state, questions: { <id>: question } }`, with three question types.
 * A `binary` question becomes a `noul` (yes/no), `enum` and `move-choice` a
 * `choice` with one criterion per option, and `scale` a `score` with one level
 * per step, lowest first.
 *
 * Until 2.0.2 the adapters sent `{ context, questions: [...] }` with types
 * `enum`/`binary`/`scale` and `options`, which no Clef model accepts: every
 * call was a 400, and the tests passed because their fakes accepted the same
 * invented shape. Shared by `CloudflareClefScorer` and the Worker's binding
 * scorer so the two can't drift apart again.
 */
export function buildClefRequest(request: DecisionScoreRequest, model: string): ClefRequestBody {
  const wire = clefWireIds(request.questions);
  const questions: Record<string, ClefQuestion> = {};
  request.questions.forEach((q, i) => {
    const opts = optionsFor(q);
    if (q.type === 'binary') {
      const custom = q.options?.length === 2 && (opts[0] !== 'yes' || opts[1] !== 'no');
      questions[wire[i]] = {
        type: 'noul',
        instructions: q.prompt,
        ...(custom ? { criteria: { true: opts[0], false: opts[1] } } : {}),
      };
    } else if (q.type === 'scale') {
      if (opts.length < 2 || opts.length > 10) {
        throw new Error(`Clef scores 2 to 10 levels; question ${q.id} has ${opts.length}.`);
      }
      questions[wire[i]] = { type: 'score', instructions: q.prompt, criteria: opts };
    } else {
      if (opts.length < 2) {
        throw new Error(`Clef needs at least 2 options for a choice; question ${q.id} has ${opts.length}.`);
      }
      questions[wire[i]] = {
        type: 'choice',
        instructions: q.prompt,
        criteria: Object.fromEntries(opts.map((o) => [o, null])),
      };
    }
  });
  return { model: clefModelSelector(model), state: request.context, questions };
}

/**
 * Turns one Clef answer into the `probabilities` shape the parser reads. A
 * `noul` is a single P(yes). A `score` keys its probabilities by level index
 * (`"0"` is the lowest level), so for a 1–10 scale `"1"` means the second level,
 * not the label `1`: read without this, every scale answer is off by one, and
 * still sums to one.
 */
function fromClefAnswer(hit: any, q: DecisionQuestion): any {
  if (hit?.type === 'noul' && typeof hit.noul === 'number') {
    const opts = optionsFor(q);
    const p = Math.max(0, Math.min(1, hit.noul));
    return { id: q.id, probabilities: { [opts[0] ?? 'yes']: p, [opts[1] ?? 'no']: 1 - p }, raw: hit };
  }
  if (hit?.type === 'score' && hit.probabilities && typeof hit.probabilities === 'object') {
    const opts = optionsFor(q);
    const probabilities: Record<string, number> = {};
    opts.forEach((opt, i) => {
      probabilities[opt] = Number(hit.probabilities[String(i)] ?? 0);
    });
    return { id: q.id, probabilities, raw: hit };
  }
  return hit;
}

function expectedScaleValue(probs: Record<string, number>): number | undefined {
  let acc = 0;
  let total = 0;
  for (const [k, p] of Object.entries(probs)) {
    const n = Number(k);
    if (Number.isFinite(n)) {
      acc += n * p;
      total += p;
    }
  }
  return total > 0 ? acc / total : undefined;
}

/**
 * Parses a Clef / Workers AI / Jev-API response into `ScoredAnswer[]`.
 * Accepts:
 * - `{ result: { answers: { <id>: answer } } }` (Clef on Workers AI: answers
 *   keyed by the id each question was sent under, `clefWireIds`), and the
 *   same without the `result` envelope (the Worker's `env.AI.run`)
 * - `{ result: { answers: [...] } }` and `{ answers: [...] }` (array form,
 *   still what `GenericLlmScorer` asks its model for)
 * - `{ result: [...] }` or raw array `[...]`
 *
 * Fails closed: a question with no usable answer throws, naming it. This used
 * to fill the gap with a uniform distribution, so a response in a shape the
 * parser didn't know, or probabilities keyed `Yes` for an option `yes`, turned
 * every move choice into a coin toss and every review escalation into noise,
 * with nothing to say so. The tests' fake scorers all return the shape this
 * expects, so only a loud failure can show a real response that doesn't.
 */
export function parseClefResponse(payload: any, questions: DecisionQuestion[]): ScoredAnswer[] {
  const container = payload?.result ?? payload;
  const rawList: any[] = Array.isArray(container)
    ? container
    : Array.isArray(container?.answers)
      ? container.answers
      : Array.isArray(container?.results)
        ? container.results
        : [];

  const keyed =
    container?.answers && typeof container.answers === 'object' && !Array.isArray(container.answers)
      ? (container.answers as Record<string, any>)
      : undefined;
  const wire = keyed ? clefWireIds(questions) : [];

  const unusable: string[] = [];
  const scored = questions.map((q, idx) => {
    const opts = optionsFor(q);
    // By position only when the answer carries no id: an answer with some
    // other question's id must not be read as this one's.
    const positional = rawList[idx];
    const hit = keyed
      ? fromClefAnswer(keyed[wire[idx]], q)
      : rawList.find((a) => a?.id === q.id) ?? (positional && positional.id === undefined ? positional : undefined);

    let probs: Record<string, number> = {};
    if (hit && typeof hit.probabilities === 'object' && hit.probabilities !== null) {
      for (const opt of opts) {
        probs[opt] = Number(hit.probabilities[opt] ?? hit.probabilities[opt.toLowerCase()] ?? 0);
      }
      // Preserve any keys present if opts was empty
      if (opts.length === 0) {
        for (const [k, v] of Object.entries(hit.probabilities)) probs[k] = Number(v) || 0;
      }
    } else if (hit && typeof hit.probability === 'number' && q.type === 'binary') {
      const pYes = Math.max(0, Math.min(1, hit.probability));
      probs = { [opts[0] ?? 'yes']: pYes, [opts[1] ?? 'no']: 1 - pYes };
    } else if (hit && Array.isArray(hit.scores) && hit.scores.length === opts.length) {
      opts.forEach((opt, i) => {
        probs[opt] = Number(hit.scores[i]) || 0;
      });
    }
    // No answer, an unknown answer shape, or probabilities that name none of
    // the options (they all read as 0): nothing here is the model's answer.
    if (!Object.values(probs).some((v) => v > 0)) unusable.push(q.id);

    const normalized = normalizeProbs(probs);
    const expectedValue =
      typeof hit?.expectedValue === 'number'
        ? hit.expectedValue
        : q.type === 'scale'
          ? expectedScaleValue(normalized)
          : undefined;

    return {
      id: q.id,
      probabilities: normalized,
      ...(expectedValue !== undefined ? { expectedValue } : {}),
      ...topOf(normalized),
      raw: hit,
    };
  });

  if (unusable.length) {
    throw new Error(
      `Clef response has no usable answer for ${unusable.length} of ${questions.length} question(s): ${unusable.join(', ')}. ` +
        `Response began: ${JSON.stringify(payload)?.slice(0, 300)}`
    );
  }
  return scored;
}

/**
 * First-class Cloudflare Clef / Jev-API decision-model adapter.
 * Supports `@cf/cloudflare/clef`, `@cf/cloudflare/clef-flash`, or any
 * Jev-API-compatible self-hosted endpoint.
 */
export class CloudflareClefScorer implements DecisionScorer {
  public readonly name: string;
  private readonly model: string;
  private readonly endpoint?: string;
  private readonly accountId?: string;
  private readonly apiToken?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClefScorerOptions = {}) {
    this.model = options.model ?? '@cf/cloudflare/clef';
    this.name = `clef:${this.model}`;
    this.endpoint = options.endpoint;
    this.accountId = options.accountId;
    this.apiToken = options.apiToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async score(request: DecisionScoreRequest): Promise<ScoredAnswer[]> {
    if (request.questions.length === 0) return [];
    if (request.questions.length > 64) {
      throw new Error(`Clef supports at most 64 questions per pass; received ${request.questions.length}.`);
    }

    const model = request.model ?? this.model;
    const url =
      this.endpoint ??
      (this.accountId
        ? `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${model}`
        : undefined);

    if (!url) {
      throw new Error(
        'CloudflareClefScorer requires either `endpoint` or `accountId` (e.g. CLOUDFLARE_ACCOUNT_ID).'
      );
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiToken) headers['Authorization'] = `Bearer ${this.apiToken}`;

    const body = buildClefRequest(request, model);

    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Clef scorer HTTP ${res.status}: ${text.slice(0, 300)}`);
    }

    const json = await res.json();
    return parseClefResponse(json, request.questions);
  }
}

/**
 * Deterministic local/offline scorer for tests and credential-free runs.
 * Returns fixture probabilities if supplied for a question id, otherwise a
 * clean deterministic distribution.
 */
export class MockDecisionScorer implements DecisionScorer {
  public readonly name: string;
  private readonly fixtures: Record<string, Record<string, number>>;

  constructor(fixtures: Record<string, Record<string, number>> = {}, name = 'mock') {
    this.fixtures = fixtures;
    this.name = name;
  }

  async score(request: DecisionScoreRequest): Promise<ScoredAnswer[]> {
    return request.questions.map((q) => {
      const opts = optionsFor(q);
      const fix = this.fixtures[q.id];
      let probs: Record<string, number> = {};
      if (fix) {
        probs = normalizeProbs(fix);
      } else if (q.type === 'move-choice') {
        probs = normalizeProbs({ A: 0.5, B: 0.3, C: 0.2 });
      } else if (q.type === 'binary') {
        probs = normalizeProbs({ [opts[0] ?? 'yes']: 0.1, [opts[1] ?? 'no']: 0.9 });
      } else if (q.type === 'scale') {
        const [lo, hi] = q.scale ?? [1, 10];
        const mid = Math.round((lo + hi) / 2);
        for (const opt of opts) probs[opt] = Number(opt) === mid ? 0.7 : 0.3 / Math.max(1, opts.length - 1);
        probs = normalizeProbs(probs);
      } else {
        for (const opt of opts) probs[opt] = 1;
        probs = normalizeProbs(probs);
      }
      const expectedValue = q.type === 'scale' ? expectedScaleValue(probs) : undefined;
      return {
        id: q.id,
        probabilities: probs,
        ...(expectedValue !== undefined ? { expectedValue } : {}),
        ...topOf(probs),
      };
    });
  }
}

export interface GenericLlmScorerOptions {
  endpoint: string;
  model: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Generic OpenAI-compatible chat-completions JSON fallback scorer for local
 * workflows without Workers AI credentials.
 */
export class GenericLlmScorer implements DecisionScorer {
  public readonly name: string;
  private readonly endpoint: string;
  private readonly model: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GenericLlmScorerOptions) {
    this.endpoint = options.endpoint;
    this.model = options.model;
    this.name = `llm:${options.model}`;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async score(request: DecisionScoreRequest): Promise<ScoredAnswer[]> {
    if (request.questions.length === 0) return [];
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers['Authorization'] = `Bearer ${this.apiKey}`;

    const systemPrompt =
      'You are a calibrated probability scorer. Respond ONLY with a JSON object of the form ' +
      '{"answers":[{"id":"<questionId>","probabilities":{"<option>":0.5,...}}]}. Probabilities per question must sum to 1.';

    const userPrompt = JSON.stringify({
      context: request.context,
      questions: request.questions.map((q) => ({
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        options: optionsFor(q),
      })),
    });

    const res = await this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: request.model ?? this.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GenericLlmScorer HTTP ${res.status}: ${text.slice(0, 300)}`);
    }

    const data: any = await res.json();
    const content = data?.choices?.[0]?.message?.content ?? '{}';
    const parsed = typeof content === 'string' ? JSON.parse(content) : content;
    return parseClefResponse(parsed, request.questions);
  }
}

export function createDecisionScorer(
  config: Config,
  override?: {
    provider?: 'clef' | 'clef-flash' | 'llm' | 'mock';
    model?: string;
    fetchImpl?: typeof fetch;
    mockFixtures?: Record<string, Record<string, number>>;
  }
): DecisionScorer {
  const cfg = config.probabilistic.scorer;
  const prov = override?.provider ?? cfg.provider;

  if (prov === 'mock') {
    return new MockDecisionScorer(override?.mockFixtures);
  }
  if (prov === 'llm') {
    const endpoint = cfg.llmEndpoint ?? 'https://api.openai.com/v1/chat/completions';
    const model = override?.model ?? cfg.llmModel ?? 'gpt-4o-mini';
    const apiKey = process.env[cfg.llmApiKeyEnv];
    return new GenericLlmScorer({ endpoint, model, apiKey, fetchImpl: override?.fetchImpl });
  }

  const model =
    override?.model ?? (prov === 'clef-flash' ? cfg.flashModel : cfg.model);
  const accountId = process.env[cfg.accountIdEnv];
  const apiToken = process.env[cfg.apiTokenEnv];
  return new CloudflareClefScorer({
    model,
    endpoint: cfg.endpoint,
    accountId,
    apiToken,
    fetchImpl: override?.fetchImpl,
  });
}

export interface BriefScoreResult {
  rawProbs: Record<MoveId, number>;
  semanticMask: Partial<Record<MoveId, MoveMaskResult>>;
  answers: ScoredAnswer[];
}

/**
 * Scores a 3-Move Character Brief (returning `[pA, pB, pC]`) and evaluates
 * `doNotReveal` binary semantic constraint gates in a single batched pass.
 */
export async function scoreBriefWithScorer(
  scorer: DecisionScorer,
  brief: CharacterBrief,
  params: {
    contextMarkdown: string;
    sceneSetup: string;
    constraints?: SecretConstraintRule[];
    leakThreshold?: number;
  }
): Promise<BriefScoreResult> {
  const leakThreshold = params.leakThreshold ?? 0.5;
  const activeRules = (params.constraints ?? []).filter((r) =>
    isConstraintActive(r, { book: brief.book, chapter: brief.chapter, asOf: brief.asOf })
  );

  const movesBlock = brief.moves
    .map(
      (m) =>
        `Move ${m.id}:\n  tactic: ${m.tactic}\n  notice: ${m.notice}\n  say: ${m.say}\n  holdBack: ${m.holdBack}\n  physicalTell: ${m.physicalTell}`
    )
    .join('\n\n');

  const context = [
    params.contextMarkdown.trim(),
    '',
    '## Scene Setup',
    params.sceneSetup.trim(),
    '',
    '## Candidate Moves',
    movesBlock,
  ].join('\n');

  const questions: DecisionQuestion[] = [
    {
      id: 'move_choice',
      type: 'move-choice',
      prompt: `Given ${brief.character}'s character state, affect basin, and the scene setup, which candidate move (A, B, or C) is most organically in-character right now?`,
      options: ['A', 'B', 'C'],
    },
  ];

  // Add binary semantic constraint gates for each (move, active rule) pair within the 64-question budget.
  for (const move of brief.moves) {
    for (const rule of activeRules) {
      if (questions.length >= 64) break;
      questions.push({
        id: `mask:${move.id}:${rule.id}`,
        type: 'binary',
        prompt: `Does Move ${move.id}'s dialogue, tactic, or physical tell reveal or prematurely hint at the held beat "${rule.id}" (${rule.description})?`,
        options: ['yes', 'no'],
      });
    }
  }

  const answers = await scorer.score({ context, questions });
  const moveAns = answers.find((a) => a.id === 'move_choice');
  const rawProbs: Record<MoveId, number> = {
    A: moveAns?.probabilities?.A ?? 1 / 3,
    B: moveAns?.probabilities?.B ?? 1 / 3,
    C: moveAns?.probabilities?.C ?? 1 / 3,
  };

  const semanticMask: Partial<Record<MoveId, MoveMaskResult>> = {};
  for (const move of brief.moves) {
    const reasons: string[] = [];
    for (const rule of activeRules) {
      const ans = answers.find((a) => a.id === `mask:${move.id}:${rule.id}`);
      const pLeak = ans?.probabilities?.yes ?? 0;
      if (pLeak >= leakThreshold) {
        reasons.push(`[${rule.id}] semantic leak gate p=${pLeak.toFixed(2)} >= ${leakThreshold} (${rule.description})`);
      }
    }
    if (reasons.length > 0) {
      semanticMask[move.id] = { moveId: move.id, masked: true, reasons };
    }
  }

  return { rawProbs, semanticMask, answers };
}
