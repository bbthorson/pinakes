/**
 * The `draft` stage: `draft.md` from the handoff, by the blind narrator
 * drafter. A `draft.md` already on disk is kept and adopted, unless the
 * handoff has changed since it was drafted or adopted: that fails, rather than
 * keep a draft of a scene that no longer exists.
 */
import { SceneScriptSchema } from '../schemas.js';
import { createDrafterClient, draftSceneProse, draftSceneScript, renderScriptTranscript, } from '../drafter.js';
import { exists, prepareDraft, ran, readJson, readText, sha, writeFile } from './run.js';
const DRAFT = 'draft.md';
const SCRIPT = 'script.json';
/** The draft output (and script lines when `format === 'script'`), or undefined when the stage failed. */
export async function draftStage(run, composed) {
    const { errors, manifest } = run;
    const handoff = composed ?? readJson(run, 'handoff.json');
    const handoffMd = readText(run, 'handoff.md');
    if (!handoff || handoffMd === undefined) {
        errors.push('handoff.json or handoff.md is missing. Run the compose stage first.');
        return undefined;
    }
    const currentHandoffHash = sha(handoffMd);
    if (run.draftFormat === 'script') {
        if (exists(run, SCRIPT)) {
            if (manifest.draft?.fromHandoffHash && manifest.draft.fromHandoffHash !== currentHandoffHash) {
                errors.push(`${SCRIPT} was written from an older handoff. Delete it to draft again, or check it against handoff.md and clear draft.fromHandoffHash in manifest.json.`);
                return undefined;
            }
            let raw;
            try {
                raw = readJson(run, SCRIPT);
            }
            catch {
                errors.push(`${SCRIPT} is not valid JSON.`);
                return undefined;
            }
            const parsed = SceneScriptSchema.safeParse(raw);
            if (!parsed.success) {
                const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'script'}: ${i.message}`).join('; ');
                errors.push(`${SCRIPT} is not a valid script: ${why}`);
                return undefined;
            }
            if (!manifest.draft?.fromHandoffHash) {
                manifest.draft = {
                    ...(manifest.draft ?? {}),
                    fromHandoffHash: currentHandoffHash,
                    source: 'hand',
                    format: 'script',
                };
            }
            ran(run, 'draft');
            return { draft: renderScriptTranscript(parsed.data.lines, run.speakers), script: parsed.data.lines };
        }
        const draftInput = prepareDraft(run, handoff);
        if (!draftInput)
            return undefined;
        let client;
        try {
            client = run.options.drafterClient ?? run.options.writerClient ?? createDrafterClient(run.drafterSettings.apiKeyEnv);
        }
        catch (e) {
            errors.push(e.message);
            return undefined;
        }
        const res = await draftSceneScript(client, draftInput, run.drafterSettings, run.rules, run.speakers ? { speakers: run.speakers } : {});
        manifest.draft = {
            ...(manifest.draft ?? {}),
            format: 'script',
            ...(res.model ? { model: res.model } : {}),
            ...(res.usage ? { usage: res.usage } : {}),
        };
        if (!res.ok || !res.lines || !res.transcript) {
            errors.push(res.error ?? 'draft: the script drafter failed.');
            return undefined;
        }
        writeFile(run, SCRIPT, JSON.stringify({ ...(res.title ? { title: res.title } : {}), lines: res.lines }, null, 2) + '\n');
        writeFile(run, DRAFT, res.transcript);
        manifest.draft.fromHandoffHash = currentHandoffHash;
        manifest.draft.source = 'drafter';
        ran(run, 'draft');
        return { draft: res.transcript, script: res.lines };
    }
    const existingDraft = readText(run, DRAFT);
    if (existingDraft !== undefined) {
        if (manifest.draft?.fromHandoffHash && manifest.draft.fromHandoffHash !== currentHandoffHash) {
            errors.push(`${DRAFT} was written from an older handoff. Delete it to draft again, or check it against handoff.md and clear draft.fromHandoffHash in manifest.json.`);
            return undefined;
        }
        if (!manifest.draft?.fromHandoffHash) {
            manifest.draft = { ...(manifest.draft ?? {}), fromHandoffHash: currentHandoffHash, source: 'hand' };
        }
        ran(run, 'draft');
        return { draft: existingDraft };
    }
    // Before the key: a story that can't be found is worth knowing without one.
    const draftInput = prepareDraft(run, handoff);
    if (!draftInput)
        return undefined;
    let client;
    try {
        client = run.options.drafterClient ?? run.options.writerClient ?? createDrafterClient(run.drafterSettings.apiKeyEnv);
    }
    catch (e) {
        errors.push(e.message);
        return undefined;
    }
    const res = await draftSceneProse(client, draftInput, run.drafterSettings, run.rules);
    manifest.draft = {
        ...(manifest.draft ?? {}),
        ...(res.model ? { model: res.model } : {}),
        ...(res.usage ? { usage: res.usage } : {}),
    };
    if (!res.ok || !res.draft) {
        errors.push(res.error ?? 'draft: the drafter failed.');
        return undefined;
    }
    writeFile(run, DRAFT, res.draft);
    manifest.draft.fromHandoffHash = currentHandoffHash;
    manifest.draft.source = 'drafter';
    ran(run, 'draft');
    return { draft: res.draft };
}
