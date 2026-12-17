import { z } from 'zod';
import { type UniverseInput } from '../universe.js';
import { type CharacterBrief, type MoveId, type NarratorHandoffBundle, type Presence, type SampleRollLog, type SecretConstraintRule } from './schemas.js';
import { type BuildSceneBriefsResult, type SceneBriefRequest } from './brief.js';
import { type SampleOutcome } from './sampler.js';
import { type ComposeNarratorOptions } from './compose.js';
import { type DecisionScorer } from './scorer.js';
import { type MovesEstimate, type WriterClient, type WriterUsage } from './writer.js';
import { type DraftEstimate } from './drafter.js';
/** Assembles Scene-Mode 3-Move Character Brief prompt bundles with the information firewall enforced. */
export declare function briefBundles(input: UniverseInput, request: Omit<SceneBriefRequest, 'book'> & {
    book?: string;
}): BuildSceneBriefsResult;
export interface SampleBriefOptions {
    /** Manual raw probabilities; if omitted, `scorer` is used. */
    rawProbs?: Record<MoveId, number>;
    scorer?: DecisionScorer;
    sceneSetup?: string;
    story?: string;
    floor?: number;
    temperature?: number;
    beatType?: string;
    /** Scene id for the seed: two scenes on one chapter and date draw apart. */
    scene?: string;
    reroll?: string | number;
    extraConstraints?: SecretConstraintRule[];
}
/**
 * Evaluates pre-sampling constraints (deterministic + optional semantic Clef gates),
 * scores candidate moves when a scorer is provided, and draws deterministically.
 */
export declare function sampleBrief(input: UniverseInput, brief: CharacterBrief, options?: SampleBriefOptions): Promise<SampleOutcome>;
export interface SampleBriefsResult {
    outcomes: {
        brief: CharacterBrief;
        outcome: SampleOutcome;
    }[];
    logs: SampleRollLog[];
    errors: string[];
}
/**
 * Samples a batch of 3-Move Character Briefs in a single invocation,
 * preserving deterministic per-character seeds and returning all roll logs.
 */
export declare function sampleBriefs(input: UniverseInput, briefs: CharacterBrief[], options?: SampleBriefOptions): Promise<SampleBriefsResult>;
export interface SceneRunOptions extends SampleBriefOptions {
    povCharacter: string;
    /** Narrator-only direction; goes into the handoff, never to the scorer. */
    intent?: string;
    /** Characters not in the POV character's room, by name. Default: everyone in-room. */
    presence?: Record<string, Presence>;
    book?: string;
    chapter?: number | string;
    asOf?: string;
    writingGuidePath?: string;
}
export interface SceneRunResult {
    logs: SampleRollLog[];
    bundle?: NarratorHandoffBundle;
    errors: string[];
}
/**
 * Chains `sampleBriefs` -> `composeNarrator` in a single Scene-Mode ensemble
 * invocation, enforcing the POV-locked narrator handoff firewall.
 */
export declare function sceneRun(input: UniverseInput, briefs: CharacterBrief[], options: SceneRunOptions): Promise<SceneRunResult>;
/** Assembles a POV-locked Single Narrator Pen Handoff bundle. */
export declare function composeNarrator(input: UniverseInput, options: Omit<ComposeNarratorOptions, 'projectRoot' | 'ufs'>): {
    bundle?: NarratorHandoffBundle;
    errors: string[];
    warnings: string[];
};
/**
 * A scene file: everything one scene's brief, moves, sample and compose
 * stages need, in one place. Its outputs are written next to it.
 */
