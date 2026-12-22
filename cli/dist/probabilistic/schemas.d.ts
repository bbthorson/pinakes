/**
 * Typed schemas for the probabilistic Scene-Mode writing layer:
 * - 3-Move Character Brief (A, B, C)
 * - Pre-sampling constraint rules (`doNotReveal` / `heldSecrets`)
 * - Seeded Sampler roll log
 * - POV-locked Narrator Handoff bundle (observable surface vs. POV interiority)
 */
import { z } from 'zod';
export declare const MoveIdSchema: z.ZodEnum<["A", "B", "C"]>;
export type MoveId = z.infer<typeof MoveIdSchema>;
export declare const CharacterMoveSchema: z.ZodObject<{
    id: z.ZodEnum<["A", "B", "C"]>;
    tactic: z.ZodString;
    notice: z.ZodString;
    say: z.ZodString;
    holdBack: z.ZodString;
    physicalTell: z.ZodString;
}, "strip", z.ZodTypeAny, {
    id: "A" | "B" | "C";
    tactic: string;
    notice: string;
    say: string;
    holdBack: string;
    physicalTell: string;
}, {
    id: "A" | "B" | "C";
    tactic: string;
    notice: string;
    say: string;
    holdBack: string;
    physicalTell: string;
}>;
export type CharacterMove = z.infer<typeof CharacterMoveSchema>;
export declare const ReasoningEffortSchema: z.ZodEnum<["none", "low", "medium", "high"]>;
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>;
export interface BriefRouteDecision {
    model?: string;
    reasoningEffort?: ReasoningEffort;
    matchedRule?: string;
    reason: string;
}
export declare const CharacterBriefSchema: z.ZodEffects<z.ZodObject<{
    character: z.ZodString;
    asOf: z.ZodString;
    book: z.ZodString;
    chapter: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
    beatType: z.ZodOptional<z.ZodString>;
    /** Optional audit fields recording which model & reasoning effort generated this brief. */
    briefModel: z.ZodOptional<z.ZodString>;
    reasoningEffort: z.ZodOptional<z.ZodEnum<["none", "low", "medium", "high"]>>;
    moves: z.ZodTuple<[z.ZodObject<{
        id: z.ZodEnum<["A", "B", "C"]>;
        tactic: z.ZodString;
        notice: z.ZodString;
        say: z.ZodString;
        holdBack: z.ZodString;
        physicalTell: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }>, z.ZodObject<{
        id: z.ZodEnum<["A", "B", "C"]>;
        tactic: z.ZodString;
        notice: z.ZodString;
        say: z.ZodString;
        holdBack: z.ZodString;
        physicalTell: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }>, z.ZodObject<{
        id: z.ZodEnum<["A", "B", "C"]>;
        tactic: z.ZodString;
        notice: z.ZodString;
        say: z.ZodString;
        holdBack: z.ZodString;
        physicalTell: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }>], null>;
}, "strip", z.ZodTypeAny, {
    character: string;
    book: string;
    chapter: string | number;
    asOf: string;
    moves: [{
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }];
    reasoningEffort?: "none" | "low" | "medium" | "high" | undefined;
    beatType?: string | undefined;
    briefModel?: string | undefined;
}, {
    character: string;
    book: string;
    chapter: string | number;
    asOf: string;
    moves: [{
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }];
    reasoningEffort?: "none" | "low" | "medium" | "high" | undefined;
    beatType?: string | undefined;
    briefModel?: string | undefined;
}>, {
    character: string;
    book: string;
    chapter: string | number;
    asOf: string;
    moves: [{
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }];
    reasoningEffort?: "none" | "low" | "medium" | "high" | undefined;
    beatType?: string | undefined;
    briefModel?: string | undefined;
}, {
    character: string;
    book: string;
    chapter: string | number;
    asOf: string;
    moves: [{
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }, {
        id: "A" | "B" | "C";
        tactic: string;
        notice: string;
        say: string;
        holdBack: string;
        physicalTell: string;
    }];
    reasoningEffort?: "none" | "low" | "medium" | "high" | undefined;
    beatType?: string | undefined;
    briefModel?: string | undefined;
}>;
export type CharacterBrief = z.infer<typeof CharacterBriefSchema>;
export interface HoldUntil {
    book?: string;
    chapter?: number;
    date?: string;
}
export interface SecretConstraintRule {
    id: string;
    description: string;
    terms: string[];
    patterns: string[];
    holdUntil?: HoldUntil;
    checkFields: ('tactic' | 'notice' | 'say' | 'holdBack' | 'physicalTell')[];
}
export interface MoveMaskResult {
    moveId: MoveId;
    masked: boolean;
    reasons: string[];
}
export interface SampleRollLog {
    seedInput: string;
    seedHash: string;
    u: number;
    floor: number;
    temperature: number;
    beatType?: string;
    briefModel?: string;
    reasoningEffort?: ReasoningEffort;
    /** Scene id the seed included, when the roll belonged to a named scene. */
    scene?: string;
    reroll?: string | number;
    scorer: string;
    rawProbs: Record<MoveId, number>;
    maskedMoves: MoveId[];
    maskReasons: Partial<Record<MoveId, string[]>>;
    floorDroppedMoves: MoveId[];
    adjustedProbs: Record<MoveId, number>;
    chosenMoveId: MoveId;
    chosenMove: CharacterMove;
}
/**
 * The observable surface of a non-POV character's winning move.
 * `notice`, `holdBack`, and `tactic` are structurally absent so third-person-limited
 * head-hopping is prevented in code.
 */
