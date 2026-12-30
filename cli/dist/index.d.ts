import { type Config } from './config.js';
import { MemoryFS, nodeFS, writableNodeFS, type UniverseFS, type WritableUniverseFS } from './fs.js';
import { type RegistryConflict, type RegistryInvalidEntry } from './registry/entities.js';
import { type Diagnostic, type ChapterData } from './linter/engine.js';
import { type CompilationReport, type CompilationResult } from './compiler/atproto.js';
import { type ContextBundle, type CodexSection } from './context/bundle.js';
import { type ProseReport } from './prose/check.js';
import { type AffectState, type AffectTraitProblem } from './compiler/affect-dynamics.js';
import { type InitResult } from './init.js';
export type { InitResult };
export interface InitOptions {
    /** A template directory to copy instead of the starter universe pinakes ships. */
    templateDir?: string;
}
/**
 * Copies the starter universe (or `templateDir`) into `dest`, as `pinakes init`
 * does. Writes nothing if any file would be replaced: check `conflicts`.
 * Throws when the template can't be found or `dest` is a file.
 */
export declare function init(dest: string, options?: InitOptions): InitResult;
export { MemoryFS, nodeFS, writableNodeFS, type UniverseFS, type WritableUniverseFS };
export type { Config, Diagnostic, ChapterData, CompilationReport, CompilationResult, ContextBundle, CodexSection, ProseReport, AffectState, AffectTraitProblem, RegistryConflict, RegistryInvalidEntry, };
export { BUILTIN_BASINS, CORE_AFFECT_LABELS, buildAffectVocabulary, classifyAttractorBasin, formatAffectPromptInjection, getBehavioralDirectives, normalizeAffectLabel, parseAffectDeclaration, resolveAffectLabel, type AffectDeclaration, type AffectLabelConfig, type BasinBounds, type BasinConfig, type BuiltinBasin, type ScaledVad, type VadVector, } from './compiler/affect.js';
import { openUniverse, openMemoryUniverse, type Universe, type UniverseInput } from './universe.js';
export { openUniverse, openMemoryUniverse, type Universe };
export { briefBundles, sampleBrief, sampleBriefs, sceneRun, composeNarrator, type SampleBriefOptions, type SampleBriefsResult, type SceneRunOptions, type SceneRunResult, } from './probabilistic/pipeline.js';
export { LockedMoveSchema, SceneSpecSchema, SCENE_STAGES, REMOTE_SETUP_NOTE, KNOWS_HEADING, AFTER_HEADING, loadSceneSpec, parseSceneSpec, characterSlug, type LockedMove, type SceneSpec, type SceneStage, type SceneManifest, type SceneManifestDraft, type SceneManifestEntry, type RunSceneOptions, type RunSceneResult, } from './probabilistic/scene-spec.js';
export { runScene } from './probabilistic/scene.js';
export { exportSceneBriefs, importSceneMoves } from './probabilistic/scene-stages/outside.js';
export { REPLY_MAX_GRAPHEMES, replyAsCharacter, replySceneId, replySetup, type ReplyInbound, type ReplyOptions, type ReplyResult, } from './probabilistic/reply.js';
export { mapLimit } from './probabilistic/scene-stages/run.js';
export { MODEL_PRICES, PRICES_CHECKED, ESTIMATED_OUTPUT_TOKENS, MOVES_OUTPUT_SCHEMA, createWriterClient, writerClientForKey, estimateMoves, priceFor, renderEstimateMarkdown, resolveWriterSettings, writeCharacterMoves, type EstimateLine, type ModelPrice, type MovesEstimate, type WriteMovesResult, type WriterClient, type WriterEffort, type WriterSettings, type WriterUsage, } from './probabilistic/writer.js';
export { ESTIMATED_DRAFT_OUTPUT_TOKENS, SCRIPT_OUTPUT_SCHEMA, checkDraftSecrets, draftSceneProse, draftSceneScript, estimateDraft, estimateDraftScript, renderDraftEstimateMarkdown, renderDraftPrompt, renderScriptDraftPrompt, renderScriptTranscript, resolveDrafterSettings, createDrafterClient, prepareDraftInput, draftScene, type DraftFormat, type DraftSceneOptions, type DraftSceneResult, type DraftScriptOptions, type DraftScriptResult, type PrepareDraftOptions, type PrepareDraftResult, type DraftEstimate, type DraftInput, type DraftProseResult, type DrafterSettings, type PriorChapterProse, type ScriptSpeaker, } from './probabilistic/drafter.js';
export interface LintResult {
    diagnostics: Diagnostic[];
    /** `false` when any diagnostic is an error: the verdict `pinakes lint` exits 1 on. */
    ok: boolean;
}
/** Runs every continuity check `pinakes lint` runs. Never writes or deletes anything. */
export declare function lint(input: UniverseInput): LintResult;
export interface CompileOptions {
    /**
     * Write records and Lexicon documents to `paths.output`, and remove stale
     * files there. Defaults to `false`, unlike the CLI: a library caller asking
     * for records should not find its output directory pruned as a side effect.
     */
    write?: boolean;
}
export interface CompileResult extends CompilationReport {
    /** `false` when any record failed resolution, Lexicon validation or id checks. */
    ok: boolean;
}
/**
 * Builds and validates every record. `records` holds them all in memory;
 * `stretchFindings` and `affectFindings` are continuity findings, reported by
 * `lint` rather than counted against `ok`.
 */
