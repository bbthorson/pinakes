import { type UniverseInput } from '../universe.js';
import { type CharacterBrief, type MoveId, type NarratorHandoffBundle, type Presence, type SampleRollLog, type SecretConstraintRule } from './schemas.js';
import { type BuildSceneBriefsResult, type SceneBriefRequest } from './brief.js';
import { type SampleOutcome } from './sampler.js';
import { type ComposeNarratorOptions } from './compose.js';
import { type DecisionScorer } from './scorer.js';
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
