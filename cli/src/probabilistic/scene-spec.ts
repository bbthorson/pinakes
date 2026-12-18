/**
 * Scene files: the schema, what running one records (the manifest), and the
 * text each character's brief and scorer get. No I/O beyond reading the scene
 * file itself; the stages that write live in scene-stages/.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'path';
import YAML from 'yaml';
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

export const sha = (text: string) => crypto.createHash('sha256').update(text, 'utf-8').digest('hex');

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

export function knowsBlock(knows: string | undefined): string {
  return knows?.trim() ? `${KNOWS_HEADING}\n${knows.trim()}` : '';
}

export function afterBlock(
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
export function computeWaves(characters: SceneSpec['characters']): SceneSpec['characters'][] {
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
export function setupFor(setup: string, presence: Presence, knows?: string, afterText?: string): string {
  const own = [presence === 'remote' ? REMOTE_SETUP_NOTE : '', afterText ?? '', knowsBlock(knows)].filter(Boolean);
  return own.length ? `${setup.trim()}\n\n${own.join('\n\n')}\n` : setup;
}

/**
 * The setup one character's scorer gets. Unchanged without `knows` or `after`,
 * so draws for scenes without them reproduce; with them, the scorer sees what
 * the character knows and has observed so far.
 */
export function scorerSetupFor(setup: string, knows?: string, afterText?: string): string {
  const own = [afterText ?? '', knowsBlock(knows)].filter(Boolean);
  return own.length ? `${setup.trim()}\n\n${own.join('\n\n')}\n` : setup;
}
