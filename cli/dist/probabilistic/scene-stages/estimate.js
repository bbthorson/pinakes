import { PRICES_CHECKED, createWriterClient, estimateMoves } from '../writer.js';
import { createDrafterClient, estimateDraft, estimateDraftScript } from '../drafter.js';
import { buildBundle, finish, prepareDraft, readJson, resolveAfterText, writerSettingsFor } from './run.js';
export async function estimateDraftStage(run) {
    const savedHandoff = readJson(run, 'handoff.json');
    if (!savedHandoff) {
        run.errors.push('handoff.json is missing. Run the compose stage first.');
        return finish(run, false);
    }
    // Before the key: a story that can't be found is worth knowing without one.
    const draftInput = prepareDraft(run, savedHandoff);
    if (!draftInput)
        return finish(run, false);
    let client;
    try {
        client = run.options.drafterClient ?? run.options.writerClient ?? createDrafterClient(run.drafterSettings.apiKeyEnv);
    }
    catch (e) {
        run.errors.push(e.message);
        return finish(run, false);
    }
    const draftEstimate = run.draftFormat === 'script'
        ? await estimateDraftScript(client, draftInput, run.drafterSettings, run.speakers ? { speakers: run.speakers } : {})
        : await estimateDraft(client, draftInput, run.drafterSettings);
    run.manifest.draftEstimate = draftEstimate;
    return finish(run, true, { draftEstimate });
}
export async function estimateMovesStage(run) {
    const unlocked = run.spec.characters.filter((c) => !c.lockedMove && run.selected.has(c.name));
    if (unlocked.length === 0) {
        const estimate = {
            lines: [],
            inputTokens: 0,
            outputTokens: 0,
            cost: 0,
            batchCost: 0,
            pricesChecked: PRICES_CHECKED,
        };
        run.manifest.estimate = estimate;
        return finish(run, true, { estimate });
    }
    // Earlier waves aren't sampled yet, so `after` blocks are whatever exists:
    // the estimate prices the briefs as they would be built now.
    for (const c of unlocked)
        buildBundle(run, c, resolveAfterText(run, c, true) ?? '');
    if (run.errors.length)
        return finish(run, false);
    let client;
    try {
        client = run.options.writerClient ?? createWriterClient(run.u.config.probabilistic.writer.apiKeyEnv);
    }
    catch (e) {
        run.errors.push(e.message);
        return finish(run, false);
    }
    const estimate = await estimateMoves(client, unlocked.map((c) => ({ bundle: run.bundles.get(c.name), settings: writerSettingsFor(run, c) })));
    run.manifest.estimate = estimate;
    return finish(run, true, { estimate });
}
