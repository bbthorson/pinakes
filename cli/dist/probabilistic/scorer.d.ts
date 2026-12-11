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
import type { CharacterBrief, MoveId, MoveMaskResult, SecretConstraintRule } from './schemas.js';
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
/**
 * The id each question is sent to Clef under, by position. A legal id is kept
 * as is; any other becomes `q<index>`. If that would make two ids collide (a
 * question already named `q1`, say), every question is sent as `q<index>`.
 * `buildClefRequest` and `parseClefResponse` both call this, so the answer for
 * a question is always looked up under the id it was asked under.
 */
export declare function clefWireIds(questions: DecisionQuestion[]): string[];
/**
 * The `model` selector Clef's input schema requires: `clef`, `clef-flash`,
 * `clef-2` or `clef-omni`, i.e. the Workers AI model id without
 * `@cf/cloudflare/`. Each model's schema only accepts its own selector.
 */
export declare function clefModelSelector(model: string): string;
export type ClefQuestion = {
    type: 'noul';
    instructions: string;
    criteria?: {
        true: string;
        false: string;
    };
} | {
    type: 'choice';
    instructions: string;
    criteria: Record<string, null>;
} | {
    type: 'score';
    instructions: string;
    criteria: string[];
};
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
export declare function buildClefRequest(request: DecisionScoreRequest, model: string): ClefRequestBody;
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
export declare function parseClefResponse(payload: any, questions: DecisionQuestion[]): ScoredAnswer[];
/**
 * First-class Cloudflare Clef / Jev-API decision-model adapter.
 * Supports `@cf/cloudflare/clef`, `@cf/cloudflare/clef-flash`, or any
 * Jev-API-compatible self-hosted endpoint.
 */
export declare class CloudflareClefScorer implements DecisionScorer {
    readonly name: string;
    private readonly model;
    private readonly endpoint?;
    private readonly accountId?;
    private readonly apiToken?;
    private readonly fetchImpl;
    constructor(options?: ClefScorerOptions);
    score(request: DecisionScoreRequest): Promise<ScoredAnswer[]>;
}
/**
 * Deterministic local/offline scorer for tests and credential-free runs.
 * Returns fixture probabilities if supplied for a question id, otherwise a
 * clean deterministic distribution.
 */
export declare class MockDecisionScorer implements DecisionScorer {
    readonly name: string;
    private readonly fixtures;
    constructor(fixtures?: Record<string, Record<string, number>>, name?: string);
    score(request: DecisionScoreRequest): Promise<ScoredAnswer[]>;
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
export declare class GenericLlmScorer implements DecisionScorer {
    readonly name: string;
    private readonly endpoint;
    private readonly model;
    private readonly apiKey?;
    private readonly fetchImpl;
    constructor(options: GenericLlmScorerOptions);
    score(request: DecisionScoreRequest): Promise<ScoredAnswer[]>;
}
export declare function createDecisionScorer(config: Config, override?: {
    provider?: 'clef' | 'clef-flash' | 'llm' | 'mock';
    model?: string;
    fetchImpl?: typeof fetch;
    mockFixtures?: Record<string, Record<string, number>>;
}): DecisionScorer;
export interface BriefScoreResult {
    rawProbs: Record<MoveId, number>;
    semanticMask: Partial<Record<MoveId, MoveMaskResult>>;
    answers: ScoredAnswer[];
}
/**
 * Scores a 3-Move Character Brief (returning `[pA, pB, pC]`) and evaluates
 * `doNotReveal` binary semantic constraint gates in a single batched pass.
 */
export declare function scoreBriefWithScorer(scorer: DecisionScorer, brief: CharacterBrief, params: {
    contextMarkdown: string;
    sceneSetup: string;
    constraints?: SecretConstraintRule[];
    leakThreshold?: number;
}): Promise<BriefScoreResult>;
