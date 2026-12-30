#!/usr/bin/env node
import { createRequire } from 'module';
import readline from 'readline';
import { Command } from 'commander';
import path from 'path';
import fs from 'fs';
import { init, openUniverse, lint, compile, context, proseCheck, renderContextMarkdown, briefBundles, renderCharacterBriefPrompt, sampleBrief, sampleBriefs, sceneRun, runScene, exportSceneBriefs, importSceneMoves, mapLimit, SCENE_STAGES, createWriterClient, resolveDrafterSettings, createDrafterClient, estimateMoves, renderEstimateMarkdown, renderDraftEstimateMarkdown, resolveWriterSettings, writeCharacterMoves, collectConstraintRules, renumber, composeNarrator, renderNarratorBundleMarkdown, reviewSlices, renderReviewSliceMarkdown, reviewPrepass, renderMergedFindingsMarkdown, createDecisionScorer, replyAsCharacter, loadCalibrationJsonl, runCalibration, renderCalibrationMarkdown, PinakesMcpServer, TEMPORAL_LENSES, } from './index.js';
// Exit cleanly when downstream pipes close early (e.g. `pinakes review --json | head`).
process.stdout.on('error', (err) => {
    if (err.code === 'EPIPE')
        process.exit(0);
    throw err;
});
/**
 * The version comes from package.json rather than a literal here. A
 * hand-maintained copy drifts: `--version` reported 0.2.0 against a 0.2.1
 * package because a release bumped one and not the other. `../package.json`
 * resolves to cli/package.json from both `dist/cli.js` and `src/cli.ts`.
 */
const { version } = createRequire(import.meta.url)('../package.json');
const program = new Command();
program
    .name('pinakes')
    .description('Fictional continuity linter and AT Protocol record compiler')
    .version(version);
