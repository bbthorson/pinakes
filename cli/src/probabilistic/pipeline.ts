/**
 * Scene Mode one step at a time, on an open universe: briefs, sampling, the
 * narrator handoff, and `sceneRun` chaining the last two. These are the
 * universe-level entry points the CLI's `brief` / `sample` / `compose` /
 * `scene-run`, the MCP server and the scene-file stages all call, so they
 * cannot reach different verdicts. The pure work underneath (no universe)
 * lives in brief.ts, sampler.ts, scorer.ts and compose.ts.
 */
import { compileProject } from '../compiler/atproto.js';
import { getBookKeyFromDir } from '../compiler/first-appearances.js';
import { buildContext, renderMarkdown } from '../context/bundle.js';
import { resolveStory } from '../stories.js';
import { openInput as open, type UniverseInput } from '../universe.js';
import {
  CharacterBriefSchema,
  type CharacterBrief,
  type MoveId,
  type MoveMaskResult,
  type NarratorHandoffBundle,
  type Presence,
  type SampleRollLog,
  type SecretConstraintRule,
} from './schemas.js';
import {
  buildSceneBriefBundles,
  collectConstraintRules,
  evaluateDeterministicMask,
  type BuildSceneBriefsResult,
  type SceneBriefRequest,
} from './brief.js';
import { MOVE_IDS, sampleCharacterMove, type SampleOutcome } from './sampler.js';
import { composeNarratorBundle, type ComposeNarratorOptions, type WinningCharacterMove } from './compose.js';
import { createDecisionScorer, scoreBriefWithScorer, type DecisionScorer } from './scorer.js';

/** Assembles Scene-Mode 3-Move Character Brief prompt bundles with the information firewall enforced. */
export function briefBundles(
  input: UniverseInput,
  request: Omit<SceneBriefRequest, 'book'> & { book?: string }
): BuildSceneBriefsResult {
  const u = open(input);
  // The book key goes into every sampler seed, so a story that names no book,
  // or two, must not quietly label the brief with the raw value or the first hit.
  const found = resolveStory(u.engine, request.story);
  if ('error' in found) return { bundles: [], errors: [found.error] };
  const { records } = compileProject(u.root, u.config, u.registry, u.engine, { write: false });
  const book = request.book ?? getBookKeyFromDir(found.dir);
  return buildSceneBriefBundles(u.root, u.config, u.registry, u.engine, records, { ...request, book });
}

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
export async function sampleBrief(
  input: UniverseInput,
  brief: CharacterBrief,
  options: SampleBriefOptions = {}
): Promise<SampleOutcome> {
  const u = open(input);
  const validated = CharacterBriefSchema.parse(brief);
  const rules = collectConstraintRules(u.config, options.extraConstraints);
  const detMask = evaluateDeterministicMask(validated, rules);

  let rawProbs = options.rawProbs;
  let scorerName = 'manual';
  const combinedMask: Record<MoveId, MoveMaskResult> = {
    A: { ...detMask.A, reasons: [...detMask.A.reasons] },
    B: { ...detMask.B, reasons: [...detMask.B.reasons] },
    C: { ...detMask.C, reasons: [...detMask.C.reasons] },
  };

  if (!rawProbs) {
    const scorer = options.scorer ?? createDecisionScorer(u.config);
    scorerName = scorer.name;
    const { records } = compileProject(u.root, u.config, u.registry, u.engine, { write: false });
    const ctxRes = buildContext(u.root, u.config, u.registry, u.engine, records, validated.character, validated.asOf, {
      fullState: false,
      story: options.story ?? validated.book,
      chapter: validated.chapter,
    });
    const ctxMd = ctxRes.bundle ? renderMarkdown(ctxRes.bundle) : `Character: ${validated.character}`;
    const scored = await scoreBriefWithScorer(scorer, validated, {
      contextMarkdown: ctxMd,
      sceneSetup: options.sceneSetup ?? '',
      constraints: rules,
      leakThreshold: u.config.probabilistic.escalation.leakThreshold,
    });
    rawProbs = scored.rawProbs;
    for (const id of MOVE_IDS) {
      const sem = scored.semanticMask[id];
      if (sem?.masked) {
        combinedMask[id].masked = true;
        combinedMask[id].reasons.push(...sem.reasons);
      }
    }
  }

  const beatType = options.beatType ?? validated.beatType;
  const samplingCfg = u.config.probabilistic.sampling;
  const temperature =
    options.temperature ??
    (beatType && samplingCfg.beatTemperatures[beatType] !== undefined
      ? samplingCfg.beatTemperatures[beatType]
      : samplingCfg.temperature);

  return sampleCharacterMove(validated, {
    rawProbs,
    mask: combinedMask,
    floor: options.floor ?? samplingCfg.floor,
    temperature,
    scene: options.scene,
    reroll: options.reroll,
    scorer: scorerName,
  });
}

