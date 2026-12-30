import { z } from 'zod';
import { type UniverseFS, type WritableUniverseFS } from '../fs.js';
import type { UniverseInput } from '../universe.js';
import type { MoveId, NarratorHandoffBundle, Presence, ScriptLine } from './schemas.js';
import type { DecisionScorer } from './scorer.js';
import type { MovesEstimate, WriterClient, WriterUsage } from './writer.js';
import type { DraftEstimate, DraftFormat, ScriptSpeaker } from './drafter.js';
export declare const LockedMoveSchema: z.ZodObject<{
    tactic: z.ZodString;
    notice: z.ZodDefault<z.ZodString>;
    say: z.ZodString;
    holdBack: z.ZodDefault<z.ZodString>;
    physicalTell: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    tactic: string;
    notice: string;
    say: string;
    holdBack: string;
    physicalTell: string;
}, {
    tactic: string;
    say: string;
    notice?: string | undefined;
    holdBack?: string | undefined;
    physicalTell?: string | undefined;
}>;
export type LockedMove = z.infer<typeof LockedMoveSchema>;
/**
 * A scene file: everything one scene's brief, moves, sample and compose
 * stages need, in one place. Its outputs are written next to it (or into
 * `sceneFs` when running in memory).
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
         * Optional pre-decided move (e.g. a player's recorded reply or fixed
         * author beat). Skips brief/writer/scorer while still running
         * held-secret checks and exposing only the observable surface to
         * reactive `after:` characters and the narrator.
         */
        lockedMove: z.ZodOptional<z.ZodObject<{
            tactic: z.ZodString;
            notice: z.ZodDefault<z.ZodString>;
            say: z.ZodString;
            holdBack: z.ZodDefault<z.ZodString>;
            physicalTell: z.ZodDefault<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            tactic: string;
            notice: string;
            say: string;
            holdBack: string;
            physicalTell: string;
        }, {
            tactic: string;
            say: string;
            notice?: string | undefined;
            holdBack?: string | undefined;
            physicalTell?: string | undefined;
        }>>;
        /** This character's own reroll token, over the scene's: a new draw for them and no one else. */
        reroll: z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodNumber]>>;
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
        reroll?: string | number | undefined;
        knows?: string | undefined;
        lockedMove?: {
            tactic: string;
            notice: string;
            say: string;
            holdBack: string;
            physicalTell: string;
        } | undefined;
        after?: string[] | undefined;
    }, {
        name: string;
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        reroll?: string | number | undefined;
        presence?: "in-room" | "remote" | undefined;
        knows?: string | undefined;
        lockedMove?: {
            tactic: string;
            say: string;
            notice?: string | undefined;
            holdBack?: string | undefined;
            physicalTell?: string | undefined;
        } | undefined;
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
        format: z.ZodOptional<z.ZodEnum<["prose", "script"]>>;
        speakers: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            name: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            name: string;
            id: string;
        }, {
            name: string;
            id: string;
        }>, "many">>;
    }, "strip", z.ZodTypeAny, {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
        format?: "prose" | "script" | undefined;
        speakers?: {
            name: string;
            id: string;
        }[] | undefined;
    }, {
        model?: string | undefined;
        effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        priorChapters?: number | undefined;
        format?: "prose" | "script" | undefined;
        speakers?: {
            name: string;
            id: string;
        }[] | undefined;
    }>>;
}, "strip", z.ZodTypeAny, {
    characters: {
        name: string;
        presence: "in-room" | "remote";
        writer?: {
            model?: string | undefined;
            effort?: "low" | "medium" | "high" | "xhigh" | "max" | undefined;
        } | undefined;
        reroll?: string | number | undefined;
        knows?: string | undefined;
        lockedMove?: {
            tactic: string;
            notice: string;
            say: string;
            holdBack: string;
            physicalTell: string;
        } | undefined;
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
        format?: "prose" | "script" | undefined;
        speakers?: {
            name: string;
            id: string;
        }[] | undefined;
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
        reroll?: string | number | undefined;
        presence?: "in-room" | "remote" | undefined;
        knows?: string | undefined;
        lockedMove?: {
            tactic: string;
            say: string;
            notice?: string | undefined;
            holdBack?: string | undefined;
            physicalTell?: string | undefined;
        } | undefined;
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
        format?: "prose" | "script" | undefined;
        speakers?: {
            name: string;
            id: string;
        }[] | undefined;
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
        reroll?: string | number | undefined;
        knows?: string | undefined;
        lockedMove?: {
            tactic: string;
            notice: string;
            say: string;
            holdBack: string;
            physicalTell: string;
        } | undefined;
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
        format?: "prose" | "script" | undefined;
        speakers?: {
            name: string;
            id: string;
        }[] | undefined;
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
        reroll?: string | number | undefined;
        presence?: "in-room" | "remote" | undefined;
        knows?: string | undefined;
        lockedMove?: {
            tactic: string;
            say: string;
            notice?: string | undefined;
            holdBack?: string | undefined;
            physicalTell?: string | undefined;
        } | undefined;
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
        format?: "prose" | "script" | undefined;
        speakers?: {
            name: string;
            id: string;
        }[] | undefined;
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
    /**
     * Who wrote the moves. `subagent` came through `importSceneMoves`: a writer
     * outside Pinakes that was handed the brief. `hand` is anyone else, and may
     * have read the plan.
     */
    movesSource?: 'writer' | 'subagent' | 'hand' | 'locked';
    model?: string;
    usage?: WriterUsage;
    /** Hash of the moves file the draw was made from. A later edit makes the draw stale. */
    rollFromMovesHash?: string;
    chosenMoveId?: MoveId;
}
export interface SceneManifestDraft {
    /** Hash of the `handoff.md` the draft was written from (or adopted against). */
    fromHandoffHash?: string;
    source?: 'drafter' | 'hand';
    format?: 'prose' | 'script';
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
    /** Path to the scene YAML. Give this or `scene`, not both. */
    scenePath?: string;
    /** Inline scene spec for in-memory / Worker runs. Give this or `scenePath`, not both. */
    scene?: SceneSpec;
    /** Writable FS for scene artifacts. Defaults to `writableNodeFS` for `scenePath`, or a fresh `MemoryFS` for inline `scene`. */
    sceneFs?: WritableUniverseFS;
    /** Stages to run, in order. Default: all five. */
    stages?: SceneStage[];
    /** Run brief, moves and sample for these characters only. Everyone else's files are left as they are. */
    only?: string[];
    /**
     * Write these characters' moves again, over the ones on disk. Implies `only`
     * for them. The old moves stay until the new ones are in hand, so a writer
     * that fails loses nothing.
     */
    rewrite?: string[];
    /** Count tokens and price the moves (or draft, when `--stage draft`) stage instead of running it. */
    estimate?: boolean;
    /** Overrides the writer/drafter model for this run. */
    model?: string;
    /** Overrides `spec.drafter.format` for this run (`prose` or `script`). */
    format?: DraftFormat;
    /** Overrides `spec.drafter.speakers` for this run. */
    speakers?: ScriptSpeaker[];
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
    script?: ScriptLine[];
    estimate?: MovesEstimate;
    draftEstimate?: DraftEstimate;
    /** Files written, relative to the scene directory. */
    written: string[];
}
export declare const sha: (text: string) => string;
/** File-name slug for a character. */
export declare function characterSlug(name: string): string;
/** Validates an already-parsed scene spec object and computes its spec/intent hashes. */
export declare function parseSceneSpec(raw: unknown, opts?: {
    label?: string;
    readRelative?: (rel: string) => string;
}): {
    spec: SceneSpec;
    setup: string;
    intent: string;
    specHash: string;
    intentHash: string;
};
export declare function loadSceneSpec(scenePath: string, ufs?: UniverseFS): {
    spec: SceneSpec;
    setup: string;
    intent: string;
    specHash: string;
    intentHash: string;
};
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
