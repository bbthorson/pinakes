/**
 * The state one `runScene` call shares between its stages, and the helpers
 * every stage uses on it. Stages report trouble by pushing onto `errors` and
 * returning a falsy value; `runScene` then calls `finish(run, false)`, which
 * still writes the manifest, so what did run is recorded.
 */
import path from 'path';
import { MemoryFS, writableNodeFS, type WritableUniverseFS } from '../../fs.js';
import { getBookKeyFromDir, resolveStory } from '../../stories.js';
import { openInput as open, type Universe } from '../../universe.js';
import type { NarratorHandoffBundle, SampleRollLog, SecretConstraintRule } from '../schemas.js';
import { collectConstraintRules, renderWriterBriefPrompt, type CharacterBriefPromptBundle } from '../brief.js';
import { stripToObservableSurface } from '../compose.js';
import { resolveWriterSettings, type WriterEffort, type WriterUsage } from '../writer.js';
import {
  prepareDraftInput,
  resolveDrafterSettings,
  type DraftFormat,
  type DrafterSettings,
  type DraftInput,
  type ScriptSpeaker,
} from '../drafter.js';
import { briefBundles } from '../pipeline.js';
import {
  SCENE_STAGES,
  afterBlock,
  characterSlug,
  loadSceneSpec,
  parseSceneSpec,
  setupFor,
  sha,
  type RunSceneOptions,
  type RunSceneResult,
  type SceneManifest,
  type SceneManifestEntry,
  type SceneSpec,
  type SceneStage,
} from '../scene-spec.js';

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
  /** Brief bundles built this run, by character name. */
  bundles: Map<string, CharacterBriefPromptBundle>;
  /** Each character's observed `after` block, once their dependencies are sampled. */
  afterTexts: Map<string, string>;
  drafterSettings: DrafterSettings;
  draftFormat: DraftFormat;
  speakers?: ScriptSpeaker[];
}

/** Joins a scene directory and relative artifact path using the right separator for `run.fs`. */
export function sceneJoin(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): string {
  return run.fs === writableNodeFS ? path.join(run.dir, rel) : path.posix.join(run.dir, rel.replace(/\\/g, '/'));
}

/** Loads the scene file (or inline spec) and the previous manifest. A bad spec is a result, not a run. */
export function startRun(options: RunSceneOptions): { run: SceneRun } | { result: RunSceneResult } {
  const warnings: string[] = [];
  const written: string[] = [];

  const hasPath = options.scenePath !== undefined;
  const hasInline = options.scene !== undefined;
  if (hasPath && hasInline) {
    return { result: { ok: false, errors: ['Provide either `scenePath` or `scene`, not both.'], warnings, written } };
  }
  if (!hasPath && !hasInline) {
    return { result: { ok: false, errors: ['Provide either `scenePath` or `scene`.'], warnings, written } };
  }

  let sceneFs: WritableUniverseFS;
  let dir: string;
  let loaded: ReturnType<typeof parseSceneSpec>;
  try {
    if (hasPath) {
      sceneFs = options.sceneFs ?? writableNodeFS;
      const isNode = sceneFs === writableNodeFS;
      const scenePath = isNode ? path.resolve(options.scenePath!) : options.scenePath!.replace(/\\/g, '/');
      dir = isNode ? path.dirname(scenePath) : path.posix.dirname(scenePath);
      loaded = loadSceneSpec(scenePath, sceneFs);
    } else {
      sceneFs = options.sceneFs ?? new MemoryFS({}, '/scene');
      dir = sceneFs instanceof MemoryFS ? sceneFs.root : '/scene';
      loaded = parseSceneSpec(options.scene);
    }
  } catch (e: any) {
    return { result: { ok: false, errors: [e.message], warnings, written } };
  }
  const { spec, setup, intent, specHash, intentHash } = loaded;
  const u = open(options.universe);
  const now = options.now ?? (() => new Date());

  const prevPath = sceneFs === writableNodeFS ? path.join(dir, 'manifest.json') : path.posix.join(dir, 'manifest.json');
  const previous = sceneFs.exists(prevPath) ? (JSON.parse(sceneFs.readFile(prevPath)) as SceneManifest) : undefined;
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

  return {
    run: {
      u,
      options,
      fs: sceneFs,
      dir,
      spec,
      setup,
      intent,
      stages: options.stages ?? [...SCENE_STAGES],
      rules: collectConstraintRules(u.config),
      manifest,
      entries,
      errors: [],
      warnings,
      written,
      bundles: new Map(),
      afterTexts: new Map(),
      drafterSettings: resolveDrafterSettings(u.config, {
        model: options.model ?? spec.drafter?.model,
        effort: spec.drafter?.effort as WriterEffort | undefined,
        priorChapters: spec.drafter?.priorChapters,
      }),
      draftFormat: options.format ?? spec.drafter?.format ?? 'prose',
      ...(options.speakers ?? spec.drafter?.speakers ? { speakers: options.speakers ?? spec.drafter?.speakers } : {}),
    },
  };
}

export function ran(run: SceneRun, stage: SceneStage): void {
  const done = run.manifest.stagesRun;
  if (!done.includes(stage)) done.push(stage);
  done.sort((a, b) => SCENE_STAGES.indexOf(a) - SCENE_STAGES.indexOf(b));
}