export interface SampleBriefsResult {
  outcomes: { brief: CharacterBrief; outcome: SampleOutcome }[];
  logs: SampleRollLog[];
  errors: string[];
}

/**
 * Samples a batch of 3-Move Character Briefs in a single invocation,
 * preserving deterministic per-character seeds and returning all roll logs.
 */
export async function sampleBriefs(
  input: UniverseInput,
  briefs: CharacterBrief[],
  options: SampleBriefOptions = {}
): Promise<SampleBriefsResult> {
  const u = open(input);
  const outcomes: { brief: CharacterBrief; outcome: SampleOutcome }[] = [];
  const logs: SampleRollLog[] = [];
  const errors: string[] = [];

  for (const raw of briefs) {
    const validated = CharacterBriefSchema.parse(raw);
    const outcome = await sampleBrief(u, validated, options);
    outcomes.push({ brief: validated, outcome });
    if (outcome.ok && outcome.log) {
      logs.push(outcome.log);
    } else {
      errors.push(`${validated.character}: ${outcome.error ?? 'Sampling failed.'}`);
    }
  }

  return { outcomes, logs, errors };
}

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
export async function sceneRun(
  input: UniverseInput,
  briefs: CharacterBrief[],
  options: SceneRunOptions
): Promise<SceneRunResult> {
  const u = open(input);
  if (briefs.length === 0) {
    return { logs: [], errors: ['sceneRun requires at least one character brief.'] };
  }
  const sampled = await sampleBriefs(u, briefs, options);
  if (sampled.errors.length > 0) {
    return { logs: sampled.logs, errors: sampled.errors };
  }

  const winningMoves: WinningCharacterMove[] = sampled.outcomes.map(({ brief, outcome }) => ({
    character: brief.character,
    move: outcome.log!.chosenMove,
    ...presenceOf(options.presence, brief.character),
  }));

  const first = sampled.outcomes[0].brief;
  const composed = composeNarrator(u, {
    book: options.book ?? first.book,
    chapter: options.chapter ?? first.chapter,
    asOf: options.asOf ?? first.asOf,
    povCharacter: options.povCharacter,
    sceneSetup: options.sceneSetup ?? '',
    ...(options.intent ? { intent: options.intent } : {}),
    winningMoves,
    writingGuidePath: options.writingGuidePath,
  });

  return {
    logs: sampled.logs,
    bundle: composed.bundle,
    errors: composed.errors,
  };
}

/** Assembles a POV-locked Single Narrator Pen Handoff bundle. */
export function composeNarrator(
  input: UniverseInput,
  options: Omit<ComposeNarratorOptions, 'projectRoot' | 'ufs'>
): { bundle?: NarratorHandoffBundle; errors: string[]; warnings: string[] } {
  const u = open(input);
  const writingGuidePath = options.writingGuidePath ?? u.config.probabilistic.review.paths.writingGuide;
  const writingGuideMode = options.writingGuideMode ?? u.config.probabilistic.review.writingGuideMode;
  return composeNarratorBundle({
    ...options,
    writingGuidePath,
    writingGuideMode,
    projectRoot: u.root,
    ufs: u.engine.ufs,
  });
}


function presenceOf(map: Record<string, Presence> | undefined, character: string): { presence?: Presence } {
  if (!map) return {};
  const hit = Object.entries(map).find(([k]) => k.trim().toLowerCase() === character.trim().toLowerCase());
  return hit && hit[1] === 'remote' ? { presence: 'remote' } : {};
}
