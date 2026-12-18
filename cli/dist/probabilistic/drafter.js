/**
 * The blind narrator drafter (`pinakes draft` / `pinakes scene --stage draft`).
 *
 * Drafts scene prose from the composed narrator handoff, writing guide, and
 * optional prior chapter prose—and nothing else. Because it never reads the
 * outline, `interiority/`, or non-POV `knows:` entries, it enforces the
 * third-person-limited narrator firewall structurally.
 *
 * Fails closed: no key, a refusal, a `max_tokens` stop, empty output, or an
 * active `heldSecrets` / `doNotReveal` leak in the prose is an error.
 */
import path from 'path';
import { getBookKeyFromDir } from '../compiler/first-appearances.js';
import { openInput as open } from '../universe.js';
import { renderNarratorBundleMarkdown } from './compose.js';
import { collectConstraintRules, isConstraintActive } from './brief.js';
import { PRICES_CHECKED, createWriterClient, priceFor, } from './writer.js';
/**
 * Output tokens an estimate assumes for a scene draft: ~2,000–2,500 words of
 * prose plus thinking.
 */
export const ESTIMATED_DRAFT_OUTPUT_TOKENS = 3500;
export function resolveDrafterSettings(config, override = {}) {
    const d = config.probabilistic.drafter;
    return {
        model: override.model ?? d.model,
        effort: override.effort ?? d.effort,
        maxTokens: d.maxTokens,
        fallbacks: d.fallbacks,
        apiKeyEnv: d.apiKeyEnv,
        priorChapters: override.priorChapters ?? d.priorChapters,
    };
}
/**
 * Renders the single user message sent to the blind narrator drafter:
 * the POV-locked handoff, the writing guide, and any prior chapter prose
 * for cadence/continuity.
 */
