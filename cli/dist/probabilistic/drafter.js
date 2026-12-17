import { renderNarratorBundleMarkdown } from './compose.js';
import { isConstraintActive } from './brief.js';
import { PRICES_CHECKED, priceFor, } from './writer.js';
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
