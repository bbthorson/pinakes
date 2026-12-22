/**
 * Native Cloudflare Workers AI adapter for Pinakes DecisionScorer.
 * Calls `env.AI.run(model, ...)` directly with zero external HTTP hop,
 * guarded by a daily KV call quota (`MAX_DAILY_CLEF_CALLS`), and optionally a
 * daily quota per caller DID (`MAX_DAILY_CLEF_CALLS_PER_DID`): Clef runs on the
 * operator's account even when the caller pays for the writer, so one chatty
 * bot must not be able to spend the whole day's budget.
 */
import {
  buildClefRequest,
  parseClefResponse,
  type DecisionScoreRequest,
  type DecisionScorer,
  type ScoredAnswer,
} from '@bbthorson/pinakes';
import type { AiBinding } from './types.ts';

export interface WorkersAiClefOptions {
  ai: AiBinding;
  model: string;
  kv?: KVNamespace;
  maxDailyCalls?: number;
  /** The verified caller DID, for the per-DID quota. */
  subject?: string;
  /** Daily cap per caller DID. Unset or 0: no per-DID cap. */
  maxDailyCallsPerDid?: number;
}

export class WorkersAiClefScorer implements DecisionScorer {
  public readonly name: string;
  private readonly ai: AiBinding;
  private readonly model: string;
  private readonly kv?: KVNamespace;
  private readonly maxDailyCalls: number;
  private readonly subject?: string;
  private readonly maxDailyCallsPerDid: number;

  constructor(options: WorkersAiClefOptions) {
    this.ai = options.ai;
    this.model = options.model;
    this.name = `workers-ai:${options.model}`;
    this.kv = options.kv;
    this.maxDailyCalls = options.maxDailyCalls ?? 500;
    this.subject = options.subject;
    this.maxDailyCallsPerDid = options.maxDailyCallsPerDid ?? 0;
  }

  private async checkAndIncrementQuota(): Promise<void> {
    if (!this.kv) return;
    const today = new Date().toISOString().slice(0, 10);
    const counters: { key: string; max: number; label: string }[] = [];
    if (this.maxDailyCalls > 0) counters.push({ key: `clef_usage:${today}`, max: this.maxDailyCalls, label: 'Daily Workers AI Clef quota reached' });
    if (this.maxDailyCallsPerDid > 0) {
      // A per-DID cap with no DID to count against would never bind; refuse.
      if (!this.subject) throw new Error('Per-DID Clef quota is set but the caller has no DID.');
      counters.push({
        key: `clef_usage:${this.subject}:${today}`,
        max: this.maxDailyCallsPerDid,
        label: `Daily Workers AI Clef quota for ${this.subject} reached`,
      });
    }
    // Check every counter before bumping any, so a refused call costs nothing.
    const counts = await Promise.all(counters.map(async (c) => parseInt((await this.kv!.get(c.key)) ?? '0', 10) || 0));
    for (const [i, c] of counters.entries()) {
      if (counts[i] >= c.max) throw new Error(`${c.label} (${counts[i]}/${c.max} calls on ${today}).`);
    }
    await Promise.all(counters.map((c, i) => this.kv!.put(c.key, String(counts[i] + 1), { expirationTtl: 60 * 60 * 48 })));
  }

  async score(request: DecisionScoreRequest): Promise<ScoredAnswer[]> {
    if (request.questions.length === 0) return [];
    if (request.questions.length > 64) {
      throw new Error(`Clef supports at most 64 questions per pass; received ${request.questions.length}.`);
    }

    await this.checkAndIncrementQuota();

    const model = request.model ?? this.model;
    // The same request the CLI's HTTP scorer sends (`buildClefRequest`): the
    // binding takes the model's input schema as is, so the invented
    // `{ context, questions: [...] }` shape failed here exactly as it did
    // over HTTP.
    const payload = buildClefRequest(request, model);

    const result = await this.ai.run(model, payload);
    return parseClefResponse(result, request.questions);
  }
}
