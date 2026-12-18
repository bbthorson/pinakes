/**
 * The state one `runScene` call shares between its stages, and the helpers
 * every stage uses on it. Stages report trouble by pushing onto `errors` and
 * returning a falsy value; `runScene` then calls `finish(run, false)`, which
 * still writes the manifest, so what did run is recorded.
 */
import fs from 'node:fs';
import path from 'path';
import { openInput as open } from '../../universe.js';
import { collectConstraintRules, renderWriterBriefPrompt } from '../brief.js';
import { stripToObservableSurface } from '../compose.js';
import { resolveWriterSettings } from '../writer.js';
import { prepareDraftInput, resolveDrafterSettings } from '../drafter.js';
import { briefBundles } from '../pipeline.js';
import { SCENE_STAGES, afterBlock, characterSlug, loadSceneSpec, setupFor, sha, } from '../scene-spec.js';
/** Loads the scene file and the previous manifest. A scene file that won't load is a result, not a run. */
export function startRun(options) {
    const warnings = [];
    const written = [];
    const scenePath = path.resolve(options.scenePath);
    const dir = path.dirname(scenePath);
    let loaded;
    try {
        loaded = loadSceneSpec(scenePath);
    }
    catch (e) {
        return { result: { ok: false, errors: [e.message], warnings, written } };
    }
    const { spec, setup, intent, specHash, intentHash } = loaded;
    const u = open(options.universe);
    const now = options.now ?? (() => new Date());
    const previous = readJson(path.join(dir, 'manifest.json'));
    const entries = new Map();
    for (const c of spec.characters) {
        const prior = previous?.characters.find((e) => e.character === c.name);
        entries.set(c.name, { ...(prior ?? {}), character: c.name, presence: c.presence });
    }
    const manifest = {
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
                effort: spec.drafter?.effort,
                priorChapters: spec.drafter?.priorChapters,
            }),
        },
    };
}
export function ran(run, stage) {
    const done = run.manifest.stagesRun;
    if (!done.includes(stage))
        done.push(stage);
    done.sort((a, b) => SCENE_STAGES.indexOf(a) - SCENE_STAGES.indexOf(b));
}
/** Totals the token use, writes `manifest.json` and builds the result. */
export function finish(run, ok, extra = {}) {
    const { manifest } = run;
    manifest.characters = run.spec.characters.map((c) => run.entries.get(c.name));
    const usages = [
        ...manifest.characters.filter((e) => e.usage).map((e) => e.usage),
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
export function readJson(file) {
    if (!fs.existsSync(file))
        return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
}
/** Writes a file under the scene directory and records it in `written`. */
export function writeFile(run, rel, content) {
    const abs = path.join(run.dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf-8');
    run.written.push(rel);
}
/**
 * Builds the observable-only `after` block for a character from already-sampled
 * dependency rolls. Strictly uses `stripToObservableSurface` so interiority,
 * `knows`, and `intent` never cross the firewall. `undefined` means it failed
 * (missing or foreign rolls) and errors say why; `allowMissing` is for
 * estimates, which price a scene before anything has been sampled.
 */
export function resolveAfterText(run, c, allowMissing) {
    if (!c.after?.length)
        return '';
    const { spec, dir, errors } = run;
    const byNorm = new Map(spec.characters.map((m) => [m.name.trim().toLowerCase(), m]));
    const observed = [];
    let failed = false;
    for (const depName of c.after) {
        const depChar = byNorm.get(depName.trim().toLowerCase());
        if (!depChar)
            continue;
        const rel = `rolls/${characterSlug(depChar.name)}.json`;
        const log = readJson(path.join(dir, rel));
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
export function buildBundle(run, c, afterText) {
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
export function writerSettingsFor(run, c) {
    return resolveWriterSettings(run.u.config, run.bundles.get(c.name), {
        model: run.options.model ?? c.writer?.model ?? run.spec.writer?.model,
        effort: (c.writer?.effort ?? run.spec.writer?.effort),
    });
}
/** The prompt the blind writer sees for a character: what `briefs/` holds and `briefHash` covers. */
export function writerPrompt(run, name) {
    return renderWriterBriefPrompt(run.bundles.get(name));
}
/**
 * What the drafter sees for a handoff. Prior chapters come from the scene
 * file's story, not `handoff.book`: a handoff composed without moves on disk
 * carries no book.
 */
export function prepareDraft(run, handoff) {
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
export async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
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
