/**
 * The blind narrator drafter (`pinakes draft` / `pinakes scene --stage draft`).
 *
 * Drafts scene prose from the composed narrator handoff, writing guide, and
 * optional prior chapter prose—and nothing else. Because it never reads the
 * outline, `interiority/`, or non-POV `knows:` entries, it enforces the
 * third-person-limited narrator firewall structurally.
 *
 * Fails closed: no key, a refusal, a `max_tokens` stop, empty output, or an
 * active `heldSecrets` / `doNotReveal` leak in the prose is an error.
 */
import type { Config } from '../config.js';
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