/** Totals the token use, writes `manifest.json` and builds the result. */
export function finish(run: SceneRun, ok: boolean, extra: Partial<RunSceneResult> = {}): RunSceneResult {
  const { manifest } = run;
  manifest.characters = run.spec.characters.map((c) => run.entries.get(c.name)!);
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
  writeFile(run, 'manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  return { ok, errors: run.errors, warnings: run.warnings, written: run.written, manifest, ...extra };
}

export function exists(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): boolean {
  return run.fs.exists(sceneJoin(run, rel));
}

export function readText(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): string | undefined {
  const file = sceneJoin(run, rel);
  if (!run.fs.exists(file)) return undefined;
  return run.fs.readFile(file);
}

export function readJson<T>(run: Pick<SceneRun, 'fs' | 'dir'>, rel: string): T | undefined {
  const raw = readText(run, rel);
  if (raw === undefined) return undefined;
  return JSON.parse(raw) as T;
}

/** Writes a file under the scene directory and records it in `written`. */
export function writeFile(run: SceneRun, rel: string, content: string): void {
  run.fs.writeFile(sceneJoin(run, rel), content);
  run.written.push(rel);
}

/** Resolves the book key from the scene spec, any saved moves file, or the story directory. */
export function resolveBookKey(run: SceneRun): string | undefined {
  if (run.spec.book) return run.spec.book;
  for (const c of run.spec.characters) {
    const saved = readJson<{ book?: string }>(run, `moves/${characterSlug(c.name)}.json`);
    if (saved?.book) return saved.book;
  }
  const found = resolveStory(run.u.engine, run.spec.story);
  return 'error' in found ? undefined : getBookKeyFromDir(found.dir);
}

/**
 * Builds the observable-only `after` block for a character from already-sampled
 * dependency rolls. Strictly uses `stripToObservableSurface` so interiority,
 * `knows`, and `intent` never cross the firewall. `undefined` means it failed
 * (missing or foreign rolls) and errors say why; `allowMissing` is for
 * estimates, which price a scene before anything has been sampled.
 */
export function resolveAfterText(run: SceneRun, c: CastMember, allowMissing: boolean): string | undefined {
  if (!c.after?.length) return '';
  const { spec, errors } = run;
  const byNorm = new Map(spec.characters.map((m) => [m.name.trim().toLowerCase(), m]));
  const observed: ReturnType<typeof stripToObservableSurface>[] = [];
  let failed = false;
  for (const depName of c.after) {
    const depChar = byNorm.get(depName.trim().toLowerCase());
    if (!depChar) continue;
    const rel = `rolls/${characterSlug(depChar.name)}.json`;
    const log = readJson<SampleRollLog>(run, rel);
    if (!log) {
      if (!allowMissing) {
        errors.push(`${c.name}: depends on '${depChar.name}' via \`after\`, but ${rel} is missing. Run earlier waves through sample first.`);
        failed = true;
      }
      continue;
    }
    if (log.scene !== spec.id) {
      if (!allowMissing) {
        errors.push(`${c.name}: ${rel} was not drawn for scene '${spec.id}'. Run the sample stage again.`);
        failed = true;
      }
      continue;
    }
    observed.push(stripToObservableSurface({ character: depChar.name, move: log.chosenMove, presence: depChar.presence }));
  }
  return failed ? undefined : afterBlock(observed);
}

/** Builds one character's brief bundle into `run.bundles`. False, with an error, if it can't. */
export function buildBundle(run: SceneRun, c: CastMember, afterText: string | undefined): boolean {
  const { spec } = run;
  const res = briefBundles(run.u, {
    story: spec.story,
    ...(spec.book ? { book: spec.book } : {}),
    chapter: spec.chapter,
    asOf: spec.asOf,
    characters: [c.name],
    sceneSetup: setupFor(run.setup, c.presence, c.knows, afterText),
    ...(spec.beatType ? { beatType: spec.beatType } : {}),
  });
  if (res.errors.length || res.bundles.length !== 1) {
    run.errors.push(...(res.errors.length ? res.errors : [`${c.name}: no brief bundle was built.`]));
    return false;
  }
  run.bundles.set(c.name, res.bundles[0]);
  return true;
}

export function writerSettingsFor(run: SceneRun, c: CastMember) {
  return resolveWriterSettings(run.u.config, run.bundles.get(c.name)!, {
    model: run.options.model ?? c.writer?.model ?? run.spec.writer?.model,
    effort: (c.writer?.effort ?? run.spec.writer?.effort) as WriterEffort | undefined,
  });
}

/** The prompt the blind writer sees for a character: what `briefs/` holds and `briefHash` covers. */
export function writerPrompt(run: SceneRun, name: string): string {
  return renderWriterBriefPrompt(run.bundles.get(name)!);
}

/**
 * What the drafter sees for a handoff. Prior chapters come from the scene
 * file's story, not `handoff.book`: a handoff composed without moves on disk
 * carries no book.
 */
export function prepareDraft(run: SceneRun, handoff: NarratorHandoffBundle): DraftInput | undefined {
  const prepared = prepareDraftInput(run.u, handoff, {
    story: run.spec.story,
    chapter: run.spec.chapter,
    priorChapters: run.drafterSettings.priorChapters,
  });
  run.warnings.push(...prepared.warnings);
  run.errors.push(...prepared.errors);
  return prepared.input;
}

export { sha };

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
