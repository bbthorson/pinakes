import { type WritableUniverseFS } from '../../fs.js';
import { type Universe } from '../../universe.js';
import type { CharacterBrief, NarratorHandoffBundle, SecretConstraintRule } from '../schemas.js';
import { type CharacterBriefPromptBundle } from '../brief.js';
import { type WriterUsage } from '../writer.js';
import { type DraftFormat, type DrafterSettings, type DraftInput, type ScriptSpeaker } from '../drafter.js';
import { sha, type RunSceneOptions, type RunSceneResult, type SceneManifest, type SceneManifestEntry, type SceneSpec, type SceneStage } from '../scene-spec.js';
export type CastMember = SceneSpec['characters'][number];
export interface SceneRun {
    u: Universe;
    options: RunSceneOptions;
    fs: WritableUniverseFS;
    /** The scene file's directory: every stage reads and writes here. */
    dir: string;
    spec: SceneSpec;
    setup: string;
    /** Narrator-only: read by the compose stage and nowhere else. */
    intent: string;
    stages: SceneStage[];
    rules: SecretConstraintRule[];
    manifest: SceneManifest;
    entries: Map<string, SceneManifestEntry>;
    errors: string[];
    warnings: string[];
    written: string[];
    /** The characters brief, moves and sample run for: all of them, unless `only` or `rewrite` was given. */
    selected: Set<string>;
    /** The characters whose moves on disk are to be replaced. */
    rewriting: Set<string>;
    /** Brief bundles built this run, by character name. */
    bundles: Map<string, CharacterBriefPromptBundle>;
    /** Each character's observed `after` block, once their dependencies are sampled. */
    afterTexts: Map<string, string>;
    drafterSettings: DrafterSettings;
    draftFormat: DraftFormat;
    speakers?: ScriptSpeaker[];
}
/** Loads the scene file (or inline spec) and the previous manifest. A bad spec is a result, not a run. */
export declare function startRun(options: RunSceneOptions): {
    run: SceneRun;
} | {
    result: RunSceneResult;
};
/**
 * Saves a character's checked moves with their provenance, and retires any
 * draw made from the moves they replace. A roll from before draws recorded
 * their moves has no hash to compare, so it is given the old moves' hash here.
 */
export declare function saveMoves(run: SceneRun, c: CastMember, brief: CharacterBrief, provenance: {
    briefHash: string;
    source: 'writer' | 'subagent';
    model?: string;
    usage?: WriterUsage;
}): void;
/** Why a character's roll can't be used, or undefined when it can. */
export declare function staleRoll(run: SceneRun, name: string): string | undefined;
export declare function ran(run: SceneRun, stage: SceneStage): void;
/** Totals the token use, writes `manifest.json` and builds the result. */
export declare function finish(run: SceneRun, ok: boolean, extra?: Partial<RunSceneResult>): RunSceneResult;
export declare function exists(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): boolean;
export declare function readText(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): string | undefined;
export declare function readJson<T>(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): T | undefined;
/** Writes a file under the scene directory and records it in `written`. */
export declare function writeFile(run: SceneRun, rel: string, content: string): void;
/** Resolves the book key from the scene spec, any saved moves file, or the story directory. */
export declare function resolveBookKey(run: SceneRun): string | undefined;
/**
 * Builds the observable-only `after` block for a character from already-sampled
 * dependency rolls. Strictly uses `stripToObservableSurface` so interiority,
 * `knows`, and `intent` never cross the firewall. `undefined` means it failed
 * (missing or foreign rolls) and errors say why; `allowMissing` is for
 * estimates, which price a scene before anything has been sampled.
 */
export declare function resolveAfterText(run: SceneRun, c: CastMember, allowMissing: boolean): string | undefined;
/** Builds one character's brief bundle into `run.bundles`. False, with an error, if it can't. */
export declare function buildBundle(run: SceneRun, c: CastMember, afterText: string | undefined): boolean;
export declare function writerSettingsFor(run: SceneRun, c: CastMember): import("../writer.js").WriterSettings;
/** The prompt the blind writer sees for a character: what `briefs/` holds and `briefHash` covers. */
export declare function writerPrompt(run: SceneRun, name: string): string;
/**
 * What the drafter sees for a handoff. Prior chapters come from the scene
 * file's story, not `handoff.book`: a handoff composed without moves on disk
 * carries no book.
 */
export declare function prepareDraft(run: SceneRun, handoff: NarratorHandoffBundle): DraftInput | undefined;
export { sha };
/** Runs `fn` over `items` with at most `limit` in flight; results keep input order. */
export declare function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]>;
