/**
 * Scene-Mode orchestration: briefs, sampling and the narrator handoff, run
 * one step at a time or as a scene. `index.ts` re-exports these under the
 * same names, so they stay public API.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'path';
import YAML from 'yaml';
import { z } from 'zod';
import { compileProject } from '../compiler/atproto.js';
import { getBookKeyFromDir } from '../compiler/first-appearances.js';
import { buildContext, renderMarkdown } from '../context/bundle.js';
import { openInput as open, type Universe, type UniverseInput } from '../universe.js';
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
  renderWriterBriefPrompt,
  type BuildSceneBriefsResult,
  type CharacterBriefPromptBundle,
  type SceneBriefRequest,
} from './brief.js';
import { MOVE_IDS, sampleCharacterMove, type SampleOutcome } from './sampler.js';
import {
  composeNarratorBundle,
  renderNarratorBundleMarkdown,
  stripToObservableSurface,
  type ComposeNarratorOptions,
  type WinningCharacterMove,
} from './compose.js';
import { createDecisionScorer, scoreBriefWithScorer, type DecisionScorer } from './scorer.js';
import {
  createWriterClient,
  estimateMoves,
  resolveWriterSettings,
  writeCharacterMoves,
  type MovesEstimate,
  type WriterClient,
  type WriterEffort,
  type WriterUsage,
} from './writer.js';
import {
  draftSceneProse,
  estimateDraft,
  resolveDrafterSettings,
  type DraftEstimate,
  type DraftInput,
  type PriorChapterProse,
} from './drafter.js';

/** Assembles Scene-Mode 3-Move Character Brief prompt bundles with the information firewall enforced. */
export function briefBundles(
  input: UniverseInput,
  request: Omit<SceneBriefRequest, 'book'> & { book?: string }
): BuildSceneBriefsResult {
  const u = open(input);
  const { records } = compileProject(u.root, u.config, u.registry, u.engine, { write: false });
  const needle = request.story.toLowerCase();
  const matchedStory = u.engine
    .getStories()
    .find((s) => path.basename(s).toLowerCase().includes(needle) || getBookKeyFromDir(s) === needle);
  const book = request.book ?? (matchedStory ? getBookKeyFromDir(matchedStory) : request.story);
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

// ---------------------------------------------------------------------------
// Scene files (`pinakes scene`)
// ---------------------------------------------------------------------------

/**
 * A scene file: everything one scene's brief, moves, sample and compose
 * stages need, in one place. Its outputs are written next to it.
 */
export const SceneSpecSchema = z
  .object({
    /** Goes into every character's seed, so two scenes on one date draw apart. */
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'lowercase letters, digits and hyphens'),
    /** Story directory, matched as `pinakes brief --story` matches it. */
    story: z.string(),
    book: z.string().optional(),
    chapter: z.union([z.number().int().positive(), z.string()]),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'),
    pov: z.string(),
    beatType: z.string().optional(),
    /** Scene setup text. Give this or `setupFile`. */
    setup: z.string().optional(),
    /** Scene setup file, relative to the scene file. */
    setupFile: z.string().optional(),
    /**
     * Where the scene should land, for the narrator only: it goes into the
     * handoff and never into a brief, the writer's request or the scorer.
     * Give this or `intentFile`.
     */
    intent: z.string().optional(),
    /** Intent file, relative to the scene file. */
    intentFile: z.string().optional(),
    reroll: z.union([z.string(), z.number()]).optional(),
    scorer: z.enum(['clef', 'clef-flash', 'llm', 'mock']).optional(),
    floor: z.number().min(0).max(1).optional(),
    temperature: z.number().positive().optional(),
    writingGuide: z.string().optional(),
    writingGuideMode: z.enum(['embed', 'path']).optional(),
    characters: z
      .array(
        z.object({
          name: z.string(),
          presence: z.enum(['in-room', 'remote']).default('in-room'),
          /**
           * What this character alone knows going into the scene: a reveal
           * they bring, a fact the others don't have. It goes into their own
           * brief and their own scorer, never anyone else's brief and never
           * the handoff (their moves carry whatever they say of it).
           */
          knows: z.string().optional(),
          /**
           * Optional list of other characters in this scene whose winning
           * observable move (`say`, plus `physicalTell` if in-room) this
           * character hears/sees before acting. Runs in topological waves.
           */
          after: z.array(z.string()).optional(),
          /** This character's own writer model and effort, over the scene's. */
          writer: z
            .object({
              model: z.string().optional(),
              effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
            })
            .optional(),
        })
      )
      .min(1),
    writer: z
      .object({
        model: z.string().optional(),
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
      })
      .optional(),
    drafter: z
      .object({
        model: z.string().optional(),
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
        priorChapters: z.number().int().min(0).optional(),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.setup && !v.setupFile) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give `setup` or `setupFile`.' });
    }
    if (v.intent && v.intentFile) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give `intent` or `intentFile`, not both.' });
    }
    if (v.setup && v.setupFile) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give `setup` or `setupFile`, not both.' });
    }
    const names = v.characters.map((c) => c.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A character is listed twice.' });
    }
    if (!names.includes(v.pov.trim().toLowerCase())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `POV character '${v.pov}' is not in \`characters\`.` });
    }
    // Validate `after` dependencies: known cast members, no self-reference, acyclic.
    const deps = new Map<string, string[]>();
    for (const c of v.characters) {
      const me = c.name.trim().toLowerCase();
      const list = (c.after ?? []).map((a) => a.trim().toLowerCase());
      for (const target of list) {
        if (target === me) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${c.name} cannot list itself in \`after\`.` });
        } else if (!names.includes(target)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${c.name} lists unknown character '${target}' in \`after\`.` });
        }
      }
      deps.set(me, list);
    }
    const state = new Map<string, 'visiting' | 'done'>();
    const hasCycle = (node: string): boolean => {
      if (state.get(node) === 'visiting') return true;
      if (state.get(node) === 'done') return false;
      state.set(node, 'visiting');
      for (const d of deps.get(node) ?? []) {
        if (names.includes(d) && hasCycle(d)) return true;
      }
      state.set(node, 'done');
      return false;
    };
    if (names.some((n) => hasCycle(n))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Cyclic `after` dependency among characters.' });
    }
  });
