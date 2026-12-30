/**
 * Moves from a blind writer Pinakes can't call itself: a subagent, or a model
 * on a machine that holds the key.
 *
 * What makes the built-in writer blind is that its request carries one brief
 * and nothing else. The same has to be arranged here, so each character is
 * exported to a folder holding only their brief, and what comes back is held
 * to the same checks as the built-in writer's reply. Pinakes can't see what
 * else the outside writer read; `movesSource: subagent` records that the
 * claim is the author's.
 */
import path from 'path';
import { writableNodeFS } from '../../fs.js';
import { briefFromMoves } from '../writer.js';
import { characterSlug, sha } from '../scene-spec.js';
import { buildBundle, exists, finish, ran, resolveAfterText, saveMoves, startRun, writeFile, writerPrompt, } from './run.js';
const BRIEF_FILE = 'brief.md';
const MOVES_FILE = 'moves.json';
function join(run, ...parts) {
    return run.fs === writableNodeFS ? path.join(...parts) : path.posix.join(...parts.map((p) => p.replace(/\\/g, '/')));
}
const movesOnDisk = (run, c) => exists(run, `moves/${characterSlug(c.name)}.json`);
/**
 * Writes `<outDir>/<character>/brief.md` for every character who needs moves:
 * no moves on disk, or named in `rewrite`. A character whose `after` waits on
 * a draw that hasn't been made is left for a later export, with a warning.
 */
export function exportSceneBriefs(options, outDir) {
    const started = startRun(options);
    if ('result' in started)
        return started.result;
    const { run } = started;
    const { errors, warnings } = run;
    const ready = [];
    let waiting = 0;
    for (const c of run.spec.characters) {
        if (c.lockedMove || !run.selected.has(c.name))
            continue;
        if (movesOnDisk(run, c) && !run.rewriting.has(c.name))
            continue;
        const before = errors.length;
        const afterText = resolveAfterText(run, c, false);
        if (afterText === undefined) {
            warnings.push(`Not exported yet. ${errors.splice(before).join(' ')}`);
            waiting++;
            continue;
        }
        if (!buildBundle(run, c, afterText))
            continue;
        const folder = join(run, outDir, characterSlug(c.name));
        // Moves already in the folder answer whatever brief was there before.
        if (run.fs.exists(join(run, folder, MOVES_FILE))) {
            errors.push(`${c.name}: ${join(run, folder, MOVES_FILE)} already exists. Import it, or export to a new folder.`);
            continue;
        }
        ready.push({ c, prompt: writerPrompt(run, c.name), folder });
    }
    if (!errors.length && !ready.length) {
        errors.push(waiting
            ? 'Nothing to export: every character left is waiting on an earlier draw.'
            : 'Nothing to export: everyone has moves already. Name characters with --rewrite to write theirs again.');
    }
    if (errors.length)
        return finish(run, false);
    for (const { c, prompt, folder } of ready) {
        writeFile(run, `briefs/${characterSlug(c.name)}.md`, prompt);
        run.entries.get(c.name).briefHash = sha(prompt);
        const file = join(run, folder, BRIEF_FILE);
        run.fs.writeFile(file, prompt);
        run.written.push(file);
    }
    return finish(run, true);
}
/**
 * Reads `<fromDir>/<character>/moves.json` back into the scene. All or
 * nothing: one bad file and none are taken, so a scene is never left with
 * half its moves from one writing and half from another. Refuses moves whose
 * `brief.md` isn't the brief the scene file gives now, and moves for a
 * character who has some already unless `rewrite` names them.
 */
export function importSceneMoves(options, fromDir) {
    const started = startRun(options);
    if ('result' in started)
        return started.result;
    const { run } = started;
    const { errors } = run;
    const taken = [];
    let folders = 0;
    for (const c of run.spec.characters) {
        if (!run.selected.has(c.name))
            continue;
        const folder = join(run, fromDir, characterSlug(c.name));
        if (!run.fs.isDirectory(folder))
            continue;
        folders++;
        const briefFile = join(run, folder, BRIEF_FILE);
        const movesFile = join(run, folder, MOVES_FILE);
        if (c.lockedMove) {
            errors.push(`${c.name} has a lockedMove, so ${movesFile} would never be used.`);
            continue;
        }
        if (movesOnDisk(run, c) && !run.rewriting.has(c.name)) {
            errors.push(`${c.name}: moves/${characterSlug(c.name)}.json already exists. Name them with --rewrite to replace it.`);
            continue;
        }
        if (!run.fs.exists(movesFile)) {
            errors.push(`${c.name}: ${movesFile} is missing. The writer hasn't finished, or wrote it somewhere else.`);
            continue;
        }
        const afterText = resolveAfterText(run, c, false);
        if (afterText === undefined || !buildBundle(run, c, afterText))
            continue;
        const briefHash = sha(writerPrompt(run, c.name));
        if (!run.fs.exists(briefFile) || sha(run.fs.readFile(briefFile)) !== briefHash) {
            errors.push(`${c.name}: ${briefFile} isn't this scene's current brief, so the moves answer a different one. Export and write them again.`);
            continue;
        }
        let parsed;
        try {
            parsed = JSON.parse(run.fs.readFile(movesFile));
        }
        catch {
            errors.push(`${c.name}: ${movesFile} is not JSON.`);
            continue;
        }
        const { brief, mask, error } = briefFromMoves(run.bundles.get(c.name), parsed?.moves, run.rules, {
            model: options.model,
        });
        if (error || !brief) {
            errors.push(error ?? `${c.name}: ${movesFile} could not be read.`);
            continue;
        }
        const masked = ['A', 'B', 'C'].filter((id) => mask?.[id].masked);
        if (masked.length) {
            run.warnings.push(`${c.name}: move${masked.length > 1 ? 's' : ''} ${masked.join(', ')} masked by held-secret rules.`);
        }
        taken.push({ c, brief, briefHash });
    }
    // A name that was asked for and isn't there is a mistake; so is an empty folder.
    if (options.only?.length || options.rewrite?.length) {
        for (const name of run.selected) {
            if (!run.fs.isDirectory(join(run, fromDir, characterSlug(name))))
                errors.push(`${name}: no folder for them in ${fromDir}.`);
        }
    }
    else if (!folders) {
        errors.push(`${fromDir} has no folder for anyone in this scene.`);
    }
    if (errors.length)
        return finish(run, false);
    for (const { c, brief, briefHash } of taken) {
        saveMoves(run, c, brief, { briefHash, source: 'subagent', ...(options.model ? { model: options.model } : {}) });
    }
    if (run.spec.characters.every((c) => c.lockedMove || movesOnDisk(run, c)))
        ran(run, 'moves');
    return finish(run, true);
}