export declare function compile(input: UniverseInput, options?: CompileOptions): CompileResult;
export interface ContextOptions {
    /** Include state-event annotations, which are authored omnisciently. */
    fullState?: boolean;
    /** Optional story directory name or book key to disambiguate book-scoped guest character stubs. */
    story?: string;
    /**
     * The chapter being drafted, in `story`. Cuts the bundle by chapter as well
     * as date: nothing from this chapter on reaches it, even on the same day.
     */
    chapter?: number | string;
}
export interface ContextResult {
    /** Absent when `errors` is non-empty. */
    bundle?: ContextBundle;
    errors: string[];
}
/**
 * What `character` (a registry name or id) can see on `asOf` (YYYY-MM-DD).
 * An unresolvable character or a malformed date is returned in `errors`, not
 * thrown. Never writes anything.
 */
export declare function context(input: UniverseInput, character: string, asOf: string, options?: ContextOptions): ContextResult;
/** Renders a context bundle as the Markdown `pinakes context` prints. */
export declare const renderContextMarkdown: (bundle: ContextBundle) => string;
export interface ProseCheckOptions {
    /** Limit to story directories whose name contains this (case-insensitive). */
    story?: string;
    report?: ProseReport | 'all';
}
/**
 * The `prose-check` reports as Markdown, keyed by name. There is no verdict:
 * these are inputs to a judgment pass. Throws when there is nothing to check,
 * so a mistyped `story` cannot come back as an empty, clean-looking report.
 */
export declare function proseCheck(input: UniverseInput, options?: ProseCheckOptions): Partial<Record<ProseReport, string>>;
export interface AffectStateAtResult {
    /** Absent when the character has no declared affect to start from, or `errors` is non-empty. */
    state?: AffectState;
    /** An unresolvable character, a malformed date, or invalid codex affect fields. */
    errors: string[];
}
/**
 * A character's affect on `asOf` (YYYY-MM-DD): the state `pinakes context`
 * prints, with how it was reached. With `affect.dynamics` unset it is the
 * latest approved stretch's declared affect; with it set, that affect
 * replayed through the chapter events since. Never writes anything.
 */
