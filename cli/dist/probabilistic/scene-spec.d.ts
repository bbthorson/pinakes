import { z } from 'zod';
import type { UniverseInput } from '../universe.js';
import type { MoveId, NarratorHandoffBundle, Presence } from './schemas.js';
import type { DecisionScorer } from './scorer.js';
import type { MovesEstimate, WriterClient, WriterUsage } from './writer.js';
import type { DraftEstimate } from './drafter.js';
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
    pov: string;
    asOf: string;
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
    pov: string;
    asOf: string;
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
    pov: string;
    asOf: string;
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
    pov: string;
    asOf: string;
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
export declare const sha: (text: string) => string;
/** File-name slug for a character. */
export declare function characterSlug(name: string): string;
export declare function loadSceneSpec(scenePath: string): {
    spec: SceneSpec;
    setup: string;
    intent: string;
    specHash: string;
    intentHash: string;
};
export declare function knowsBlock(knows: string | undefined): string;
export declare function afterBlock(observed: {
    character: string;
    say: string;
    physicalTell: string;
    presence?: Presence;
}[]): string;
/** Partitions characters into topological waves respecting `after:` dependencies. */
export declare function computeWaves(characters: SceneSpec['characters']): SceneSpec['characters'][];
/** The setup one character's brief gets: the shared setup, then what's theirs. */
export declare function setupFor(setup: string, presence: Presence, knows?: string, afterText?: string): string;
/**
 * The setup one character's scorer gets. Unchanged without `knows` or `after`,
 * so draws for scenes without them reproduce; with them, the scorer sees what
 * the character knows and has observed so far.
 */
export declare function scorerSetupFor(setup: string, knows?: string, afterText?: string): string;
