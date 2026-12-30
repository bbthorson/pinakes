import type { Config } from '../config.js';
import { type CharacterBrief, type MoveId, type MoveMaskResult, type SecretConstraintRule } from './schemas.js';
import { type CharacterBriefPromptBundle } from './brief.js';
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
export declare const PRICES_CHECKED = "2026-11-03";
export declare const MODEL_PRICES: Readonly<Record<string, ModelPrice>>;
/**
 * Output tokens an estimate assumes per brief: about 350 for the three moves,
 * the rest thinking. Measured on hand-written briefs; `pinakes scene` records
 * the real figure in its manifest.
 */
export declare const ESTIMATED_OUTPUT_TOKENS = 1200;
/**
 * The structured-output schema the writer is held to. Only the moves: the
 * character, date, book and chapter come from the bundle, never the model.
 */
export declare const MOVES_OUTPUT_SCHEMA: {
    readonly type: "object";
    readonly properties: {
        readonly moves: {
            readonly type: "array";
            readonly items: {
                readonly type: "object";
                readonly properties: {
                    readonly id: {
                        readonly type: "string";
                        readonly enum: readonly ["A", "B", "C"];
                    };
                    readonly tactic: {
                        readonly type: "string";
                    };
                    readonly notice: {
                        readonly type: "string";
                    };
                    readonly say: {
                        readonly type: "string";
                    };
                    readonly holdBack: {
                        readonly type: "string";
                    };
                    readonly physicalTell: {
                        readonly type: "string";
                    };
                };
                readonly required: readonly ["id", "tactic", "notice", "say", "holdBack", "physicalTell"];
                readonly additionalProperties: false;
            };
        };
    };
    readonly required: readonly ["moves"];
    readonly additionalProperties: false;
};
/** The parts of the Anthropic client the writer uses, so tests can pass a fake. */
export interface WriterClient {
    beta: {
        messages: {
            create(params: any): Promise<any>;
            countTokens(params: any): Promise<{
                input_tokens: number;
            }>;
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
/**
 * Settings for one character: `--model` beats a matching `briefRouting`
 * rule, which beats `probabilistic.writer`. Routing's `none` effort has no
 * Anthropic equivalent and maps to `low`.
 */
export declare function resolveWriterSettings(config: Config, bundle: Pick<CharacterBriefPromptBundle, 'route'>, override?: {
    model?: string;
    effort?: WriterEffort;
}): WriterSettings;
/** Builds the real client. No key in `apiKeyEnv` is an error, never a fallback. */
export declare function createWriterClient(apiKeyEnv: string): WriterClient;
/**
 * Builds the real client from a key the caller holds, for a host that is
 * handed one per request (the hosted worker's `X-Anthropic-Key`) and must not
 * put it in its environment. An empty key is an error, never a fallback to
 * the SDK's own `ANTHROPIC_API_KEY` lookup: on a shared host that would bill
 * the operator for someone else's call.
 */
export declare function writerClientForKey(apiKey: string): WriterClient;
export declare function priceFor(model: string, inputTokens: number, outputTokens: number): number | undefined;
/**
 * Turns three moves from any blind writer into a checked brief. The identity
 * fields come from the bundle, never the writer. Invalid moves, or three that
 * are all masked by held-secret rules, are an error.
 */
export declare function briefFromMoves(bundle: CharacterBriefPromptBundle, moves: unknown, rules: SecretConstraintRule[], audit?: {
    model?: string;
    effort?: string;
}): {
    brief?: CharacterBrief;
    mask?: Record<MoveId, MoveMaskResult>;
    error?: string;
};
/**
 * Writes one character's brief. The request carries exactly
 * `renderCharacterBriefPrompt(bundle)` as its only message: no system prompt,
 * no plan, no other character.
 */
export declare function writeCharacterMoves(client: WriterClient, bundle: CharacterBriefPromptBundle, settings: WriterSettings, rules: SecretConstraintRule[]): Promise<WriteMovesResult>;
/**
 * Counts each brief's input tokens with the token-counting endpoint and
 * prices them. Makes no generation call.
 */
export declare function estimateMoves(client: WriterClient, items: {
    bundle: CharacterBriefPromptBundle;
    settings: WriterSettings;
}[]): Promise<MovesEstimate>;
export declare function renderEstimateMarkdown(est: MovesEstimate): string;
