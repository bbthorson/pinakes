import type { Config } from '../config.js';
import { type UniverseInput } from '../universe.js';
import type { NarratorHandoffBundle, SecretConstraintRule } from './schemas.js';
import { type WriterClient, type WriterEffort, type WriterUsage } from './writer.js';
/**
 * Output tokens an estimate assumes for a scene draft: ~2,000–2,500 words of
 * prose plus thinking.
 */
export declare const ESTIMATED_DRAFT_OUTPUT_TOKENS = 3500;
export interface DrafterSettings {
    model: string;
    effort: WriterEffort;
    maxTokens: number;
    fallbacks: boolean;
    apiKeyEnv: string;
    priorChapters: number;
}
export interface PriorChapterProse {
    chapterNum: number | string;
    title: string;
    body: string;
}
export interface DraftInput {
    handoff: NarratorHandoffBundle;
    /** Full writing guide text (loaded even when `handoff.md` used `writingGuideMode: path`). */
    writingGuideContent?: string;
    /** Prose bodies of prior chapter(s) in the same book, oldest first. */
    priorChapters?: PriorChapterProse[];
}
export interface DraftProseResult {
    ok: boolean;
    error?: string;
    draft?: string;
    /** The model that answered: differs from the request after a refusal fallback. */
    model?: string;
    usage?: WriterUsage;
    /** Active held-secret matches found in the drafted prose. */
    secretHits?: string[];
}
export interface DraftEstimate {
    model: string;
    inputTokens: number;
    outputTokens: number;
    cost?: number;
    batchCost?: number;
    pricesChecked: string;
}
/**
 * The Anthropic client for the drafter. `createWriterClient` names the move
 * writer's setting when the key is missing, which sent an author who had set
 * the drafter's own `apiKeyEnv` to fix the wrong one.
 */
export declare function createDrafterClient(apiKeyEnv: string): WriterClient;
export declare function resolveDrafterSettings(config: Config, override?: {
    model?: string;
    effort?: WriterEffort;
    priorChapters?: number;
}): DrafterSettings;
/**
 * Renders the single user message sent to the blind narrator drafter:
 * the POV-locked handoff, the writing guide, and any prior chapter prose
 * for cadence/continuity.
 */
export declare function renderDraftPrompt(input: DraftInput): string;
/**
 * Checks drafted prose deterministically against active `heldSecrets` / `doNotReveal` rules.
 */
export declare function checkDraftSecrets(draftText: string, target: {
    book?: string;
    chapter?: number | string;
    asOf?: string;
}, rules: SecretConstraintRule[]): string[];
/**
 * Drafts scene prose via the Anthropic API. Fails closed on refusal,
 * `max_tokens`, empty output, or active held-secret leaks.
 */
export declare function draftSceneProse(client: WriterClient, input: DraftInput, settings: DrafterSettings, rules: SecretConstraintRule[]): Promise<DraftProseResult>;
/** Counts input tokens for the draft prompt and estimates cost. Makes no generation call. */
export declare function estimateDraft(client: WriterClient, input: DraftInput, settings: DrafterSettings): Promise<DraftEstimate>;
export declare function renderDraftEstimateMarkdown(est: DraftEstimate): string;
export interface PrepareDraftOptions {
    /** Story directory (substring) or book key the prior chapters come from; defaults to `handoff.book`. */
    story?: string;
    /** Chapter being drafted; defaults to `handoff.chapter`. */
    chapter?: number | string;
    /** Prior chapters to send. */
    priorChapters: number;
}
export interface PrepareDraftResult {
    input?: DraftInput;
    errors: string[];
    warnings: string[];
}
/**
 * Builds what the drafter sees: the handoff, the writing guide's full text,
 * and the prior chapters' prose. Shared by the scene file's draft stage and
 * `draftScene`, so both send the same thing.
 *
 * Fails closed: a writing guide the handoff names but that can't be read, or
 * prior chapters that were asked for but can't be located (no story, an
 * ambiguous story, a chapter that isn't a number), is an error. Drafting
 * without them would quietly lose the voice the author asked the drafter to
 * match. Fewer prior chapters than asked, where earlier chapters exist but
 * have no prose yet, is only a warning: drafting out of order is legitimate.
 */
export declare function prepareDraftInput(input: UniverseInput, handoff: NarratorHandoffBundle, options: PrepareDraftOptions): PrepareDraftResult;
export interface DraftSceneOptions {
    /** The composed handoff, as `composeNarrator` or a scene's `handoff.json` gives it. */
    handoff: NarratorHandoffBundle;
    /** Story the prior chapters come from; defaults to `handoff.book`. */
    story?: string;
    /** Overrides `probabilistic.drafter` for this call. */
    model?: string;
    effort?: WriterEffort;
    priorChapters?: number;
    /** Count tokens and price the draft; generate nothing. */
    estimate?: boolean;
    /** The Anthropic client; defaults to one keyed by `probabilistic.drafter.apiKeyEnv`. */
    client?: WriterClient;
}
export interface DraftSceneResult {
    ok: boolean;
    errors: string[];
    warnings: string[];
    draft?: string;
    model?: string;
    usage?: WriterUsage;
    estimate?: DraftEstimate;
}
/**
 * Drafts a scene's prose from a composed handoff, without a scene directory:
 * the library and MCP route to the blind narrator drafter. Writes nothing.
 */
export declare function draftScene(input: UniverseInput, options: DraftSceneOptions): Promise<DraftSceneResult>;