/**
 * Whether a character shares the POV character's room. A `remote` character
 * (a group chat, a phone call) reaches the scene only through the medium, so
 * the narrator gets no physical tell for them.
 */
export type Presence = 'in-room' | 'remote';
export interface ObservableCharacterMove {
    character: string;
    characterId?: string;
    say: string;
    /** Empty for a `remote` character: the POV character can't see them. */
    physicalTell: string;
    /** Set only for a `remote` character. */
    presence?: Presence;
}
export interface PovCharacterMove {
    character: string;
    characterId?: string;
    id: MoveId;
    tactic: string;
    notice: string;
    say: string;
    holdBack: string;
    physicalTell: string;
}
export interface NarratorHandoffBundle {
    book?: string;
    chapter?: number | string;
    asOf?: string;
    sceneSetup: string;
    /**
     * The author's direction for this scene, for the narrator only. It never
     * reaches a brief, the move writer or the scorer.
     */
    intent?: string;
    pov: PovCharacterMove;
    others: ObservableCharacterMove[];
    writingGuide?: {
        path: string;
        content?: string;
    };
    narratorGuidance: string[];
}
export declare const ScriptLineSchema: z.ZodObject<{
    speaker: z.ZodString;
    text: z.ZodString;
    direction: z.ZodOptional<z.ZodString>;
    spoken: z.ZodOptional<z.ZodBoolean>;
    pauseAfterMs: z.ZodOptional<z.ZodNumber>;
    paragraph: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    text: string;
    speaker: string;
    direction?: string | undefined;
    spoken?: boolean | undefined;
    pauseAfterMs?: number | undefined;
    paragraph?: number | undefined;
}, {
    text: string;
    speaker: string;
    direction?: string | undefined;
    spoken?: boolean | undefined;
    pauseAfterMs?: number | undefined;
    paragraph?: number | undefined;
}>;
export type ScriptLine = z.infer<typeof ScriptLineSchema>;
export declare const SceneScriptSchema: z.ZodObject<{
    title: z.ZodOptional<z.ZodString>;
    lines: z.ZodArray<z.ZodObject<{
        speaker: z.ZodString;
        text: z.ZodString;
        direction: z.ZodOptional<z.ZodString>;
        spoken: z.ZodOptional<z.ZodBoolean>;
        pauseAfterMs: z.ZodOptional<z.ZodNumber>;
        paragraph: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        text: string;
        speaker: string;
        direction?: string | undefined;
        spoken?: boolean | undefined;
        pauseAfterMs?: number | undefined;
        paragraph?: number | undefined;
    }, {
        text: string;
        speaker: string;
        direction?: string | undefined;
        spoken?: boolean | undefined;
        pauseAfterMs?: number | undefined;
        paragraph?: number | undefined;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    lines: {
        text: string;
        speaker: string;
        direction?: string | undefined;
        spoken?: boolean | undefined;
        pauseAfterMs?: number | undefined;
        paragraph?: number | undefined;
    }[];
    title?: string | undefined;
}, {
    lines: {
        text: string;
        speaker: string;
        direction?: string | undefined;
        spoken?: boolean | undefined;
        pauseAfterMs?: number | undefined;
        paragraph?: number | undefined;
    }[];
    title?: string | undefined;
}>;
export type SceneScript = z.infer<typeof SceneScriptSchema>;