export function renderDraftPrompt(input) {
    const out = [
        '# Scene Prose Draft Request',
        '',
        'Draft the scene prose in markdown based strictly on the Narrator Handoff Bundle below.',
        '',
        'Rules:',
        '- Output prose only: no YAML frontmatter, no commentary, no notes before or after the scene.',
        '- Honor the third-person-limited POV lock: render interiority ONLY for the POV character.',
        '- Weave each character\'s sampled move and physical tell into natural, living dialogue and scene rhythm rather than splicing verbatim blocks.',
        '- Never invent or reveal secrets or future plot beats that are not in the handoff or prior chapter prose.',
        '',
    ];
    // Strip embedded writingGuide from the handoff render if we attach it cleanly
    // in its own section below, so we never send the guide twice.
    const guideText = input.writingGuideContent?.trim() || input.handoff.writingGuide?.content?.trim();
    const handoffWithoutGuide = {
        ...input.handoff,
        writingGuide: undefined,
    };
    out.push(renderNarratorBundleMarkdown(handoffWithoutGuide).trim(), '');
    if (guideText) {
        const label = input.handoff.writingGuide?.path ? ` (\`${input.handoff.writingGuide.path}\`)` : '';
        out.push(`## Writing Guide${label}`, '', guideText, '');
    }
    if (input.priorChapters?.length) {
        out.push('## Prior Chapter Prose (For Cadence & Continuity Only)', '', '_Continue naturally in this prose voice and rhythm. Do not recap what already happened unless a character brings it up._', '');
        for (const ch of input.priorChapters) {
            out.push(`### Chapter ${ch.chapterNum}${ch.title ? ` — ${ch.title}` : ''}`, '', ch.body.trim(), '');
        }
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}
function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
/**
 * Checks drafted prose deterministically against active `heldSecrets` / `doNotReveal` rules.
 */
export function checkDraftSecrets(draftText, target, rules) {
    if (!rules.length)
        return [];
    const active = target.book && target.chapter !== undefined && target.asOf
        ? rules.filter((r) => isConstraintActive(r, { book: target.book, chapter: target.chapter, asOf: target.asOf }))
        : rules;
    const hits = [];
    for (const rule of active) {
        let matched = false;
        for (const term of rule.terms ?? []) {
            if (!term.trim())
                continue;
            const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(term.trim())}(?![\\p{L}\\p{N}_])`, 'iu');
            if (re.test(draftText)) {
                hits.push(`[${rule.id}] matched held term "${term}" (${rule.description})`);
                matched = true;
                break;
            }
        }
        if (!matched) {
            for (const pat of rule.patterns ?? []) {
                if (!pat)
                    continue;
                try {
                    const re = new RegExp(pat, 'iu');
                    if (re.test(draftText)) {
                        hits.push(`[${rule.id}] matched held pattern /${pat}/ (${rule.description})`);
                        break;
                    }
                }
                catch {
                    hits.push(`[${rule.id}] invalid constraint regex /${pat}/ (failed closed)`);
                    break;
                }
            }
        }
    }
    return hits;
}
function draftRequestBody(prompt, settings) {
    return {
        model: settings.model,
        max_tokens: settings.maxTokens,
        ...(settings.fallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
        output_config: {
            effort: settings.effort,
        },
        messages: [{ role: 'user', content: prompt }],
    };
}
/**
 * Drafts scene prose via the Anthropic API. Fails closed on refusal,
 * `max_tokens`, empty output, or active held-secret leaks.
 */
export async function draftSceneProse(client, input, settings, rules) {
    const prompt = renderDraftPrompt(input);
    let response;
    try {
        response = await client.beta.messages.create(draftRequestBody(prompt, settings));
    }
    catch (e) {
        return { ok: false, error: `draft: the drafter call failed: ${e?.message ?? String(e)}` };
    }
    const model = response?.model ?? settings.model;
    const usage = {
        inputTokens: response?.usage?.input_tokens ?? 0,
        outputTokens: response?.usage?.output_tokens ?? 0,
    };
    const cost = priceFor(model, usage.inputTokens, usage.outputTokens);
    if (cost !== undefined)
        usage.cost = cost;
    if (response?.stop_reason === 'refusal') {
        const category = response?.stop_details?.category;
        return { ok: false, model, usage, error: `draft: the drafter refused${category ? ` (${category})` : ''}.` };
    }
    if (response?.stop_reason === 'max_tokens') {
        return {
            ok: false,
            model,
            usage,
            error: `draft: the drafter hit max_tokens (${settings.maxTokens}) before finishing. Raise probabilistic.drafter.maxTokens.`,
        };
    }
    const draft = (response?.content ?? [])
        .filter((b) => b?.type === 'text')
        .map((b) => b.text)
        .join('')
        .trim();
    if (!draft) {
        return { ok: false, model, usage, error: 'draft: the drafter returned empty prose.' };
    }
    const secretHits = checkDraftSecrets(draft, { book: input.handoff.book, chapter: input.handoff.chapter, asOf: input.handoff.asOf }, rules);
    if (secretHits.length > 0) {
        return {
            ok: false,
            draft,
            model,
            usage,
            secretHits,
            error: `draft: drafted prose matched active held-secret rule(s): ${secretHits.join('; ')}`,
        };
    }
    return { ok: true, draft: draft + '\n', model, usage, secretHits: [] };
}
/** Counts input tokens for the draft prompt and estimates cost. Makes no generation call. */
export async function estimateDraft(client, input, settings) {
    const body = draftRequestBody(renderDraftPrompt(input), settings);
    const counted = await client.beta.messages.countTokens({
        model: body.model,
        messages: body.messages,
    });
    const cost = priceFor(settings.model, counted.input_tokens, ESTIMATED_DRAFT_OUTPUT_TOKENS);
    return {
        model: settings.model,
        inputTokens: counted.input_tokens,
        outputTokens: ESTIMATED_DRAFT_OUTPUT_TOKENS,
        ...(cost !== undefined ? { cost, batchCost: cost / 2 } : {}),
        pricesChecked: PRICES_CHECKED,
    };
}
export function renderDraftEstimateMarkdown(est) {
    const money = (n) => (n === undefined ? 'unpriced' : `$${n.toFixed(4)}`);
    return [
        '| Stage | Model | Input tokens | Output tokens (assumed) | Cost |',
        '|---|---|---:|---:|---:|',
        `| draft | \`${est.model}\` | ${est.inputTokens} | ${est.outputTokens} | ${money(est.cost)} |`,
        '',
        `Batch API: ${money(est.batchCost)}. Output assumes ${ESTIMATED_DRAFT_OUTPUT_TOKENS} tokens for the scene draft, thinking included. Prices checked ${est.pricesChecked}.`,
    ].join('\n') + '\n';
}
/**
 * Finds the one story a drafter request names. An exact directory name or
 * book key wins; otherwise a substring must match exactly one story, because
 * `book1` also matches `book10` and the drafter would then imitate the wrong
 * book's prose without anyone knowing.
 */
function matchDraftStory(u, needle) {
    const n = needle.trim().toLowerCase();
    const stories = u.engine.getStories();
    const exact = stories.filter((s) => path.basename(s).toLowerCase() === n || getBookKeyFromDir(s) === n);
    if (exact.length === 1)
        return { dir: exact[0] };
    const loose = exact.length ? exact : stories.filter((s) => path.basename(s).toLowerCase().includes(n));
    if (loose.length === 1)
        return { dir: loose[0] };
    if (!loose.length)
        return { error: `draft: no story matches '${needle}', so its prior chapters can't be sent. Fix the story, or set priorChapters to 0.` };
    return {
        error: `draft: '${needle}' matches more than one story (${loose.map((s) => path.basename(s)).join(', ')}). Name the story directory or book key exactly.`,
    };
}
/**
 * Builds what the drafter sees: the handoff, the writing guide's full text,
 * and the prior chapters' prose. Shared by the scene file's draft stage and
 * `draftScene`, so both send the same thing.
 *
 * Fails closed: a writing guide the handoff names but that can't be read, or
 * prior chapters that were asked for but can't be located (no story, an
 * ambiguous story, a chapter that isn't a number), is an error. Drafting
 * without them would quietly lose the voice the author asked the drafter to
 * match. Fewer prior chapters than asked, where earlier chapters exist but
 * have no prose yet, is only a warning: drafting out of order is legitimate.
 */
export function prepareDraftInput(input, handoff, options) {
    const u = open(input);
    const errors = [];
    const warnings = [];
    let writingGuideContent = handoff.writingGuide?.content;
    if (!writingGuideContent?.trim() && handoff.writingGuide?.path) {
        const abs = path.resolve(u.root, handoff.writingGuide.path);
        if (u.engine.ufs.exists(abs)) {
            writingGuideContent = u.engine.ufs.readFile(abs).trim();
        }
        else {
            errors.push(`draft: the handoff names the writing guide ${handoff.writingGuide.path}, but it can't be read.`);
        }
    }
    const priorChapters = [];
    const count = options.priorChapters;
    if (count > 0) {
        const storyName = options.story ?? handoff.book;
        const chapterRaw = options.chapter ?? handoff.chapter;
        const targetNum = typeof chapterRaw === 'number' ? chapterRaw : Number(String(chapterRaw ?? '').trim());
        if (!storyName) {
            errors.push('draft: prior chapters were asked for, but no story or book is given. Set the story, or set priorChapters to 0.');
        }
        else if (chapterRaw === undefined || String(chapterRaw).trim() === '' || !Number.isFinite(targetNum)) {
            errors.push(`draft: prior chapters were asked for, but chapter '${chapterRaw ?? ''}' isn't a number. Set priorChapters to 0 to draft without them.`);
        }
        else {
            const matched = matchDraftStory(u, storyName);
            if (matched.error) {
                errors.push(matched.error);
            }
            else {
                const earlier = u.engine
                    .loadChapters(matched.dir)
                    .filter((ch) => typeof ch.chapterNum === 'number' && ch.chapterNum < targetNum)
                    .sort((a, b) => Number(a.chapterNum) - Number(b.chapterNum));
                const withProse = earlier.filter((ch) => ch.body.trim().length > 0);
                priorChapters.push(...withProse.slice(-count).map((ch) => ({ chapterNum: ch.chapterNum, title: ch.title, body: ch.body })));
                const wanted = Math.min(count, earlier.length);
                if (priorChapters.length < wanted) {
                    warnings.push(`draft: asked for ${count} prior chapter(s) before chapter ${targetNum}, but only ${priorChapters.length} have prose yet.`);
                }
            }
        }
    }
    if (errors.length)
        return { errors, warnings };
    return {
        input: { handoff, ...(writingGuideContent ? { writingGuideContent } : {}), priorChapters },
        errors,
        warnings,
    };
}
/**
 * Drafts a scene's prose from a composed handoff, without a scene directory:
 * the library and MCP route to the blind narrator drafter. Writes nothing.
 */
export async function draftScene(input, options) {
    const u = open(input);
    const settings = resolveDrafterSettings(u.config, {
        model: options.model,
        effort: options.effort,
        priorChapters: options.priorChapters,
    });
    const prepared = prepareDraftInput(u, options.handoff, { story: options.story, priorChapters: settings.priorChapters });
    const { errors, warnings } = prepared;
    if (!prepared.input)
        return { ok: false, errors, warnings };
    let client;
    try {
        client = options.client ?? createWriterClient(settings.apiKeyEnv);
    }
    catch {
        // createWriterClient's message names the move writer's setting; this is the drafter's.
        return {
            ok: false,
            errors: [...errors, `draft: no drafter key: set ${settings.apiKeyEnv} (probabilistic.drafter.apiKeyEnv).`],
            warnings,
        };
    }
    if (options.estimate) {
        const estimate = await estimateDraft(client, prepared.input, settings);
        return { ok: true, errors, warnings, estimate };
    }
    const res = await draftSceneProse(client, prepared.input, settings, collectConstraintRules(u.config));
    if (!res.ok || !res.draft) {
        return { ok: false, errors: [...errors, res.error ?? 'draft: the drafter failed.'], warnings, model: res.model, usage: res.usage };
    }
    return { ok: true, errors, warnings, draft: res.draft, model: res.model, usage: res.usage };
}