export declare function affectStateAt(input: UniverseInput, character: string, asOf: string): AffectStateAtResult;
import { filterLedgerBeforeChapter, renderFirstAppearancesMarkdown, type EntityAppearancePoint, type EntityFirstAppearance } from './compiler/first-appearances.js';
import { CharacterBriefSchema, CharacterMoveSchema, MoveIdSchema, ReasoningEffortSchema, type BriefRouteDecision, type CharacterBrief, type CharacterMove, type HoldUntil, type MoveId, type MoveMaskResult, type NarratorHandoffBundle, type ObservableCharacterMove, type PovCharacterMove, type Presence, type ReasoningEffort, type SampleRollLog, type SecretConstraintRule, ScriptLineSchema, SceneScriptSchema, type ScriptLine, type SceneScript } from './probabilistic/schemas.js';
import { THREE_MOVE_BRIEF_CONTRACT, MOVES_ONLY_BRIEF_CONTRACT, collectConstraintRules, evaluateDeterministicMask, evaluateMoveMask, isConstraintActive, renderCharacterBriefPrompt, renderWriterBriefPrompt, resolveBriefRoute, type BuildSceneBriefsResult, type CharacterBriefPromptBundle, type SceneBriefRequest } from './probabilistic/brief.js';
import { MOVE_IDS, computeSeed, sampleCharacterMove, type SampleOptions, type SampleOutcome, type SeedResult } from './probabilistic/sampler.js';
import { DEFAULT_NARRATOR_GUIDANCE, REMOTE_PRESENCE_GUIDANCE, composeNarratorBundle, detectOverlappingPhysicalTells, renderNarratorBundleMarkdown, stripToObservableSurface, type ComposeNarratorOptions, type WinningCharacterMove } from './probabilistic/compose.js';
import { CloudflareClefScorer, GenericLlmScorer, MockDecisionScorer, buildClefRequest, clefModelSelector, clefWireIds, createDecisionScorer, parseClefResponse, scoreBriefWithScorer, type BriefScoreResult, type ClefQuestion, type ClefRequestBody, type ClefScorerOptions, type DecisionQuestion, type DecisionScoreRequest, type DecisionScorer, type GenericLlmScorerOptions, type QuestionType, type ScoredAnswer } from './probabilistic/scorer.js';
import { CalibrationExampleSchema, loadCalibrationJsonl, parseCalibrationJsonl, renderCalibrationMarkdown, runCalibration, type CalibrationBucket, type CalibrationExample, type CalibrationReport, type ScorerCalibrationMetrics } from './probabilistic/calibrate.js';
import { TEMPORAL_LENSES, numberLines, renderReviewSliceMarkdown, type BuildReviewSlicesOptions, type BuildReviewSlicesResult, type ReviewSlice, type SliceDocument, type TemporalLens } from './review/slices.js';
import { ReviewFindingSchema, defaultCategoryForLens, mergeReviewFindings, parseLineSpan, renderMergedFindingsMarkdown, type ConvergenceCluster, type FindingCategory, type FindingSeverity, type MergedReviewFinding, type MergedReviewReport, type ReviewFinding, type ReviewLens } from './review/findings.js';
import { collectAmbiguousTellHits, runProbabilisticLintPrepass, type EscalatedItem, type LensReviewer, type PlantedClue, type ProbabilisticPrepassOptions, type ProbabilisticPrepassResult } from './review/runner.js';
import { detectWitnessKnowledgeIssues, type PriorChapterWitnessInfo, type TargetCharacterSurface, type WitnessCheckInput } from './review/witness.js';
import { chapterWordToNumber, numberToChapterWord, type RenumberFileChange, type RenumberOptions, type RenumberResult, type StaleChapterReference } from './renumber.js';
export { filterLedgerBeforeChapter, renderFirstAppearancesMarkdown, MoveIdSchema, CharacterMoveSchema, CharacterBriefSchema, ReasoningEffortSchema, ScriptLineSchema, SceneScriptSchema, THREE_MOVE_BRIEF_CONTRACT, MOVES_ONLY_BRIEF_CONTRACT, collectConstraintRules, evaluateDeterministicMask, evaluateMoveMask, isConstraintActive, renderCharacterBriefPrompt, renderWriterBriefPrompt, resolveBriefRoute, MOVE_IDS, computeSeed, sampleCharacterMove, DEFAULT_NARRATOR_GUIDANCE, REMOTE_PRESENCE_GUIDANCE, composeNarratorBundle, detectOverlappingPhysicalTells, stripToObservableSurface, renderNarratorBundleMarkdown, CloudflareClefScorer, MockDecisionScorer, GenericLlmScorer, createDecisionScorer, parseClefResponse, buildClefRequest, clefModelSelector, clefWireIds, scoreBriefWithScorer, CalibrationExampleSchema, loadCalibrationJsonl, parseCalibrationJsonl, runCalibration, renderCalibrationMarkdown, TEMPORAL_LENSES, numberLines, renderReviewSliceMarkdown, ReviewFindingSchema, defaultCategoryForLens, parseLineSpan, mergeReviewFindings, renderMergedFindingsMarkdown, collectAmbiguousTellHits, runProbabilisticLintPrepass, detectWitnessKnowledgeIssues, numberToChapterWord, chapterWordToNumber, };
export type { EntityAppearancePoint, EntityFirstAppearance, MoveId, CharacterMove, CharacterBrief, ReasoningEffort, ScriptLine, SceneScript, BriefRouteDecision, HoldUntil, SecretConstraintRule, MoveMaskResult, SampleRollLog, ObservableCharacterMove, PovCharacterMove, Presence, NarratorHandoffBundle, SceneBriefRequest, CharacterBriefPromptBundle, BuildSceneBriefsResult, SeedResult, SampleOptions, SampleOutcome, WinningCharacterMove, ComposeNarratorOptions, QuestionType, DecisionQuestion, ScoredAnswer, DecisionScoreRequest, DecisionScorer, ClefScorerOptions, ClefQuestion, ClefRequestBody, GenericLlmScorerOptions, BriefScoreResult, CalibrationExample, CalibrationBucket, ScorerCalibrationMetrics, CalibrationReport, TemporalLens, SliceDocument, ReviewSlice, BuildReviewSlicesOptions, BuildReviewSlicesResult, ReviewLens, FindingSeverity, FindingCategory, ReviewFinding, MergedReviewFinding, ConvergenceCluster, MergedReviewReport, PlantedClue, ProbabilisticPrepassOptions, EscalatedItem, ProbabilisticPrepassResult, LensReviewer, PriorChapterWitnessInfo, TargetCharacterSurface, WitnessCheckInput, RenumberOptions, RenumberFileChange, StaleChapterReference, RenumberResult, };
/** Builds the deterministic First-Appearance Entity Ledger for a universe. Never writes to disk. */
export declare function firstAppearances(input: UniverseInput): EntityFirstAppearance[];
/** Safely shifts chapter filenames, frontmatter `chapter:` numbers, and `#/### Chapter <Word>` headings. */
export declare function renumber(input: UniverseInput, options: RenumberOptions): RenumberResult;
/** Assembles deterministic temporal review slices for the 6-lens review board. Never writes to disk. */
export declare function reviewSlices(input: UniverseInput, options: BuildReviewSlicesOptions): BuildReviewSlicesResult;
/** Runs the batched Clef-flash -> Clef 27B probabilistic lint pre-pass for a target chapter. */
export declare function reviewPrepass(input: UniverseInput, options: {
    story: string;
    chapter: number | string;
    flashScorer?: DecisionScorer;
    deepScorer?: DecisionScorer;
    plantedClues?: PlantedClue[];
}): Promise<{
    result?: ProbabilisticPrepassResult;
    errors: string[];
}>;
export { PinakesMcpServer, type McpMode, type McpToolDefinition, type McpToolCallResult, type McpExtraTool, type PinakesMcpServerOptions, type JsonRpcRequest, type JsonRpcResponse, } from './mcp/server.js';
