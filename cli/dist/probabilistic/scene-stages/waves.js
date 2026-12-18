/**
 * The `brief`, `moves` and `sample` stages. They run together, wave by wave,
 * so a reactive character (`after:`) is briefed only once the characters it
 * reacts to have been sampled, and sees their winning observable moves.
 */
import fs from 'node:fs';
import path from 'path';
import { CharacterBriefSchema } from '../schemas.js';
import { createDecisionScorer } from '../scorer.js';
import { createWriterClient, writeCharacterMoves } from '../writer.js';
import { sampleBriefs } from '../pipeline.js';
import { characterSlug, computeWaves, scorerSetupFor } from '../scene-spec.js';
import { buildBundle, mapLimit, ran, readJson, resolveAfterText, sha, writeFile, writerPrompt, writerSettingsFor, } from './run.js';
/** Runs whichever of brief, moves and sample were asked for. False when one failed. */
export async function runWaves(run) {
    const { stages, spec, u, options, errors } = run;
    const scorer = stages.includes('sample')
        ? (options.scorer ?? (spec.scorer ? createDecisionScorer(u.config, { provider: spec.scorer }) : undefined))
        : undefined;
    let writerClient;
    const getWriterClient = () => {
        if (writerClient)
            return writerClient;
        try {
            writerClient = options.writerClient ?? createWriterClient(u.config.probabilistic.writer.apiKeyEnv);
            return writerClient;
        }
        catch (e) {
            errors.push(e.message);
            return undefined;
        }
    };
    for (const wave of computeWaves(spec.characters)) {
        for (const c of wave) {
            const afterText = resolveAfterText(run, c, false);
            if (afterText !== undefined)
                run.afterTexts.set(c.name, afterText);
        }
        if (errors.length)
            return false;
        // Bundles feed both the brief files and the writer; sampling alone reads moves from disk.
        if (stages.includes('brief') || stages.includes('moves')) {
            for (const c of wave)
                buildBundle(run, c, run.afterTexts.get(c.name));
            if (errors.length)
                return false;
        }
        if (stages.includes('brief'))
            briefWave(run, wave);
        if (stages.includes('moves') && !(await movesWave(run, wave, getWriterClient)))
            return false;
        if (stages.includes('sample') && !(await sampleWave(run, wave, scorer)))
            return false;
    }
    if (stages.includes('brief'))
        ran(run, 'brief');
    if (stages.includes('moves'))
        ran(run, 'moves');
    if (stages.includes('sample'))
        ran(run, 'sample');
    return true;
}
function briefWave(run, wave) {
    for (const c of wave) {
        const prompt = writerPrompt(run, c.name);
        writeFile(run, `briefs/${characterSlug(c.name)}.md`, prompt);
        run.entries.get(c.name).briefHash = sha(prompt);
    }
}
/**
 * Writes each character's moves with the blind writer. A moves file already on
 * disk is kept (hand-written or edited moves are the author's call), unless
 * its brief has changed since it was written or adopted: that fails.
 */
async function movesWave(run, wave, getWriterClient) {
    const { dir, entries, errors } = run;
    // Decide, in cast order, who needs writing.
    const toWrite = [];
    for (const c of wave) {
        const entry = entries.get(c.name);
        const rel = `moves/${characterSlug(c.name)}.json`;
        const current = sha(writerPrompt(run, c.name));
        entry.briefHash = current;
        if (fs.existsSync(path.join(dir, rel))) {
            if (entry.movesFromBriefHash && entry.movesFromBriefHash !== current) {
                errors.push(`${c.name}: ${rel} was written from an older brief. Delete it to write the moves again, or check it against briefs/${characterSlug(c.name)}.md and delete its movesFromBriefHash in manifest.json.`);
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
        if (!client)
            return false;
        // One request per character, each carrying only that character's brief,
        // run side by side. Results are applied in cast order, so the files and
        // messages don't depend on which request finished first.
        const results = await mapLimit(toWrite, run.u.config.probabilistic.writer.concurrency, ({ c }) => writeCharacterMoves(client, run.bundles.get(c.name), writerSettingsFor(run, c), run.rules));
        toWrite.forEach(({ c, rel, current }, i) => {
            const res = results[i];
            const entry = entries.get(c.name);
            if (res.usage)
                entry.usage = res.usage;
            if (res.model)
                entry.model = res.model;
            if (!res.ok || !res.brief) {
                errors.push(res.error ?? `${c.name}: the writer failed.`);
                return;
            }
            const masked = ['A', 'B', 'C'].filter((id) => res.mask?.[id].masked);
            if (masked.length)
                run.warnings.push(`${c.name}: move${masked.length > 1 ? 's' : ''} ${masked.join(', ')} masked by held-secret rules.`);
            writeFile(run, rel, JSON.stringify(res.brief, null, 2) + '\n');
            entry.movesFromBriefHash = current;
            entry.movesSource = 'writer';
        });
    }
    return errors.length === 0;
}
/** Draws each character's move, seeded with the scene id, into `rolls/`. */
async function sampleWave(run, wave, scorer) {
    const { dir, spec, errors } = run;
    const briefs = [];
    for (const c of wave) {
        const rel = `moves/${characterSlug(c.name)}.json`;
        const raw = readJson(path.join(dir, rel));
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
    if (errors.length)
        return false;
    // One character at a time, so each scorer sees only that character's
    // `knows` and observed `after` moves on top of the shared setup.
    const outcomes = [];
    for (const [i, c] of wave.entries()) {
        const sampled = await sampleBriefs(run.u, [briefs[i]], {
            scorer,
            sceneSetup: scorerSetupFor(run.setup, c.knows, run.afterTexts.get(c.name)),
            story: spec.story,
            floor: spec.floor,
            temperature: spec.temperature,
            beatType: spec.beatType,
            scene: spec.id,
            reroll: spec.reroll,
        });
        if (sampled.errors.length)
            errors.push(...sampled.errors);
        else
            outcomes.push(sampled.outcomes[0].outcome);
    }
    if (errors.length)
        return false;
    outcomes.forEach((outcome, i) => {
        const c = wave[i];
        writeFile(run, `rolls/${characterSlug(c.name)}.json`, JSON.stringify(outcome.log, null, 2) + '\n');
        run.entries.get(c.name).chosenMoveId = outcome.log.chosenMoveId;
    });
    return true;
}