export declare const SceneSpecSchema: z.ZodEffects<z.ZodObject<{
    /** Goes into every character's seed, so two scenes on one date draw apart. */
    id: z.ZodString;
    /** Story directory, matched as `pinakes brief --story` matches it. */
    story: z.ZodString;
    book: z.ZodOptional<z.ZodString>;
    chapter: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
    asOf: z.ZodString;
    pov: z.ZodString;
    beatType: z.ZodOptional<z.ZodString>;
    /** Scene setup text. Give this or `setupFile`. */
    setup: z.ZodOptional<z.ZodString>;
    /** Scene setup file, relative to the scene file. */
    setupFile: z.ZodOptional<z.ZodString>;
    /**
     * Where the scene should land, for the narrator only: it goes into the
     * handoff and never into a brief, the writer's request or the scorer.
     * Give this or `intentFile`.
     */
    intent: z.ZodOptional<z.ZodString>;
    /** Intent file, relative to the scene file. */
    intentFile: z.ZodOptional<z.ZodString>;
    reroll: z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodNumber]>>;
    scorer: z.ZodOptional<z.ZodEnum<["clef", "clef-flash", "llm", "mock"]>>;
    floor: z.ZodOptional<z.ZodNumber>;
    temperature: z.ZodOptional<z.ZodNumber>;
    writingGuide: z.ZodOptional<z.ZodString>;
    writingGuideMode: z.ZodOptional<z.ZodEnum<["embed", "path"]>>;
    characters: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        presence: z.ZodDefault<z.ZodEnum<["in-room", "remote"]>>;
        /**
         * What this character alone knows going into the scene: a reveal
         * they bring, a fact the others don't have. It goes into their own
         * brief and their own scorer, never anyone else's brief and never
         * the handoff (their moves carry whatever they say of it).
         */
        knows: z.ZodOptional<z.ZodString>;
        /**
         * Optional list of other characters in this scene whose winning
         * observable move (`say`, plus `physicalTell` if in-room) this
         * character hears/sees before acting. Runs in topological waves.
         */
        after: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
        /** This character's own writer model and effort, over the scene's. */
        writer: z.ZodOptional<z.ZodObject<{
            model: z.ZodOptional<z.ZodString>;
            effort: z.ZodOptional<z.ZodEnum<["low", "medium", "high", "xhigh", "max"]>>;
        }, "strip", z.ZodTypeAny, {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        }, {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        }>>;
    }, "strip", z.ZodTypeAny, {
        name: string;
        presence: "in-room" | "remote";
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        knows?: string | undefined;
        after?: string[] | undefined;
    }, {
        name: string;
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        presence?: "in-room" | "remote" | undefined;
        knows?: string | undefined;
        after?: string[] | undefined;
    }>, "many">;
    writer: z.ZodOptional<z.ZodObject<{
        model: z.ZodOptional<z.ZodString>;
        effort: z.ZodOptional<z.ZodEnum<["low", "medium", "high", "xhigh", "max"]>>;
    }, "strip", z.ZodTypeAny, {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    }, {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    }>>;
    drafter: z.ZodOptional<z.ZodObject<{
        model: z.ZodOptional<z.ZodString>;
        effort: z.ZodOptional<z.ZodEnum<["low", "medium", "high", "xhigh", "max"]>>;
        priorChapters: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
    }, {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
    }>>;
}, "strip", z.ZodTypeAny, {
    characters: {
        name: string;
        presence: "in-room" | "remote";
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        knows?: string | undefined;
        after?: string[] | undefined;
    }[];
    id: string;
    chapter: string | number;
    asOf: string;
    pov: string;
    story: string;
    scorer?: "clef" | "llm" | "mock" | "clef-flash" | undefined;
    floor?: number | undefined;
    temperature?: number | undefined;
    beatType?: string | undefined;
    writer?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    } | undefined;
    drafter?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
    } | undefined;
    book?: string | undefined;
    writingGuideMode?: "path" | "embed" | undefined;
    writingGuide?: string | undefined;
    reroll?: string | number | undefined;
    intent?: string | undefined;
    setup?: string | undefined;
    setupFile?: string | undefined;
    intentFile?: string | undefined;
}, {
    characters: {
        name: string;
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        presence?: "in-room" | "remote" | undefined;
        knows?: string | undefined;
        after?: string[] | undefined;
    }[];
    id: string;
    chapter: string | number;
    asOf: string;
    pov: string;
    story: string;
    scorer?: "clef" | "llm" | "mock" | "clef-flash" | undefined;
    floor?: number | undefined;
    temperature?: number | undefined;
    beatType?: string | undefined;
    writer?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    } | undefined;
    drafter?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
    } | undefined;
    book?: string | undefined;
    writingGuideMode?: "path" | "embed" | undefined;
    writingGuide?: string | undefined;
    reroll?: string | number | undefined;
    intent?: string | undefined;
    setup?: string | undefined;
    setupFile?: string | undefined;
    intentFile?: string | undefined;
}>, {
    characters: {
        name: string;
        presence: "in-room" | "remote";
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        knows?: string | undefined;
        after?: string[] | undefined;
    }[];
    id: string;
    chapter: string | number;
    asOf: string;
    pov: string;
    story: string;
    scorer?: "clef" | "llm" | "mock" | "clef-flash" | undefined;
    floor?: number | undefined;
    temperature?: number | undefined;
    beatType?: string | undefined;
    writer?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    } | undefined;
    drafter?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
    } | undefined;
    book?: string | undefined;
    writingGuideMode?: "path" | "embed" | undefined;
    writingGuide?: string | undefined;
    reroll?: string | number | undefined;
    intent?: string | undefined;
    setup?: string | undefined;
    setupFile?: string | undefined;
    intentFile?: string | undefined;
}, {
    characters: {
        name: string;
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        presence?: "in-room" | "remote" | undefined;
        knows?: string | undefined;
        after?: string[] | undefined;
    }[];
    id: string;
    chapter: string | number;
    asOf: string;
    pov: string;
    story: string;
    scorer?: "clef" | "llm" | "mock" | "clef-flash" | undefined;
    floor?: number | undefined;
    temperature?: number | undefined;
    beatType?: string | undefined;
    writer?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    } | undefined;
    drafter?: {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
    } | undefined;
    book?: string | undefined;
    writingGuideMode?: "path" | "embed" | undefined;
    writingGuide?: string | undefined;
    reroll?: string | number | undefined;
    intent?: string | undefined;
    setup?: string | undefined;
    setupFile?: string | undefined;
    intentFile?: string | undefined;
}>;
export type SceneSpec = z.infer<typeof SceneSpecSchema>;
export type SceneStage = 'brief' | 'moves' | 'sample' | 'compose' | 'draft';
export declare const SCENE_STAGES: readonly SceneStage[];
/** Heads a character's `knows`, in their brief and their scorer's setup. */
export declare const KNOWS_HEADING = "Only you know this going in; nobody else in the scene does until you say it:";
/** Added to a remote character's setup, so their moves aim at what they'd send. */
export declare const REMOTE_SETUP_NOTE = "You are not in the room. You take part only through what you send (messages, a call) and when you send it; nobody there can see you.";
/** Heads the observable moves of earlier characters when a cast entry uses `after:`. */
export declare const AFTER_HEADING = "Already happened in this scene (only what you could observe):";
export interface SceneManifestEntry {
    character: string;
    presence: Presence;
    briefHash?: string;
    /** Hash of the brief the moves were written from (or adopted against). */
    movesFromBriefHash?: string;
    movesSource?: 'writer' | 'hand';
    model?: string;
    usage?: WriterUsage;
    chosenMoveId?: MoveId;
}
export interface SceneManifestDraft {
    /** Hash of the `handoff.md` the draft was written from (or adopted against). */
    fromHandoffHash?: string;
    source?: 'drafter' | 'hand';
    model?: string;
    usage?: WriterUsage;
}
export interface SceneManifest {
    scene: string;
    /** Hash of the character-facing scene spec (excludes narrator-only `intent`). */
    specHash: string;
    /** Hash of narrator-only `intent`; changing it does not invalidate brief/moves/sample. */
    intentHash?: string;
    stagesRun: SceneStage[];
    characters: SceneManifestEntry[];
    draft?: SceneManifestDraft;
    totals?: {
        inputTokens: number;
        outputTokens: number;
        cost?: number;
    };
    estimate?: MovesEstimate;
    draftEstimate?: DraftEstimate;
    updatedAt: string;
}
export interface RunSceneOptions {
    /** Project root or an open universe. */
    universe: UniverseInput;
    /** Path to the scene YAML. Outputs go in its directory. */
    scenePath: string;
    /** Stages to run, in order. Default: all five. */
    stages?: SceneStage[];
    /** Count tokens and price the moves (or draft, when `--stage draft`) stage instead of running it. */
    estimate?: boolean;
    /** Overrides the writer/drafter model for this run. */
    model?: string;
    /** Injected writer client (tests); otherwise built from `apiKeyEnv`. */
    writerClient?: WriterClient;
    /** Injected drafter client (tests); falls back to `writerClient` or `drafter.apiKeyEnv`. */
    drafterClient?: WriterClient;
    /** Injected scorer (tests); otherwise from the scene file or config. */
    scorer?: DecisionScorer;
    /** Fixed clock for the manifest (tests). */
    now?: () => Date;
}
export interface RunSceneResult {
    ok: boolean;
    errors: string[];
    warnings: string[];
    manifest?: SceneManifest;
    handoff?: NarratorHandoffBundle;
    draft?: string;
    estimate?: MovesEstimate;
    draftEstimate?: DraftEstimate;
    /** Files written, relative to the scene directory. */
    written: string[];
}
/** File-name slug for a character. */
export declare function characterSlug(name: string): string;
export declare function loadSceneSpec(scenePath: string): {
    spec: SceneSpec;
    setup: string;
    intent: string;
    specHash: string;
    intentHash: string;
};
/**
 * Runs a scene file's stages. Each stage reads what the stage before it
 * wrote, so the author can stop after any stage, edit a file and resume:
 *
 * - `brief` writes `briefs/<character>.md`, the prompt each writer sees.
 * - `moves` writes `moves/<character>.json` with the blind writer. A moves
 *   file already there is kept (hand-written or edited moves are the
 *   author's call), unless its brief has changed since: that fails.
 * - `sample` writes `rolls/<character>.json`, seeded with the scene id.
 * - `compose` writes `handoff.md` and `handoff.json`, with remote
 *   characters reduced to what they send.
 *
 * `manifest.json` records the input hashes, the writer model, token use and
 * cost.
 */
export declare function runScene(options: RunSceneOptions): Promise<RunSceneResult>;
/** Runs `fn` over `items` with at most `limit` in flight; results keep input order. */
export declare function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]>;