export type SceneSpec = z.infer<typeof SceneSpecSchema>;

export type SceneStage = 'brief' | 'moves' | 'sample' | 'compose' | 'draft';
export const SCENE_STAGES: readonly SceneStage[] = ['brief', 'moves', 'sample', 'compose', 'draft'];

/** Heads a character's `knows`, in their brief and their scorer's setup. */
export const KNOWS_HEADING = 'Only you know this going in; nobody else in the scene does until you say it:';

/** Added to a remote character's setup, so their moves aim at what they'd send. */
export const REMOTE_SETUP_NOTE =
  'You are not in the room. You take part only through what you send (messages, a call) and when you send it; nobody there can see you.';

/** Heads the observable moves of earlier characters when a cast entry uses `after:`. */
export const AFTER_HEADING = 'Already happened in this scene (only what you could observe):';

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
  totals?: { inputTokens: number; outputTokens: number; cost?: number };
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

const sha = (text: string) => crypto.createHash('sha256').update(text, 'utf-8').digest('hex');

/** File-name slug for a character. */
export function characterSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function loadSceneSpec(scenePath: string): {
  spec: SceneSpec;
  setup: string;
  intent: string;
  specHash: string;
  intentHash: string;
} {
  const raw = fs.readFileSync(scenePath, 'utf-8');
  const parsed = SceneSpecSchema.safeParse(YAML.parse(raw));
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'scene'}: ${i.message}`).join('; ');
    throw new Error(`Invalid scene file ${scenePath}: ${why}`);
  }
  const spec = parsed.data;
  const setup = spec.setupFile
    ? fs.readFileSync(path.resolve(path.dirname(scenePath), spec.setupFile), 'utf-8')
    : (spec.setup ?? '');
  const intent = spec.intentFile
    ? fs.readFileSync(path.resolve(path.dirname(scenePath), spec.intentFile), 'utf-8')
    : (spec.intent ?? '');
  // `specHash` excludes narrator-only `intent` / `intentFile` so refining
  // intent after `sample` does not invalidate earlier stages in the manifest.
  const { intent: _i, intentFile: _if, ...characterFacingSpec } = spec;
  const specHash = sha(JSON.stringify(characterFacingSpec) + '\n---\n' + setup);
  const intentHash = sha(intent);
  return { spec, setup, intent, specHash, intentHash };
}

function readJson<T>(file: string): T | undefined {
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
}

function writeFile(dir: string, rel: string, content: string, written: string[]) {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf-8');
  written.push(rel);
}

function knowsBlock(knows: string | undefined): string {
  return knows?.trim() ? `${KNOWS_HEADING}\n${knows.trim()}` : '';
}

function afterBlock(
  observed: { character: string; say: string; physicalTell: string; presence?: Presence }[]
): string {
  if (!observed.length) return '';
  const lines = observed.map((o) =>
    o.presence === 'remote' || !o.physicalTell.trim()
      ? `- ${o.character} (remote): "${o.say}"`
      : `- ${o.character}: "${o.say}" (Physical tell: ${o.physicalTell})`
  );
  return `${AFTER_HEADING}\n${lines.join('\n')}`;
}

/** Partitions characters into topological waves respecting `after:` dependencies. */
function computeWaves(characters: SceneSpec['characters']): SceneSpec['characters'][] {
  const waves: SceneSpec['characters'][] = [];
  const placed = new Set<string>();
  let remaining = [...characters];
  while (remaining.length) {
    const wave = remaining.filter((c) =>
      (c.after ?? []).every((dep) => placed.has(dep.trim().toLowerCase()))
    );
    if (!wave.length) break;
    waves.push(wave);
    for (const c of wave) placed.add(c.name.trim().toLowerCase());
    remaining = remaining.filter((c) => !placed.has(c.name.trim().toLowerCase()));
  }
  return waves;
}

/** The setup one character's brief gets: the shared setup, then what's theirs. */
function setupFor(setup: string, presence: Presence, knows?: string, afterText?: string): string {
  const own = [presence === 'remote' ? REMOTE_SETUP_NOTE : '', afterText ?? '', knowsBlock(knows)].filter(Boolean);
  return own.length ? `${setup.trim()}\n\n${own.join('\n\n')}\n` : setup;
}

/**
 * The setup one character's scorer gets. Unchanged without `knows` or `after`,
 * so draws for scenes without them reproduce; with them, the scorer sees what
 * the character knows and has observed so far.
 */
function scorerSetupFor(setup: string, knows?: string, afterText?: string): string {
  const own = [afterText ?? '', knowsBlock(knows)].filter(Boolean);
  return own.length ? `${setup.trim()}\n\n${own.join('\n\n')}\n` : setup;
}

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
export async function runScene(options: RunSceneOptions): Promise<RunSceneResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const written: string[] = [];
  const now = options.now ?? (() => new Date());
  const scenePath = path.resolve(options.scenePath);
  const dir = path.dirname(scenePath);

  let loaded: ReturnType<typeof loadSceneSpec>;
  try {
    loaded = loadSceneSpec(scenePath);
  } catch (e: any) {
    return { ok: false, errors: [e.message], warnings, written };
  }
  // `intent` is read here and used only by the compose stage below.
  const { spec, setup, intent, specHash, intentHash } = loaded;
  const u: Universe = open(options.universe);
  const stages = options.stages ?? [...SCENE_STAGES];
  const rules = collectConstraintRules(u.config);

  const previous = readJson<SceneManifest>(path.join(dir, 'manifest.json'));
  const entries = new Map<string, SceneManifestEntry>();
  for (const c of spec.characters) {
    const prior = previous?.characters.find((e) => e.character === c.name);
    entries.set(c.name, { ...(prior ?? {}), character: c.name, presence: c.presence });
  }
  const manifest: SceneManifest = {
    scene: spec.id,
    specHash,
    intentHash,
    // Stages already run on this same character-facing spec stay recorded,
    // even if narrator-only `intent` changed before re-running `compose`.
    stagesRun: previous?.specHash === specHash ? [...previous.stagesRun] : [],
    characters: [],
    ...(previous?.draft ? { draft: { ...previous.draft } } : {}),
    updatedAt: now().toISOString(),
  };
  const ran = (stage: SceneStage) => {
    if (!manifest.stagesRun.includes(stage)) manifest.stagesRun.push(stage);
    manifest.stagesRun.sort((a, b) => SCENE_STAGES.indexOf(a) - SCENE_STAGES.indexOf(b));
  };
  const finish = (ok: boolean, extra: Partial<RunSceneResult> = {}): RunSceneResult => {
    manifest.characters = spec.characters.map((c) => entries.get(c.name)!);
    const usages: WriterUsage[] = [
      ...manifest.characters.filter((e) => e.usage).map((e) => e.usage!),
      ...(manifest.draft?.usage ? [manifest.draft.usage] : []),
    ];
    if (usages.length) {
      const inputTokens = usages.reduce((n, u) => n + (u.inputTokens ?? 0), 0);
      const outputTokens = usages.reduce((n, u) => n + (u.outputTokens ?? 0), 0);
      const priced = usages.every((u) => u.cost !== undefined);
      manifest.totals = {
        inputTokens,
        outputTokens,
        ...(priced ? { cost: usages.reduce((n, u) => n + (u.cost ?? 0), 0) } : {}),
      };
    }
    writeFile(dir, 'manifest.json', JSON.stringify(manifest, null, 2) + '\n', written);
    return { ok, errors, warnings, written, manifest, ...extra };
  };

  const charByNorm = new Map(spec.characters.map((c) => [c.name.trim().toLowerCase(), c]));
  const waves = computeWaves(spec.characters);
  const estimateOnlyDraft = Boolean(options.estimate && stages.length === 1 && stages[0] === 'draft');
  const needBundles = !estimateOnlyDraft && (stages.includes('brief') || stages.includes('moves') || options.estimate);
  const bundles = new Map<string, CharacterBriefPromptBundle>();
  const afterTexts = new Map<string, string>();

  // Builds the observable-only `after` block for a character from already-sampled
  // dependency rolls. Strictly uses `stripToObservableSurface` so interiority,
  // `knows`, and `intent` never cross the firewall.
  const resolveAfterText = (c: SceneSpec['characters'][number], allowMissing: boolean): string | undefined => {
    if (!c.after?.length) return '';
    const observed: { character: string; say: string; physicalTell: string; presence?: Presence }[] = [];
    for (const depName of c.after) {
      const depChar = charByNorm.get(depName.trim().toLowerCase());
      if (!depChar) continue;
      const rel = `rolls/${characterSlug(depChar.name)}.json`;
      const log = readJson<SampleRollLog>(path.join(dir, rel));
      if (!log) {
        if (!allowMissing) {
          errors.push(`${c.name}: depends on '${depChar.name}' via \`after\`, but ${rel} is missing. Run earlier waves through sample first.`);
        }
        continue;
      }
      if (log.scene !== spec.id) {
        if (!allowMissing) {
          errors.push(`${c.name}: ${rel} was not drawn for scene '${spec.id}'. Run the sample stage again.`);
        }
        continue;
      }
      observed.push(
        stripToObservableSurface({
          character: depChar.name,
          move: log.chosenMove,
          presence: depChar.presence,
        })
      );
    }
    if (errors.length && !allowMissing) return undefined;
    return afterBlock(observed);
  };

  const writerSettingsFor = (c: SceneSpec['characters'][number]) =>
    resolveWriterSettings(u.config, bundles.get(c.name)!, {
      model: options.model ?? c.writer?.model ?? spec.writer?.model,
      effort: (c.writer?.effort ?? spec.writer?.effort) as WriterEffort | undefined,
    });
  const renderPrompt = (name: string) => renderWriterBriefPrompt(bundles.get(name)!);
  const briefHash = (name: string) => sha(renderPrompt(name));

  const drafterSettings = resolveDrafterSettings(u.config, {
    model: options.model ?? spec.drafter?.model,
    effort: spec.drafter?.effort as WriterEffort | undefined,
    priorChapters: spec.drafter?.priorChapters,
  });

  const loadPriorChapters = (count: number): PriorChapterProse[] => {
    if (count <= 0) return [];
    const targetNum = typeof spec.chapter === 'number' ? spec.chapter : Number(String(spec.chapter).trim());
    if (!Number.isFinite(targetNum)) return [];
    const needle = spec.story.toLowerCase();
    const matchedStory = u.engine
      .getStories()
      .find((s) => path.basename(s).toLowerCase().includes(needle) || getBookKeyFromDir(s) === needle);
    if (!matchedStory) return [];
    return u.engine
      .loadChapters(matchedStory)
      .filter((ch) => typeof ch.chapterNum === 'number' && ch.chapterNum < targetNum && ch.body.trim().length > 0)
      .sort((a, b) => Number(a.chapterNum) - Number(b.chapterNum))
      .slice(-count)
      .map((ch) => ({ chapterNum: ch.chapterNum, title: ch.title, body: ch.body }));
  };

  const buildDraftInput = (bundle: NarratorHandoffBundle): DraftInput => {
    let writingGuideContent = bundle.writingGuide?.content;
    if (!writingGuideContent && bundle.writingGuide?.path) {
      const abs = path.resolve(u.root, bundle.writingGuide.path);
      if (u.engine.ufs.exists(abs)) {
        writingGuideContent = u.engine.ufs.readFile(abs).trim();
      }
    }
    return {
      handoff: bundle,
      ...(writingGuideContent ? { writingGuideContent } : {}),
      priorChapters: loadPriorChapters(drafterSettings.priorChapters),
    };
  };

  // `--estimate`: price the draft stage (when `--stage draft`) or the moves stage.
  if (estimateOnlyDraft) {
    const savedHandoff = readJson<NarratorHandoffBundle>(path.join(dir, 'handoff.json'));
    if (!savedHandoff) {
      errors.push('handoff.json is missing. Run the compose stage first.');
      return finish(false);
    }
    let client: WriterClient;
    try {
      client = options.drafterClient ?? options.writerClient ?? createWriterClient(drafterSettings.apiKeyEnv);
    } catch (e: any) {
      errors.push(e.message);
      return finish(false);
    }
    const draftEstimate = await estimateDraft(client, buildDraftInput(savedHandoff), drafterSettings);
    manifest.draftEstimate = draftEstimate;
    return finish(true, { draftEstimate });
  }

  if (options.estimate) {
    for (const c of spec.characters) {
      const afterText = resolveAfterText(c, true) ?? '';
      const res = briefBundles(u, {
        story: spec.story,
        ...(spec.book ? { book: spec.book } : {}),
        chapter: spec.chapter,
        asOf: spec.asOf,
        characters: [c.name],
        sceneSetup: setupFor(setup, c.presence, c.knows, afterText),
        ...(spec.beatType ? { beatType: spec.beatType } : {}),
      });
      if (res.errors.length || res.bundles.length !== 1) {
        errors.push(...(res.errors.length ? res.errors : [`${c.name}: no brief bundle was built.`]));
        continue;
      }
      bundles.set(c.name, res.bundles[0]);
    }
    if (errors.length) return finish(false);
    let client: WriterClient;
    try {
      client = options.writerClient ?? createWriterClient(u.config.probabilistic.writer.apiKeyEnv);
    } catch (e: any) {
      errors.push(e.message);
      return finish(false);
    }
    const estimate = await estimateMoves(
      client,
      spec.characters.map((c) => {
        const bundle = bundles.get(c.name)!;
        return { bundle, settings: writerSettingsFor(c) };
      })
    );
    manifest.estimate = estimate;
    return finish(true, { estimate });
  }

  let writerClient: WriterClient | undefined;
  const getWriterClient = (): WriterClient | undefined => {
    if (writerClient) return writerClient;
    try {
      writerClient = options.writerClient ?? createWriterClient(u.config.probabilistic.writer.apiKeyEnv);
      return writerClient;
    } catch (e: any) {
      errors.push(e.message);
      return undefined;
    }
  };
  const scorer =
    stages.includes('sample')
      ? (options.scorer ?? (spec.scorer ? createDecisionScorer(u.config, { provider: spec.scorer }) : undefined))
      : undefined;

  // Process `brief`, `moves`, and `sample` wave by wave so reactive characters
  // (`after:`) see the winning observable moves of earlier waves.
  if (stages.includes('brief') || stages.includes('moves') || stages.includes('sample')) {
    for (const wave of waves) {
      for (const c of wave) {
        const afterText = resolveAfterText(c, false);
        if (afterText === undefined) continue;
        afterTexts.set(c.name, afterText);
      }
      if (errors.length) return finish(false);

      if (needBundles) {
        for (const c of wave) {
          const res = briefBundles(u, {
            story: spec.story,
            ...(spec.book ? { book: spec.book } : {}),
            chapter: spec.chapter,
            asOf: spec.asOf,
            characters: [c.name],
            sceneSetup: setupFor(setup, c.presence, c.knows, afterTexts.get(c.name)),
            ...(spec.beatType ? { beatType: spec.beatType } : {}),
          });
          if (res.errors.length || res.bundles.length !== 1) {
            errors.push(...(res.errors.length ? res.errors : [`${c.name}: no brief bundle was built.`]));
            continue;
          }
          bundles.set(c.name, res.bundles[0]);
        }
        if (errors.length) return finish(false);
      }

      if (stages.includes('brief')) {
        for (const c of wave) {
          const prompt = renderPrompt(c.name);
          writeFile(dir, `briefs/${characterSlug(c.name)}.md`, prompt, written);
          entries.get(c.name)!.briefHash = sha(prompt);
        }
      }

      if (stages.includes('moves')) {
        // Decide, in cast order, who needs writing. Moves on disk are kept.
        const toWrite: { c: SceneSpec['characters'][number]; rel: string; current: string }[] = [];
        for (const c of wave) {
          const entry = entries.get(c.name)!;
          const rel = `moves/${characterSlug(c.name)}.json`;
          const current = briefHash(c.name);
          entry.briefHash = current;
          if (fs.existsSync(path.join(dir, rel))) {
            if (entry.movesFromBriefHash && entry.movesFromBriefHash !== current) {
              errors.push(
                `${c.name}: ${rel} was written from an older brief. Delete it to write the moves again, or check it against briefs/${characterSlug(c.name)}.md and delete its movesFromBriefHash in manifest.json.`
              );
              continue;
            }
            if (!entry.movesFromBriefHash) {
              entry.movesFromBriefHash = current;
              entry.movesSource = 'hand';
            }
            continue;
          }
          toWrite.push({ c, rel, current });
        }

        if (toWrite.length) {
          const client = getWriterClient();
          if (!client) return finish(false);
          // One request per character, each carrying only that character's
          // brief, run side by side. Results are applied in cast order, so the
          // files and messages don't depend on which request finished first.
          const results = await mapLimit(toWrite, u.config.probabilistic.writer.concurrency, ({ c }) =>
            writeCharacterMoves(client, bundles.get(c.name)!, writerSettingsFor(c), rules)
          );
          toWrite.forEach(({ c, rel, current }, i) => {
            const res = results[i];
            const entry = entries.get(c.name)!;
            if (res.usage) entry.usage = res.usage;
            if (res.model) entry.model = res.model;
            if (!res.ok || !res.brief) {
              errors.push(res.error ?? `${c.name}: the writer failed.`);
              return;
            }
            const masked = (['A', 'B', 'C'] as const).filter((id) => res.mask?.[id].masked);
            if (masked.length) warnings.push(`${c.name}: move${masked.length > 1 ? 's' : ''} ${masked.join(', ')} masked by held-secret rules.`);
            writeFile(dir, rel, JSON.stringify(res.brief, null, 2) + '\n', written);
            entry.movesFromBriefHash = current;
            entry.movesSource = 'writer';
          });
        }
        if (errors.length) return finish(false);
      }

      if (stages.includes('sample')) {
        const briefs: CharacterBrief[] = [];
        for (const c of wave) {
          const rel = `moves/${characterSlug(c.name)}.json`;
          const raw = readJson<unknown>(path.join(dir, rel));
          if (raw === undefined) {
            errors.push(`${c.name}: ${rel} is missing. Run the moves stage first.`);
            continue;
          }
          const parsed = CharacterBriefSchema.safeParse(raw);
          if (!parsed.success) {
            errors.push(`${c.name}: ${rel} is not a valid brief.`);
            continue;
          }
          briefs.push(parsed.data);
        }
        if (errors.length) return finish(false);
        // One character at a time, so each scorer sees only that character's
        // `knows` and observed `after` moves on top of the shared setup.
        const outcomes: SampleOutcome[] = [];
        for (const [i, c] of wave.entries()) {
          const sampled = await sampleBriefs(u, [briefs[i]], {
            scorer,
            sceneSetup: scorerSetupFor(setup, c.knows, afterTexts.get(c.name)),
            story: spec.story,
            floor: spec.floor,
            temperature: spec.temperature,
            beatType: spec.beatType,
            scene: spec.id,
            reroll: spec.reroll,
          });
          if (sampled.errors.length) errors.push(...sampled.errors);
          else outcomes.push(sampled.outcomes[0].outcome);
        }
        if (errors.length) return finish(false);
        outcomes.forEach((outcome, i) => {
          const c = wave[i];
          writeFile(dir, `rolls/${characterSlug(c.name)}.json`, JSON.stringify(outcome.log, null, 2) + '\n', written);
          entries.get(c.name)!.chosenMoveId = outcome.log!.chosenMoveId;
        });
      }
    }

    if (stages.includes('brief')) ran('brief');
    if (stages.includes('moves')) ran('moves');
    if (stages.includes('sample')) ran('sample');
  }

  let handoff: NarratorHandoffBundle | undefined;
  if (stages.includes('compose')) {
    const winningMoves: WinningCharacterMove[] = [];
    for (const c of spec.characters) {
      const rel = `rolls/${characterSlug(c.name)}.json`;
      const log = readJson<SampleRollLog>(path.join(dir, rel));
      if (!log) {
        errors.push(`${c.name}: ${rel} is missing. Run the sample stage first.`);
        continue;
      }
      if (log.scene !== spec.id) {
        errors.push(`${c.name}: ${rel} was not drawn for scene '${spec.id}'. Run the sample stage again.`);
        continue;
      }
      winningMoves.push({
        character: c.name,
        move: log.chosenMove,
        ...(c.presence === 'remote' ? { presence: 'remote' as const } : {}),
      });
    }
    if (errors.length) return finish(false);
    const composed = composeNarrator(u, {
      book: spec.book ?? bookOf(spec, dir),
      chapter: spec.chapter,
      asOf: spec.asOf,
      povCharacter: spec.pov,
      sceneSetup: setup,
      ...(intent.trim() ? { intent } : {}),
      winningMoves,
      writingGuidePath: spec.writingGuide,
      writingGuideMode: spec.writingGuideMode,
    });
    if (!composed.bundle) {
      errors.push(...composed.errors);
      return finish(false);
    }
    warnings.push(...composed.warnings);
    handoff = composed.bundle;
    writeFile(dir, 'handoff.md', renderNarratorBundleMarkdown(handoff), written);
    writeFile(dir, 'handoff.json', JSON.stringify(handoff, null, 2) + '\n', written);
    ran('compose');
  }

  let draft: string | undefined;
  if (stages.includes('draft')) {
    const handoffObj = handoff ?? readJson<NarratorHandoffBundle>(path.join(dir, 'handoff.json'));
    const handoffMdPath = path.join(dir, 'handoff.md');
    if (!handoffObj || !fs.existsSync(handoffMdPath)) {
      errors.push('handoff.json or handoff.md is missing. Run the compose stage first.');
      return finish(false);
    }
    const currentHandoffHash = sha(fs.readFileSync(handoffMdPath, 'utf-8'));
    const draftRel = 'draft.md';
    const draftAbs = path.join(dir, draftRel);

    if (fs.existsSync(draftAbs)) {
      if (manifest.draft?.fromHandoffHash && manifest.draft.fromHandoffHash !== currentHandoffHash) {
        errors.push(
          `${draftRel} was written from an older handoff. Delete it to draft again, or check it against handoff.md and clear draft.fromHandoffHash in manifest.json.`
        );
        return finish(false);
      }
      if (!manifest.draft?.fromHandoffHash) {
        manifest.draft = {
          ...(manifest.draft ?? {}),
          fromHandoffHash: currentHandoffHash,
          source: 'hand',
        };
      }
      draft = fs.readFileSync(draftAbs, 'utf-8');
    } else {
      let client: WriterClient;
      try {
        client = options.drafterClient ?? options.writerClient ?? createWriterClient(drafterSettings.apiKeyEnv);
      } catch (e: any) {
        errors.push(e.message);
        return finish(false);
      }
      const res = await draftSceneProse(client, buildDraftInput(handoffObj), drafterSettings, rules);
      manifest.draft = {
        ...(manifest.draft ?? {}),
        ...(res.model ? { model: res.model } : {}),
        ...(res.usage ? { usage: res.usage } : {}),
      };
      if (!res.ok || !res.draft) {
        errors.push(res.error ?? 'draft: the drafter failed.');
        return finish(false);
      }
      writeFile(dir, draftRel, res.draft, written);
      manifest.draft.fromHandoffHash = currentHandoffHash;
      manifest.draft.source = 'drafter';
      draft = res.draft;
    }
    ran('draft');
  }

  return finish(true, {
    ...(handoff ? { handoff } : {}),
    ...(draft !== undefined ? { draft } : {}),
  });
}

/** The book key the briefs used, read back from a moves file. */
function bookOf(spec: SceneSpec, dir: string): string | undefined {
  const first = readJson<{ book?: string }>(path.join(dir, `moves/${characterSlug(spec.characters[0].name)}.json`));
  return first?.book;
}

/** Runs `fn` over `items` with at most `limit` in flight; results keep input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}