program
    .command('lint')
    .description('Verify story continuity and entity resolution')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action((options) => {
    const root = path.resolve(options.root);
    try {
        const { diagnostics, ok } = lint(root);
        reportDiagnostics(diagnostics);
        if (!ok) {
            console.log(`\nFAIL — pinakes found errors.`);
            process.exit(1);
        }
        else {
            console.log(`\nOK — all checks passed cleanly.`);
            process.exit(0);
        }
    }
    catch (e) {
        console.error(`Error executing lint: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('compile')
    .description('Compile creative layers into AT Protocol-compliant JSON records')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action((options) => {
    const root = path.resolve(options.root);
    try {
        const universe = openUniverse(root);
        const { config } = universe;
        const { results, lexiconFiles, diagnostics, removed } = compile(universe, { write: true });
        console.log('='.repeat(68));
        console.log('PINAKES COMPILATION — repo -> records');
        console.log('='.repeat(68));
        for (const res of results) {
            console.log(`  ${res.count.toString().padStart(4)} records -> ${res.file}`);
        }
        for (const file of lexiconFiles) {
            console.log(`       lexicon -> ${file}`);
        }
        for (const file of removed ?? []) {
            console.log(`   removed stale -> ${file}`);
        }
        if (removed === null) {
            console.log(`\nNote: paths.output (${config.paths.output}) is the project root or contains it, so stale record ` +
                'files were not removed. Point it at a directory of its own, such as `records`.');
        }
        if (diagnostics.length > 0) {
            console.log('');
            reportDiagnostics(diagnostics);
            console.log(`\nFAIL — ${diagnostics.length} problem(s) in the compiled records.`);
            process.exit(1);
        }
        console.log('\nOK — compilation complete, all records match their Lexicons.');
        process.exit(0);
    }
    catch (e) {
        console.error(`Error executing compile: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('prose-check')
    .description('Mechanical prose triage — counts and closers for the AI-tells judgment pass')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .option('-s, --story <name>', 'Limit to one story directory (substring match)')
    .option('--report <name>', 'tells | closers | all', 'all')
    .option('-o, --out <dir>', 'Write markdown files into this directory instead of stdout')
    .action((options) => {
    const root = path.resolve(options.root);
    try {
        const produced = proseCheck(root, { story: options.story, report: options.report });
        if (options.out) {
            const outDir = path.resolve(options.out);
            fs.mkdirSync(outDir, { recursive: true });
            for (const [name, body] of Object.entries(produced)) {
                const file = path.join(outDir, `${name}.md`);
                fs.writeFileSync(file, body + '\n', 'utf-8');
                console.log(`wrote ${file}`);
            }
        }
        else {
            console.log(Object.values(produced).join('\n\n'));
        }
        // Deliberately no findings-based exit code. These reports are judgment
        // inputs, not pass/fail; `ai_tells.md` is explicit that counts are inputs,
        // not verdicts, and an AI tell is never a blocking finding. Gating CI on
        // this output would contradict the taxonomy that defines it.
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('context')
    .description("Assemble what a character can see as of a story date: long, mid, and short tiers, looking backward only")
    .argument('<character>', 'Character, by registry name or id')
    .requiredOption('--as-of <date>', 'Story date to assemble from, YYYY-MM-DD')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .option('-s, --story <name>', 'Story directory or book key (for book-scoped guest character stubs)')
    .option('-c, --chapter <n>', 'Chapter being drafted (needs --story): leave out that chapter and later ones, even on the same date')
    .option('--json', 'Emit the bundle as JSON instead of Markdown')
    .option('--full-state', 'Include state-event annotations (authored omnisciently; may exceed what the character knows)')
    .option('-o, --out <file>', 'Write to this file instead of stdout')
    .action((character, options) => {
    const root = path.resolve(options.root);
    try {
        const { bundle, errors } = context(root, character, options.asOf, {
            fullState: Boolean(options.fullState),
            story: options.story,
            chapter: options.chapter,
        });
        if (!bundle) {
            for (const e of errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        const output = options.json ? JSON.stringify(bundle, null, 2) + '\n' : renderContextMarkdown(bundle);
        if (options.out) {
            fs.writeFileSync(path.resolve(options.out), output, 'utf-8');
            console.error(`Wrote ${options.out}`);
        }
        else {
            process.stdout.write(output);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
const briefCommand = program
    .command('brief')
    .description('Assemble Scene-Mode 3-Move Character Brief prompt bundles (information firewall enforced)');
addBriefOptions(briefCommand)
    .option('--json', 'Emit bundles as JSON instead of Markdown')
    .option('-o, --out <dir>', 'Write one file per character into this directory')
    .action((options) => {
    const root = path.resolve(options.root);
    try {
        const { bundles, errors } = briefBundles(root, briefRequestFrom(options));
        if (errors.length > 0) {
            for (const e of errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        if (options.out) {
            const outDir = path.resolve(options.out);
            fs.mkdirSync(outDir, { recursive: true });
            for (const b of bundles) {
                const slug = b.character.id.split('.', 2)[1] ?? b.character.id;
                const ext = options.json ? 'json' : 'md';
                const content = options.json ? JSON.stringify(b, null, 2) + '\n' : renderCharacterBriefPrompt(b);
                const file = path.join(outDir, `${slug}.${ext}`);
                fs.writeFileSync(file, content, 'utf-8');
                console.error(`Wrote ${file}`);
            }
        }
        else if (options.json) {
            process.stdout.write(JSON.stringify(bundles, null, 2) + '\n');
        }
        else {
            process.stdout.write(bundles.map(renderCharacterBriefPrompt).join('\n---\n\n'));
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
const sampleCommand = program
    .command('sample')
    .description('Score and deterministically sample winning move(s) from a 3-Move Character Brief JSON, array, or directory')
    .requiredOption('-b, --brief <path>', 'Path to a brief JSON file, multi-character JSON array, or directory of brief JSONs')
    .option('--setup <file>', 'Optional scene setup file (passed to scorer)');
addSamplingOptions(sampleCommand)
    .option('--log <path>', 'Write SampleRollLog JSON to this file (single brief) or directory (one roll log per character)')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (options) => {
    const root = path.resolve(options.root);
    try {
        const { briefs, multi } = loadBriefInputs(path.resolve(options.brief));
        const universe = openUniverse(root);
        const rawProbs = parseProbsOption(options.probs);
        const scorer = options.scorer
            ? createDecisionScorer(universe.config, { provider: options.scorer })
            : undefined;
        const sceneSetup = options.setup ? fs.readFileSync(path.resolve(options.setup), 'utf-8') : '';
        const sampleOpts = { rawProbs, scorer, sceneSetup, ...samplingFrom(options) };
        if (!multi) {
            const outcome = await sampleBrief(universe, briefs[0], sampleOpts);
            if (!outcome.ok || !outcome.log) {
                console.error(`Error: ${outcome.error ?? 'Sampling failed.'}`);
                process.exit(1);
            }
            const json = JSON.stringify(outcome.log, null, 2) + '\n';
            if (options.log) {
                const logTarget = path.resolve(options.log);
                if (fs.existsSync(logTarget) && fs.statSync(logTarget).isDirectory()) {
                    writePerCharacterRollLogs(logTarget, [{ character: briefs[0].character, log: outcome.log }]);
                }
                else {
                    fs.mkdirSync(path.dirname(logTarget), { recursive: true });
                    fs.writeFileSync(logTarget, json, 'utf-8');
                    console.error(`Wrote roll log to ${options.log}`);
                }
            }
            process.stdout.write(json);
            return;
        }
        const batch = await sampleBriefs(universe, briefs, sampleOpts);
        if (batch.errors.length > 0) {
            for (const e of batch.errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        if (options.log) {
            const logTarget = path.resolve(options.log);
            const treatAsFile = logTarget.toLowerCase().endsWith('.json') && !(fs.existsSync(logTarget) && fs.statSync(logTarget).isDirectory());
            if (treatAsFile) {
                fs.mkdirSync(path.dirname(logTarget), { recursive: true });
                fs.writeFileSync(logTarget, JSON.stringify(batch.logs, null, 2) + '\n', 'utf-8');
                console.error(`Wrote ${batch.logs.length} roll logs to ${options.log}`);
            }
            else {
                writePerCharacterRollLogs(logTarget, batch.outcomes.map((o) => ({ character: o.brief.character, log: o.outcome.log })));
            }
        }
        process.stdout.write(JSON.stringify(batch.logs, null, 2) + '\n');
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
const sceneRunCommand = program
    .command('scene-run')
    .description('Chain sample -> compose in one invocation from a brief JSON, multi-character array, or directory')
    .requiredOption('-b, --brief <path>', 'Path to a brief JSON file, multi-character JSON array, or directory of brief JSONs')
    .requiredOption('--pov <character>', 'POV character (receives full interiority; all others stripped to observable surface)')
    .option('--setup <file>', 'Scene setup file')
    .option('--setup-text <text>', 'Inline scene setup text')
    .option('--writing-guide <file>', 'Path to writing guide (overrides pinakes.yaml)')
    .option('--remote <list>', 'Comma-separated characters not in the POV character\'s room (no physical tell)')
    .option('--intent <file>', 'Narrator-only direction for the scene (never sent to a character or the scorer)')
    .option('--intent-text <text>', 'Inline narrator-only direction');
addSamplingOptions(sceneRunCommand)
    .option('--log-dir <dir>', 'Optional directory to write one SampleRollLog JSON per character')
    .option('--book <key>', 'Book key metadata override')
    .option('--chapter <num>', 'Chapter number metadata override')
    .option('--as-of <date>', 'Story date metadata override')
    .option('--json', 'Emit narrator handoff bundle as JSON instead of Markdown')
    .option('-o, --out <file>', 'Write narrator handoff bundle to this file instead of stdout')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (options) => {
    const root = path.resolve(options.root);
    try {
        const { briefs } = loadBriefInputs(path.resolve(options.brief));
        const universe = openUniverse(root);
        const rawProbs = parseProbsOption(options.probs);
        const scorer = options.scorer
            ? createDecisionScorer(universe.config, { provider: options.scorer })
            : undefined;
        const sceneSetup = options.setup
            ? fs.readFileSync(path.resolve(options.setup), 'utf-8')
            : (options.setupText ?? '');
        const res = await sceneRun(universe, briefs, {
            povCharacter: options.pov,
            rawProbs,
            scorer,
            sceneSetup,
            ...samplingFrom(options),
            intent: readIntent(options),
            presence: Object.fromEntries(splitList(options.remote).map((n) => [n, 'remote'])),
            book: options.book,
            chapter: options.chapter,
            asOf: options.asOf,
            writingGuidePath: options.writingGuide,
        });
        if (!res.bundle || res.errors.length > 0) {
            for (const e of res.errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        if (options.logDir) {
            writePerCharacterRollLogs(path.resolve(options.logDir), briefs.map((b, i) => ({ character: b.character, log: res.logs[i] })));
        }
        const output = options.json ? JSON.stringify(res.bundle, null, 2) + '\n' : renderNarratorBundleMarkdown(res.bundle);
        if (options.out) {
            fs.writeFileSync(path.resolve(options.out), output, 'utf-8');
            console.error(`Wrote ${options.out}`);
        }
        else {
            process.stdout.write(output);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
const movesCommand = program
    .command('moves')
    .description('Write each character\'s three moves with the blind move writer (it sees only the brief), or --estimate the cost');
addBriefOptions(movesCommand)
    .option('--model <id>', 'Writer model for this run (overrides pinakes.yaml)')
    .option('--estimate', 'Count tokens and price the run; generate nothing')
    .option('-o, --out <dir>', 'Write one brief JSON per character into this directory (default: stdout)')
    .action(async (options) => {
    const root = path.resolve(options.root);
    try {
        const universe = openUniverse(root);
        const { bundles, errors } = briefBundles(universe, briefRequestFrom(options));
        if (errors.length > 0) {
            for (const e of errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        const client = createWriterClient(universe.config.probabilistic.writer.apiKeyEnv);
        const items = bundles.map((bundle) => ({
            bundle,
            settings: resolveWriterSettings(universe.config, bundle, { model: options.model }),
        }));
        if (options.estimate) {
            process.stdout.write(renderEstimateMarkdown(await estimateMoves(client, items)));
            return;
        }
        const rules = collectConstraintRules(universe.config);
        const briefs = [];
        let failed = false;
        // One request per character, run side by side; reported in cast order.
        const results = await mapLimit(items, universe.config.probabilistic.writer.concurrency, ({ bundle, settings }) => writeCharacterMoves(client, bundle, settings, rules));
        for (const [i, { bundle }] of items.entries()) {
            const res = results[i];
            if (res.usage) {
                const cost = res.usage.cost !== undefined ? `, $${res.usage.cost.toFixed(4)}` : '';
                console.error(`${bundle.character.displayName}: ${res.model}, ${res.usage.inputTokens} in / ${res.usage.outputTokens} out${cost}`);
            }
            if (!res.ok || !res.brief) {
                console.error(`Error: ${res.error}`);
                failed = true;
                continue;
            }
            briefs.push(res.brief);
            if (options.out) {
                const outDir = path.resolve(options.out);
                fs.mkdirSync(outDir, { recursive: true });
                const file = path.join(outDir, `${slugifyCharacter(res.brief.character)}.json`);
                fs.writeFileSync(file, JSON.stringify(res.brief, null, 2) + '\n', 'utf-8');
                console.error(`Wrote ${file}`);
            }
        }
        if (!options.out)
            process.stdout.write(JSON.stringify(briefs, null, 2) + '\n');
        if (failed)
            process.exit(1);
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('reply <character>')
    .description('One character answers one message in their voice as of a date: the reply, or silence')
    .requiredOption('-s, --story <name>', 'Story directory or book key')
    .requiredOption('--as-of <date>', 'Story date, YYYY-MM-DD: what the character can know')
    .requiredOption('-c, --chapter <n>', 'Chapter horizon: this chapter and later ones are left out')
    .option('-m, --message <text>', 'The message to answer')
    .option('--message-file <path>', 'Read the message from a file instead')
    .option('--from <handle>', 'Who sent it')
    .option('--uri <uri>', 'The message URI; seeds the draw, so the same message draws the same move')
    .option('--presence <presence>', 'remote | in-room', 'remote')
    .option('--model <id>', 'Writer model for this run (overrides pinakes.yaml)')
    .option('--scorer <provider>', 'Scorer override: clef | clef-flash | llm | mock')
    .option('--json', 'Print the whole result as JSON')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (character, options) => {
    const root = path.resolve(options.root);
    try {
        if (Boolean(options.message) === Boolean(options.messageFile)) {
            console.error('Error: give the message with --message or --message-file (one of them).');
            process.exit(1);
        }
        if (options.presence !== 'remote' && options.presence !== 'in-room') {
            console.error(`Error: --presence must be remote or in-room; got '${options.presence}'.`);
            process.exit(1);
        }
        const universe = openUniverse(root);
        const text = options.message ?? fs.readFileSync(path.resolve(options.messageFile), 'utf-8');
        const res = await replyAsCharacter(universe, {
            character,
            story: options.story,
            asOf: options.asOf,
            chapter: options.chapter,
            inbound: { text, ...(options.from ? { author: options.from } : {}), ...(options.uri ? { uri: options.uri } : {}) },
            presence: options.presence,
            client: createWriterClient(universe.config.probabilistic.writer.apiKeyEnv),
            ...(options.scorer ? { scorer: createDecisionScorer(universe.config, { provider: options.scorer }) } : {}),
            ...(options.model ? { model: options.model } : {}),
        });
        if ('usage' in res && res.usage) {
            const cost = res.usage.cost !== undefined ? `, $${res.usage.cost.toFixed(4)}` : '';
            console.error(`Writer: ${res.model}, ${res.usage.inputTokens} in / ${res.usage.outputTokens} out${cost}`);
        }
        if (options.json)
            process.stdout.write(JSON.stringify(res, null, 2) + '\n');
        if (res.status === 'reply') {
            if (!options.json)
                process.stdout.write(res.text + '\n');
        }
        else if (res.status === 'silence') {
            // Silence is a verdict, not a failure: exit 0, say why on stderr.
            console.error(`Silence: ${res.reason}`);
        }
        else {
            for (const e of res.errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('scene <file>')
    .description('Run a scene file\'s stages (brief, moves, sample, compose, draft), writing each stage\'s files next to it')
    .option('--stage <stage>', `One stage, or all: ${['all', ...SCENE_STAGES].join(' | ')}`, 'all')
    .option('--model <id>', 'Writer/drafter model for this run (overrides the scene file and pinakes.yaml)')
    .option('--format <format>', 'Draft output format: prose | script')
    .option('--only <names>', 'Run brief, moves and sample for these characters only (comma-separated)')
    .option('--rewrite <names>', 'Write these characters\' moves again, over the ones on disk, and leave everyone else as they are')
    .option('--export-briefs <dir>', 'Write each brief to its own folder in <dir>, for a blind writer outside Pinakes; runs no stage')
    .option('--import-moves <dir>', 'Check and take the moves.json files written beside those briefs; runs no stage')
    .option('--estimate', 'Count tokens and price the moves stage (or draft with --stage draft); generate nothing')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (file, options, command) => {
    const root = path.resolve(options.root);
    try {
        const stage = String(options.stage);
        const cast = {
            ...(options.only !== undefined ? { only: splitList(options.only) } : {}),
            ...(options.rewrite !== undefined ? { rewrite: splitList(options.rewrite) } : {}),
        };
        // `--rewrite ""` (an unset shell variable) would otherwise mean everyone.
        if (Object.values(cast).some((names) => names.length === 0)) {
            console.error('Error: --only and --rewrite need at least one name.');
            process.exit(1);
        }
        if (options.exportBriefs !== undefined || options.importMoves !== undefined) {
            if (options.exportBriefs !== undefined && options.importMoves !== undefined) {
                console.error('Error: give --export-briefs or --import-moves, not both.');
                process.exit(1);
            }
            if (options.estimate || command.getOptionValueSource('stage') !== 'default') {
                console.error('Error: --export-briefs and --import-moves run no stage: leave out --stage and --estimate.');
                process.exit(1);
            }
            const request = { universe: openUniverse(root), scenePath: path.resolve(file), model: options.model, ...cast };
            const res = options.exportBriefs !== undefined
                ? exportSceneBriefs(request, path.resolve(options.exportBriefs))
                : importSceneMoves(request, path.resolve(options.importMoves));
            for (const w of res.warnings)
                console.error(`Warning: ${w}`);
            for (const w of res.written)
                console.error(`Wrote ${w}`);
            for (const e of res.errors)
                console.error(`Error: ${e}`);
            if (!res.ok)
                process.exit(1);
            return;
        }
        if (stage !== 'all' && !SCENE_STAGES.includes(stage)) {
            console.error(`Error: --stage must be one of ${['all', ...SCENE_STAGES].join(', ')}.`);
            process.exit(1);
        }
        const format = options.format !== undefined ? String(options.format) : undefined;
        if (format !== undefined && format !== 'prose' && format !== 'script') {
            console.error('Error: --format must be prose or script.');
            process.exit(1);
        }
        const res = await runScene({
            universe: openUniverse(root),
            scenePath: path.resolve(file),
            stages: options.estimate ? (stage === 'draft' ? ['draft'] : []) : stage === 'all' ? undefined : [stage],
            estimate: Boolean(options.estimate),
            model: options.model,
            ...cast,
            ...(format ? { format: format } : {}),
        });
        for (const w of res.warnings)
            console.error(`Warning: ${w}`);
        for (const w of res.written)
            console.error(`Wrote ${w}`);
        if (res.estimate)
            process.stdout.write(renderEstimateMarkdown(res.estimate));
        if (res.draftEstimate)
            process.stdout.write(renderDraftEstimateMarkdown(res.draftEstimate));
        if (res.manifest?.totals) {
            const t = res.manifest.totals;
            console.error(`Totals: ${t.inputTokens} in / ${t.outputTokens} out${t.cost !== undefined ? `, $${t.cost.toFixed(4)}` : ''}`);
        }
        if (!res.ok) {
            for (const e of res.errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('draft <file>')
    .description('Draft scene prose (draft.md) or script (script.json + draft.md) from a composed handoff using the blind narrator drafter')
    .option('--model <id>', 'Drafter model for this run (overrides the scene file and pinakes.yaml)')
    .option('--format <format>', 'Draft output format: prose | script')
    .option('--estimate', 'Count tokens and price the draft stage; generate nothing')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (file, options) => {
    const root = path.resolve(options.root);
    try {
        const format = options.format !== undefined ? String(options.format) : undefined;
        if (format !== undefined && format !== 'prose' && format !== 'script') {
            console.error('Error: --format must be prose or script.');
            process.exit(1);
        }
        const res = await runScene({
            universe: openUniverse(root),
            scenePath: path.resolve(file),
            stages: ['draft'],
            estimate: Boolean(options.estimate),
            model: options.model,
            ...(format ? { format: format } : {}),
        });
        for (const w of res.warnings)
            console.error(`Warning: ${w}`);
        for (const w of res.written)
            console.error(`Wrote ${w}`);
        if (res.draftEstimate)
            process.stdout.write(renderDraftEstimateMarkdown(res.draftEstimate));
        if (res.manifest?.draft?.usage) {
            const u = res.manifest.draft.usage;
            console.error(`Drafter: ${u.inputTokens} in / ${u.outputTokens} out${u.cost !== undefined ? `, $${u.cost.toFixed(4)}` : ''}`);
        }
        if (!res.ok) {
            for (const e of res.errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('compose')
    .description('Assemble a POV-locked Single Narrator Pen Handoff bundle from winning moves')
    .requiredOption('--pov <character>', 'POV character (receives full interiority; all others stripped to observable surface)')
    .requiredOption('--moves <files...>', 'One or more SampleRollLog or WinningCharacterMove JSON files')
    .option('--setup <file>', 'Scene setup file')
    .option('--setup-text <text>', 'Inline scene setup text')
    .option('--writing-guide <file>', 'Path to writing guide (overrides pinakes.yaml)')
    .option('--intent <file>', 'Narrator-only direction for the scene (never sent to a character)')
    .option('--intent-text <text>', 'Inline narrator-only direction')
    .option('--book <key>', 'Book key metadata')
    .option('--chapter <num>', 'Chapter number metadata')
    .option('--as-of <date>', 'Story date metadata')
    .option('--json', 'Emit bundle as JSON instead of Markdown')
    .option('-o, --out <file>', 'Write output to this file instead of stdout')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action((options) => {
    const root = path.resolve(options.root);
    try {
        const winningMoves = [];
        for (const f of options.moves) {
            const parsed = JSON.parse(fs.readFileSync(path.resolve(f), 'utf-8'));
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of items) {
                if (item.chosenMove && item.seedInput) {
                    // SampleRollLog shape: `<book>:<chapter>:<date>:<character>[:reroll]`
                    const parts = String(item.seedInput).split(':');
                    const character = item.character ?? parts[3] ?? 'Unknown';
                    winningMoves.push({ character, move: item.chosenMove });
                }
                else if (item.character && item.move) {
                    winningMoves.push({ character: item.character, characterId: item.characterId, move: item.move });
                }
                else {
                    throw new Error(`Unrecognized move JSON shape in ${f}. Expected SampleRollLog or { character, move }.`);
                }
            }
        }
        const sceneSetup = options.setup
            ? fs.readFileSync(path.resolve(options.setup), 'utf-8')
            : (options.setupText ?? '');
        const { bundle, errors } = composeNarrator(root, {
            book: options.book,
            chapter: options.chapter,
            asOf: options.asOf,
            povCharacter: options.pov,
            sceneSetup,
            intent: readIntent(options),
            winningMoves,
            writingGuidePath: options.writingGuide,
        });
        if (!bundle || errors.length > 0) {
            for (const e of errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        const output = options.json ? JSON.stringify(bundle, null, 2) + '\n' : renderNarratorBundleMarkdown(bundle);
        if (options.out) {
            fs.writeFileSync(path.resolve(options.out), output, 'utf-8');
            console.error(`Wrote ${options.out}`);
        }
        else {
            process.stdout.write(output);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('review')
    .description('Six-Lens Temporal Review Board — assemble temporal slices and/or run probabilistic lint pre-pass')
    .requiredOption('-s, --story <name>', 'Story directory name or book key')
    .requiredOption('-c, --chapter <num>', 'Target chapter number')
    .option('--lens <name>', `Lens to assemble: ${TEMPORAL_LENSES.join(' | ')} | all`, 'all')
    .option('--prepass', 'Run the Clef-flash -> Clef 27B probabilistic lint pre-pass')
    .option('--scorer <provider>', 'Scorer override for pre-pass: clef | clef-flash | llm | mock')
    .option('--json', 'Emit JSON instead of Markdown')
    .option('-o, --out <dir>', 'Write slice/report files into this directory')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (options) => {
    const root = path.resolve(options.root);
    try {
        const universe = openUniverse(root);
        const chapter = isNaN(Number(options.chapter)) ? options.chapter : Number(options.chapter);
        if (options.prepass) {
            const flashScorer = options.scorer
                ? createDecisionScorer(universe.config, { provider: options.scorer })
                : undefined;
            const { result, errors } = await reviewPrepass(universe, {
                story: options.story,
                chapter,
                flashScorer,
            });
            if (!result || errors.length > 0) {
                for (const e of errors)
                    console.error(`Error: ${e}`);
                process.exit(1);
            }
            const out = options.json
                ? JSON.stringify(result, null, 2) + '\n'
                : renderMergedFindingsMarkdown(result.merged);
            if (options.out) {
                const outDir = path.resolve(options.out);
                fs.mkdirSync(outDir, { recursive: true });
                const file = path.join(outDir, `prepass.${options.json ? 'json' : 'md'}`);
                fs.writeFileSync(file, out, 'utf-8');
                console.error(`Wrote ${file}`);
            }
            else {
                process.stdout.write(out);
            }
            return;
        }
        const lenses = options.lens === 'all' ? [...TEMPORAL_LENSES] : [options.lens];
        for (const l of lenses) {
            if (!TEMPORAL_LENSES.includes(l)) {
                throw new Error(`Unknown lens '${l}'. Expected one of: ${TEMPORAL_LENSES.join(', ')}, all`);
            }
        }
        const { slices, errors } = reviewSlices(universe, { story: options.story, chapter, lenses });
        if (errors.length > 0) {
            for (const e of errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        if (options.out) {
            const outDir = path.resolve(options.out);
            fs.mkdirSync(outDir, { recursive: true });
            for (const sl of slices) {
                const ext = options.json ? 'json' : 'md';
                const content = options.json ? JSON.stringify(sl, null, 2) + '\n' : renderReviewSliceMarkdown(sl);
                const file = path.join(outDir, `${sl.lens}.${ext}`);
                fs.writeFileSync(file, content, 'utf-8');
                console.error(`Wrote ${file}`);
            }
        }
        else if (options.json) {
            process.stdout.write(JSON.stringify(slices, null, 2) + '\n');
        }
        else {
            process.stdout.write(slices.map(renderReviewSliceMarkdown).join('\n---\n\n'));
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('calibrate')
    .description('Evaluate DecisionScorers (e.g. clef-flash vs clef) against a JSONL dataset of labeled beats')
    .requiredOption('-d, --dataset <file>', 'Path to JSONL calibration dataset')
    .option('--scorers <list>', 'Comma-separated scorers: clef-flash,clef,mock,llm', 'clef-flash,clef')
    .option('--json', 'Emit JSON report instead of Markdown')
    .option('-o, --out <file>', 'Write report to this file instead of stdout')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action(async (options) => {
    const root = path.resolve(options.root);
    try {
        const { examples, errors } = loadCalibrationJsonl(path.resolve(options.dataset));
        if (errors.length > 0) {
            for (const e of errors)
                console.error(`Error: ${e}`);
            process.exit(1);
        }
        if (examples.length === 0) {
            throw new Error('Calibration dataset is empty.');
        }
        const universe = openUniverse(root);
        const scorerNames = String(options.scorers)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        const scorers = scorerNames.map((provider) => createDecisionScorer(universe.config, { provider }));
        const report = await runCalibration(examples, scorers);
        const out = options.json ? JSON.stringify(report, null, 2) + '\n' : renderCalibrationMarkdown(report);
        if (options.out) {
            fs.writeFileSync(path.resolve(options.out), out, 'utf-8');
            console.error(`Wrote ${options.out}`);
        }
        else {
            process.stdout.write(out);
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('mcp')
    .description('Run a local Pinakes MCP server over stdio (scene or author mode)')
    .option('--mode <mode>', 'Firewall mode: scene | author', 'author')
    .option('--scorer <provider>', 'Optional scorer override: clef | clef-flash | llm | mock')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action((options) => {
    const mode = String(options.mode);
    if (mode !== 'scene' && mode !== 'author') {
        console.error(`Error: --mode must be 'scene' or 'author'; got '${mode}'.`);
        process.exit(1);
    }
    const root = path.resolve(options.root);
    const server = new PinakesMcpServer({
        mode,
        version,
        getUniverse: () => openUniverse(root),
        // Only author mode offers pinakes_draft. Resolved per call, so a key set
        // later, or a changed probabilistic.drafter.apiKeyEnv, is picked up.
        // Local stdio: the reply writer uses this machine's move-writer key.
        getReplyWriterClient: () => createWriterClient(openUniverse(root).config.probabilistic.writer.apiKeyEnv),
        getDrafterClient: () => {
            const { apiKeyEnv } = resolveDrafterSettings(openUniverse(root).config);
            return createDrafterClient(apiKeyEnv);
        },
        getScorer: options.scorer
            ? (tier) => {
                const u = openUniverse(root);
                const provider = options.scorer === 'clef' && tier === 'flash' ? 'clef-flash' : options.scorer;
                return createDecisionScorer(u.config, { provider });
            }
            : undefined,
    });
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', async (line) => {
        const trimmed = line.trim();
        if (!trimmed)
            return;
        try {
            const msg = JSON.parse(trimmed);
            const resp = await server.handleJsonRpc(msg);
            if (resp)
                process.stdout.write(JSON.stringify(resp) + '\n');
        }
        catch (e) {
            process.stdout.write(JSON.stringify({
                jsonrpc: '2.0',
                id: null,
                error: { code: -32700, message: `Parse error: ${e?.message ?? String(e)}` },
            }) + '\n');
        }
    });
});
program
    .command('init')
    .description('Initialize a new universe directory from the Pinakes template')
    .argument('[directory]', 'Directory to initialize (defaults to current directory)', '.')
    .action((directory) => {
    const dest = path.resolve(directory);
    try {
        const res = init(dest);
        if (res.conflicts.length) {
            console.error(`Error: ${dest} already has ${res.conflicts.length} file(s) the template would replace. Nothing was written.`);
            for (const c of res.conflicts)
                console.error(`  ${c}`);
            console.error('Move them aside, or run init in an empty directory.');
            process.exit(1);
        }
        for (const g of res.keptGitignores)
            console.log(`Kept your ${g}.`);
        console.log(`\n🎉 Successfully initialized Pinakes universe at: ${dest}`);
        console.log('You can now run:');
        console.log('  pinakes lint');
        console.log('  pinakes compile\n');
    }
    catch (e) {
        console.error(`Error initializing project: ${e.message}`);
        process.exit(1);
    }
});
program
    .command('renumber')
    .description('Safely shift chapter filenames, frontmatter chapter numbers, and Chapter <Word> headings, and report stale Ch N references')
    .requiredOption('-s, --story <name>', 'Story directory name or book key')
    .requiredOption('--from <num>', 'First chapter number to shift (inclusive)')
    .requiredOption('--delta <offset>', 'Chapter offset (e.g. +1 or -1)')
    .option('--dry-run', 'Preview changes and stale references without modifying files')
    .option('--json', 'Emit structured JSON report')
    .option('-r, --root <path>', 'Project root directory', process.cwd())
    .action((options) => {
    const root = path.resolve(options.root);
    try {
        const from = Number(options.from);
        const delta = Number(options.delta);
        const res = renumber(root, {
            story: options.story,
            from,
            delta,
            dryRun: Boolean(options.dryRun),
        });
        if (options.json) {
            process.stdout.write(JSON.stringify(res, null, 2) + '\n');
            return;
        }
        const mode = res.dryRun ? 'DRY RUN' : 'RENUMBERED';
        console.log(`${mode}: ${res.storyDir} (chapters >= ${res.from}, delta ${res.delta > 0 ? `+${res.delta}` : res.delta})`);
        if (res.changes.length === 0) {
            console.log('  No chapters matched.');
        }
        else {
            for (const c of res.changes) {
                const headingNote = c.headingsUpdated > 0 ? ` (${c.headingsUpdated} heading(s) updated)` : '';
                console.log(`  Ch ${c.oldChapter} -> Ch ${c.newChapter}: ${c.oldFile} -> ${c.newFile}${headingNote}`);
            }
        }
        if (res.staleReferences.length > 0) {
            console.log(`\nStale chapter references to review (${res.staleReferences.length}):`);
            for (const ref of res.staleReferences) {
                console.log(`  ${ref.file}:${ref.line}  [${ref.match} -> Ch ${ref.suggestedNum}]  ${ref.snippet}`);
            }
        }
        else {
            console.log('\nNo stale Ch N references found in audit_notes, 00_story_outline.md, or tracking/*.md.');
        }
    }
    catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
    }
});
// Allow negative numbers like `--delta -1` without Commander treating `-1` as a short flag.
const normalizedArgv = [...process.argv];
for (let i = 0; i < normalizedArgv.length - 1; i++) {
    if (normalizedArgv[i] === '--delta' && /^-\d+$/.test(normalizedArgv[i + 1])) {
        normalizedArgv.splice(i, 2, `--delta=${normalizedArgv[i + 1]}`);
    }
}
program.parse(normalizedArgv);
/** The flags that say which scene a brief is for: shared by `brief` and `moves`. */
function addBriefOptions(cmd) {
    return cmd
        .requiredOption('-s, --story <name>', 'Story directory name or book key')
        .requiredOption('-c, --chapter <num>', 'Target chapter number')
        .requiredOption('--as-of <date>', 'Story date, YYYY-MM-DD')
        .requiredOption('--characters <list>', 'Comma-separated list of characters in the scene')
        .option('--setup <file>', 'Markdown/text file describing the immediate scene setup')
        .option('--setup-text <text>', 'Inline scene setup text')
        .option('--beat-type <type>', 'Optional beat type for briefRouting (e.g. banter, plot-pivot, snap-reaction)')
        .option('-r, --root <path>', 'Project root directory', process.cwd());
}
function briefRequestFrom(options) {
    const sceneSetup = options.setup
        ? fs.readFileSync(path.resolve(options.setup), 'utf-8')
        : (options.setupText ?? '');
    return {
        story: options.story,
        chapter: isNaN(Number(options.chapter)) ? options.chapter : Number(options.chapter),
        asOf: options.asOf,
        characters: splitList(options.characters),
        sceneSetup,
        beatType: options.beatType,
    };
}
/** The flags that steer a draw: shared by `sample` and `scene-run`. */
function addSamplingOptions(cmd) {
    return cmd
        .option('--probs <pA,pB,pC>', 'Manual raw probabilities for A,B,C (skips scorer call)')
        .option('--scorer <provider>', 'Scorer override: clef | clef-flash | llm | mock')
        .option('--floor <num>', 'Plausibility floor (default from pinakes.yaml or 0.08)')
        .option('--temp <num>', 'Sampling temperature (default from pinakes.yaml or 0.85)')
        .option('--beat-type <type>', 'Beat type key for per-beat temperature lookup')
        .option('--scene <id>', 'Scene id added to the SHA-256 seed, so two scenes on one date draw apart')
        .option('--reroll <token>', 'Optional reroll token appended to the SHA-256 seed');
}
function samplingFrom(options) {
    return {
        floor: options.floor !== undefined ? Number(options.floor) : undefined,
        temperature: options.temp !== undefined ? Number(options.temp) : undefined,
        beatType: options.beatType,
        scene: options.scene,
        reroll: options.reroll,
    };
}
function readIntent(options) {
    if (options.intent)
        return fs.readFileSync(path.resolve(options.intent), 'utf-8');
    return options.intentText;
}
function splitList(raw) {
    if (raw === undefined || raw === null)
        return [];
    return String(raw)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}
function parseProbsOption(raw) {
    if (!raw)
        return undefined;
    const parts = String(raw)
        .split(',')
        .map((s) => Number(s.trim()));
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error('--probs must be three comma-separated numbers: pA,pB,pC');
    }
    return { A: parts[0], B: parts[1], C: parts[2] };
}
function loadBriefInputs(targetPath) {
    if (!fs.existsSync(targetPath)) {
        throw new Error(`Brief path not found: ${targetPath}`);
    }
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
        const files = fs
            .readdirSync(targetPath)
            .filter((f) => f.endsWith('.json'))
            .sort();
        if (files.length === 0) {
            throw new Error(`No .json brief files found in directory: ${targetPath}`);
        }
        const briefs = [];
        for (const f of files) {
            const parsed = JSON.parse(fs.readFileSync(path.join(targetPath, f), 'utf-8'));
            if (Array.isArray(parsed))
                briefs.push(...parsed);
            else
                briefs.push(parsed);
        }
        return { briefs, multi: true };
    }
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
    if (Array.isArray(parsed)) {
        if (parsed.length === 0)
            throw new Error(`Brief array in ${targetPath} is empty.`);
        return { briefs: parsed, multi: true };
    }
    return { briefs: [parsed], multi: false };
}
function slugifyCharacter(name) {
    const bare = name.includes('.') ? name.split('.', 2)[1] : name;
    return bare
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'character';
}
function writePerCharacterRollLogs(dir, entries) {
    fs.mkdirSync(dir, { recursive: true });
    const seen = new Map();
    for (const { character, log } of entries) {
        const base = slugifyCharacter(character);
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        const fileName = n === 1 ? `${base}_roll.json` : `${base}_${n}_roll.json`;
        const full = path.join(dir, fileName);
        fs.writeFileSync(full, JSON.stringify(log, null, 2) + '\n', 'utf-8');
        console.error(`Wrote roll log to ${full}`);
    }
}
function reportDiagnostics(diagnostics) {
    console.log('='.repeat(70));
    console.log('PINAKES CONTINUITY CHECK');
    console.log('='.repeat(70));
    if (diagnostics.length === 0) {
        console.log('  No issues found.');
        return;
    }
    // Group by file
    const grouped = diagnostics.reduce((acc, d) => {
        if (!acc[d.file])
            acc[d.file] = [];
        acc[d.file].push(d);
        return acc;
    }, {});
    for (const [file, items] of Object.entries(grouped)) {
        console.log(`\n📁 ${file}:`);
        for (const d of items) {
            const lineStr = d.line ? `:${d.line}` : '';
            const prefix = d.severity === 'error' ? '🔴 ERROR' : '🟡 WARNING';
            console.log(`  ${lineStr.padEnd(5)} [${d.rule}] ${prefix}: ${d.message}`);
        }
    }
}
