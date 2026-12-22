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
import type { Config } from '../config.js';
import { resolveStory } from '../stories.js';
import { openInput as open, type UniverseInput } from '../universe.js';
import {
  SceneScriptSchema,
  type NarratorHandoffBundle,
  type ScriptLine,
  type SecretConstraintRule,
} from './schemas.js';
import { renderNarratorBundleMarkdown } from './compose.js';
import { collectConstraintRules, isConstraintActive } from './brief.js';
import {
  PRICES_CHECKED,
  createWriterClient,
  priceFor,
  type WriterClient,
  type WriterEffort,
  type WriterUsage,
} from './writer.js';

/**
 * Output tokens an estimate assumes for a scene draft: ~2,000–2,500 words of
 * prose plus thinking.
 */
export const ESTIMATED_DRAFT_OUTPUT_TOKENS = 3500;

export interface DrafterSettings {
  model: string;
  effort: WriterEffort;
  maxTokens: number;
  fallbacks: boolean;
  apiKeyEnv: string;
  priorChapters: number;
}

export interface PriorChapterProse {
  chapterNum: number | string;
  title: string;
  body: string;
}

export interface DraftInput {
  handoff: NarratorHandoffBundle;
  /** Full writing guide text (loaded even when `handoff.md` used `writingGuideMode: path`). */
  writingGuideContent?: string;
  /** Prose bodies of prior chapter(s) in the same book, oldest first. */
  priorChapters?: PriorChapterProse[];
}

export interface DraftProseResult {
  ok: boolean;
  error?: string;
  draft?: string;
  /** The model that answered: differs from the request after a refusal fallback. */
  model?: string;
  usage?: WriterUsage;
  /** Active held-secret matches found in the drafted prose. */
  secretHits?: string[];
}

export interface DraftEstimate {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cost?: number;
  batchCost?: number;
  pricesChecked: string;
}

/**
 * The Anthropic client for the drafter. `createWriterClient` names the move
 * writer's setting when the key is missing, which sent an author who had set
 * the drafter's own `apiKeyEnv` to fix the wrong one.
 */
export function createDrafterClient(apiKeyEnv: string): WriterClient {
  if (!process.env[apiKeyEnv]) {
    throw new Error(`No drafter key: set ${apiKeyEnv} (probabilistic.drafter.apiKeyEnv), or write draft.md by hand.`);
  }
  return createWriterClient(apiKeyEnv);
}

export function resolveDrafterSettings(
  config: Config,
  override: { model?: string; effort?: WriterEffort; priorChapters?: number } = {}
): DrafterSettings {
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

export type DraftFormat = 'prose' | 'script';

export interface ScriptSpeaker {
  id: string;
  name: string;
}

export interface DraftScriptOptions {
  speakers?: ScriptSpeaker[];
  strictSpeakers?: boolean;
  extraInstructions?: string;
}

export interface DraftScriptResult {
  ok: boolean;
  error?: string;
  title?: string;
  lines?: ScriptLine[];
  transcript?: string;
  /** The model that answered: differs from the request after a refusal fallback. */
  model?: string;
  usage?: WriterUsage;
  /** Active held-secret matches found in the drafted script. */
  secretHits?: string[];
}

export const SCRIPT_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          speaker: { type: 'string' },
          text: { type: 'string' },
          direction: { type: 'string' },
          spoken: { type: 'boolean' },
          pauseAfterMs: { type: 'integer' },
          paragraph: { type: 'integer' },
        },
        required: ['speaker', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['lines'],
  additionalProperties: false,
} as const;

function renderHandoffContext(input: DraftInput): string[] {
  const out: string[] = [];
  // Strip embedded writingGuide from the handoff render if we attach it cleanly
  // in its own section below, so we never send the guide twice.
  const guideText = input.writingGuideContent?.trim() || input.handoff.writingGuide?.content?.trim();
  const handoffWithoutGuide: NarratorHandoffBundle = {
    ...input.handoff,
    writingGuide: undefined,
  };
  out.push(renderNarratorBundleMarkdown(handoffWithoutGuide).trim(), '');

  if (guideText) {
    const label = input.handoff.writingGuide?.path ? ` (\`${input.handoff.writingGuide.path}\`)` : '';
    out.push(`## Writing Guide${label}`, '', guideText, '');
  }

  if (input.priorChapters?.length) {
    out.push(
      '## Prior Chapter Prose (For Cadence & Continuity Only)',
      '',
      '_Continue naturally in this prose voice and rhythm. Do not recap what already happened unless a character brings it up._',
      ''
    );
    for (const ch of input.priorChapters) {
      out.push(`### Chapter ${ch.chapterNum}${ch.title ? ` — ${ch.title}` : ''}`, '', ch.body.trim(), '');
    }
  }
  return out;
}

/**
 * Renders the single user message sent to the blind narrator drafter:
 * the POV-locked handoff, the writing guide, and any prior chapter prose
 * for cadence/continuity.
 */
export function renderDraftPrompt(input: DraftInput): string {
  const out: string[] = [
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
    ...renderHandoffContext(input),
  ];

  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

/** Formats a speaker-tagged script as readable markdown for `draft.md`. */
export function renderScriptTranscript(lines: ScriptLine[], speakers?: ScriptSpeaker[]): string {
  const names = new Map<string, string>();
  names.set('narrator', 'Narrator');
  for (const s of speakers ?? []) {
    names.set(s.id, s.name);
    names.set(s.id.toLowerCase(), s.name);
  }
  const out: string[] = [];
  for (const line of lines) {
    if (line.spoken === false) {
      const trimmed = line.text.trim();
      out.push(/^(-{3,}|\*{3,}|(?:\*\s+){2,}\*)$/.test(trimmed) ? '---' : `*${trimmed}*`);
      continue;
    }
    const label = names.get(line.speaker) ?? names.get(line.speaker.toLowerCase()) ?? line.speaker;
    const dir = line.direction?.trim() ? ` [${line.direction.trim()}]` : '';
    out.push(`**${label}:**${dir} ${line.text.trim()}`);
  }
  return out.join('\n\n') + '\n';
}

/**
 * Renders the single user message sent to the blind narrator drafter when
 * producing a speaker-tagged audio/podcast script instead of prose.
 */
export function renderScriptDraftPrompt(input: DraftInput, options: DraftScriptOptions = {}): string {
  const speakerGuide = options.speakers?.length
    ? options.speakers.map((s) => `- \`${s.id}\` — ${s.name}`).join('\n')
    : '- Use `"narrator"` for narration and each character\'s canonical name or slug for dialogue.';

  const out: string[] = [
    '# Scene Script Draft Request',
    '',
    'Draft a speaker-tagged multi-voice script as structured JSON matching the output schema, based strictly on the Narrator Handoff Bundle below.',
    '',
    '## Speakers',
    '',
    '- `narrator` — Narrator',
    speakerGuide,
    '',
    '## Rules',
    '',
    '- Output structured JSON only (`title` optional, `lines` non-empty array of script lines).',
    '- Every spoken line uses `"speaker": "narrator"` for narration/description or one of the character speaker IDs above for spoken dialogue.',
    '- Keep dialogue clean (no quotation marks around spoken dialogue text, no speaker prefixes inside `text`).',
    '- Use optional `direction` for brief vocal delivery notes (e.g. "quietly", "dryly", "out of breath").',
    '- Use `spoken: false` with `"text": "---"` for scene breaks or headings (emitted as silence rather than TTS).',
    '- Honor the third-person-limited POV lock: render interiority ONLY for the POV character (via narrator lines).',
    '- Weave each character\'s sampled move and physical tell into natural, living dialogue and concise narrator lines rather than splicing verbatim blocks.',
    '- Never invent or reveal secrets or future plot beats that are not in the handoff or prior chapter prose.',
    ...(options.extraInstructions?.trim() ? ['', '## Additional Instructions', '', options.extraInstructions.trim()] : []),
    '',
    ...renderHandoffContext(input),
  ];

  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Checks drafted prose deterministically against active `heldSecrets` / `doNotReveal` rules.
 */
export function checkDraftSecrets(
  draftText: string,
  target: { book?: string; chapter?: number | string; asOf?: string },
  rules: SecretConstraintRule[]
): string[] {
  if (!rules.length) return [];
  const active =
    target.book && target.chapter !== undefined && target.asOf
      ? rules.filter((r) => isConstraintActive(r, { book: target.book!, chapter: target.chapter!, asOf: target.asOf! }))
      : rules;

  const hits: string[] = [];
  for (const rule of active) {
    let matched = false;
    for (const term of rule.terms ?? []) {
      if (!term.trim()) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(term.trim())}(?![\\p{L}\\p{N}_])`, 'iu');
      if (re.test(draftText)) {
        hits.push(`[${rule.id}] matched held term "${term}" (${rule.description})`);
        matched = true;
        break;
      }
    }
    if (!matched) {
      for (const pat of rule.patterns ?? []) {
        if (!pat) continue;
        try {
          const re = new RegExp(pat, 'iu');
          if (re.test(draftText)) {
            hits.push(`[${rule.id}] matched held pattern /${pat}/ (${rule.description})`);
            break;
          }
        } catch {
          hits.push(`[${rule.id}] invalid constraint regex /${pat}/ (failed closed)`);
          break;
        }
      }
    }
  }
  return hits;
}

function draftRequestBody(prompt: string, settings: DrafterSettings): Record<string, unknown> {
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
export async function draftSceneProse(
  client: WriterClient,
  input: DraftInput,
  settings: DrafterSettings,
  rules: SecretConstraintRule[]
): Promise<DraftProseResult> {
  const prompt = renderDraftPrompt(input);
  let response: any;
  try {
    response = await client.beta.messages.create(draftRequestBody(prompt, settings));
  } catch (e: any) {
    return { ok: false, error: `draft: the drafter call failed: ${e?.message ?? String(e)}` };
  }

  const model: string = response?.model ?? settings.model;
  const usage: WriterUsage = {
    inputTokens: response?.usage?.input_tokens ?? 0,
    outputTokens: response?.usage?.output_tokens ?? 0,
  };
  const cost = priceFor(model, usage.inputTokens, usage.outputTokens);
  if (cost !== undefined) usage.cost = cost;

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
    .filter((b: any) => b?.type === 'text')
    .map((b: any) => b.text)
    .join('')
    .trim();

  if (!draft) {
    return { ok: false, model, usage, error: 'draft: the drafter returned empty prose.' };
  }

  const secretHits = checkDraftSecrets(
    draft,
    { book: input.handoff.book, chapter: input.handoff.chapter, asOf: input.handoff.asOf },
    rules
  );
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
export async function estimateDraft(
  client: WriterClient,
  input: DraftInput,
  settings: DrafterSettings
): Promise<DraftEstimate> {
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

function scriptRequestBody(prompt: string, settings: DrafterSettings): Record<string, unknown> {
  return {
    model: settings.model,
    max_tokens: settings.maxTokens,
    ...(settings.fallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    output_config: {
      effort: settings.effort,
      format: { type: 'json_schema', schema: SCRIPT_OUTPUT_SCHEMA },
    },
    messages: [{ role: 'user', content: prompt }],
  };
}

/**
 * Drafts a speaker-tagged multi-voice script via the Anthropic API. Fails closed
 * on API error, refusal, `max_tokens`, invalid JSON/schema, unknown speakers
 * (when `strictSpeakers` is set), or active held-secret leaks.
 */
export async function draftSceneScript(
  client: WriterClient,
  input: DraftInput,
  settings: DrafterSettings,
  rules: SecretConstraintRule[],
  options: DraftScriptOptions = {}
): Promise<DraftScriptResult> {
  const prompt = renderScriptDraftPrompt(input, options);
  let response: any;
  try {
    response = await client.beta.messages.create(scriptRequestBody(prompt, settings));
  } catch (e: any) {
    return { ok: false, error: `draft: the script drafter call failed: ${e?.message ?? String(e)}` };
  }

  const model: string = response?.model ?? settings.model;
  const usage: WriterUsage = {
    inputTokens: response?.usage?.input_tokens ?? 0,
    outputTokens: response?.usage?.output_tokens ?? 0,
  };
  const cost = priceFor(model, usage.inputTokens, usage.outputTokens);
  if (cost !== undefined) usage.cost = cost;

  if (response?.stop_reason === 'refusal') {
    const category = response?.stop_details?.category;
    return { ok: false, model, usage, error: `draft: the script drafter refused${category ? ` (${category})` : ''}.` };
  }
  if (response?.stop_reason === 'max_tokens') {
    return {
      ok: false,
      model,
      usage,
      error: `draft: the script drafter hit max_tokens (${settings.maxTokens}) before finishing. Raise probabilistic.drafter.maxTokens.`,
    };
  }

  const rawText = (response?.content ?? [])
    .filter((b: any) => b?.type === 'text')
    .map((b: any) => b.text)
    .join('')
    .trim();

  if (!rawText) {
    return { ok: false, model, usage, error: 'draft: the script drafter returned empty output.' };
  }

  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    return { ok: false, model, usage, error: 'draft: the script drafter reply was not JSON.' };
  }

  const parsed = SceneScriptSchema.safeParse(json);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'script'}: ${i.message}`).join('; ');
    return { ok: false, model, usage, error: `draft: the script drafter returned invalid script JSON: ${why}` };
  }

  const { title, lines } = parsed.data;
  const transcript = renderScriptTranscript(lines, options.speakers);

  if (options.strictSpeakers && options.speakers?.length) {
    const allowed = new Set(['narrator', ...options.speakers.map((s) => s.id)]);
    const unknown = [...new Set(lines.filter((l) => l.spoken !== false && !allowed.has(l.speaker)).map((l) => l.speaker))];
    if (unknown.length > 0) {
      return {
        ok: false,
        title,
        lines,
        transcript,
        model,
        usage,
        error: `draft: script used unknown speaker(s): ${unknown.join(', ')}. Allowed: ${[...allowed].join(', ')}.`,
      };
    }
  }

  const combinedText = [title, ...lines.map((l) => l.text)].filter(Boolean).join('\n');
  const secretHits = checkDraftSecrets(
    combinedText,
    { book: input.handoff.book, chapter: input.handoff.chapter, asOf: input.handoff.asOf },
    rules
  );
  if (secretHits.length > 0) {
    return {
      ok: false,
      title,
      lines,
      transcript,
      model,
      usage,
      secretHits,
      error: `draft: drafted script matched active held-secret rule(s): ${secretHits.join('; ')}`,
    };
  }

  return { ok: true, title, lines, transcript, model, usage, secretHits: [] };
}

/** Counts input tokens for the script draft prompt and estimates cost. Makes no generation call. */
export async function estimateDraftScript(
  client: WriterClient,
  input: DraftInput,
  settings: DrafterSettings,
  options: DraftScriptOptions = {}
): Promise<DraftEstimate> {
  const body = scriptRequestBody(renderScriptDraftPrompt(input, options), settings);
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

export function renderDraftEstimateMarkdown(est: DraftEstimate): string {
  const money = (n?: number) => (n === undefined ? 'unpriced' : `$${n.toFixed(4)}`);
  return [
    '| Stage | Model | Input tokens | Output tokens (assumed) | Cost |',
    '|---|---|---:|---:|---:|',
    `| draft | \`${est.model}\` | ${est.inputTokens} | ${est.outputTokens} | ${money(est.cost)} |`,
    '',
    `Batch API: ${money(est.batchCost)}. Output assumes ${ESTIMATED_DRAFT_OUTPUT_TOKENS} tokens for the scene draft, thinking included. Prices checked ${est.pricesChecked}.`,
  ].join('\n') + '\n';
}

export interface PrepareDraftOptions {
  /** Story directory (substring) or book key the prior chapters come from; defaults to `handoff.book`. */
  story?: string;
  /** Chapter being drafted; defaults to `handoff.chapter`. */
  chapter?: number | string;
  /** Prior chapters to send. */
  priorChapters: number;
}

export interface PrepareDraftResult {
  input?: DraftInput;
  errors: string[];
  warnings: string[];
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
export function prepareDraftInput(
  input: UniverseInput,
  handoff: NarratorHandoffBundle,
  options: PrepareDraftOptions
): PrepareDraftResult {
  const u = open(input);
  const errors: string[] = [];
  const warnings: string[] = [];

  let writingGuideContent = handoff.writingGuide?.content;
  if (!writingGuideContent?.trim() && handoff.writingGuide?.path) {
    const abs = path.resolve(u.root, handoff.writingGuide.path);
    if (u.engine.ufs.exists(abs)) {
      writingGuideContent = u.engine.ufs.readFile(abs).trim();
    } else {
      errors.push(`draft: the handoff names the writing guide ${handoff.writingGuide.path}, but it can't be read.`);
    }
  }

  const priorChapters: PriorChapterProse[] = [];
  const count = options.priorChapters;
  if (count > 0) {
    const storyName = options.story ?? handoff.book;
    const chapterRaw = options.chapter ?? handoff.chapter;
    const targetNum = typeof chapterRaw === 'number' ? chapterRaw : Number(String(chapterRaw ?? '').trim());
    if (!storyName) {
      errors.push('draft: prior chapters were asked for, but no story or book is given. Set the story, or set priorChapters to 0.');
    } else if (chapterRaw === undefined || String(chapterRaw).trim() === '' || !Number.isFinite(targetNum)) {
      errors.push(`draft: prior chapters were asked for, but chapter '${chapterRaw ?? ''}' isn't a number. Set priorChapters to 0 to draft without them.`);
    } else {
      const matched = resolveStory(u.engine, storyName);
      if ('error' in matched) {
        errors.push(`draft: ${matched.error} Its prior chapters can't be sent; fix the story, or set priorChapters to 0.`);
      } else {
        const earlier = u.engine
          .loadChapters(matched.dir)
          .filter((ch) => typeof ch.chapterNum === 'number' && ch.chapterNum < targetNum)
          .sort((a, b) => Number(a.chapterNum) - Number(b.chapterNum));
        const withProse = earlier.filter((ch) => ch.body.trim().length > 0);
        priorChapters.push(
          ...withProse.slice(-count).map((ch) => ({ chapterNum: ch.chapterNum, title: ch.title, body: ch.body }))
        );
        const wanted = Math.min(count, earlier.length);
        if (priorChapters.length < wanted) {
          warnings.push(
            `draft: asked for ${count} prior chapter(s) before chapter ${targetNum}, but only ${priorChapters.length} have prose yet.`
          );
        }
      }
    }
  }

  if (errors.length) return { errors, warnings };
  return {
    input: { handoff, ...(writingGuideContent ? { writingGuideContent } : {}), priorChapters },
    errors,
    warnings,
  };
}

export interface DraftSceneOptions {
  /** The composed handoff, as `composeNarrator` or a scene's `handoff.json` gives it. */
  handoff: NarratorHandoffBundle;
  /** Story the prior chapters come from; defaults to `handoff.book`. */
  story?: string;
  /** Overrides `probabilistic.drafter` for this call. */
  model?: string;
  effort?: WriterEffort;
  priorChapters?: number;
  /** Output format: `prose` (default) or `script` (speaker-tagged lines). */
  format?: DraftFormat;
  /** Character speaker definitions when `format` is `script`. */
  speakers?: ScriptSpeaker[];
  /** Reject unknown spoken speaker ids when `format` is `script`. */
  strictSpeakers?: boolean;
  /** Count tokens and price the draft; generate nothing. */
  estimate?: boolean;
  /** The Anthropic client; defaults to one keyed by `probabilistic.drafter.apiKeyEnv`. */
  client?: WriterClient;
}

export interface DraftSceneResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  draft?: string;
  script?: ScriptLine[];
  title?: string;
  model?: string;
  usage?: WriterUsage;
  estimate?: DraftEstimate;
}

/**
 * Drafts a scene's prose (or speaker-tagged script) from a composed handoff,
 * without a scene directory: the library and MCP route to the blind narrator
 * drafter. Writes nothing.
 */
export async function draftScene(input: UniverseInput, options: DraftSceneOptions): Promise<DraftSceneResult> {
  const u = open(input);
  const settings = resolveDrafterSettings(u.config, {
    model: options.model,
    effort: options.effort,
    priorChapters: options.priorChapters,
  });
  const prepared = prepareDraftInput(u, options.handoff, { story: options.story, priorChapters: settings.priorChapters });
  const { errors, warnings } = prepared;
  if (!prepared.input) return { ok: false, errors, warnings };

  let client: WriterClient;
  try {
    client = options.client ?? createDrafterClient(settings.apiKeyEnv);
  } catch (e: any) {
    return { ok: false, errors: [...errors, `draft: ${e.message}`], warnings };
  }

  const format = options.format ?? 'prose';
  const scriptOpts: DraftScriptOptions = {
    ...(options.speakers ? { speakers: options.speakers } : {}),
    ...(options.strictSpeakers !== undefined ? { strictSpeakers: options.strictSpeakers } : {}),
  };

  if (options.estimate) {
    const estimate =
      format === 'script'
        ? await estimateDraftScript(client, prepared.input, settings, scriptOpts)
        : await estimateDraft(client, prepared.input, settings);
    return { ok: true, errors, warnings, estimate };
  }

  if (format === 'script') {
    const res = await draftSceneScript(client, prepared.input, settings, collectConstraintRules(u.config), scriptOpts);
    if (!res.ok || !res.lines || !res.transcript) {
      return { ok: false, errors: [...errors, res.error ?? 'draft: the script drafter failed.'], warnings, model: res.model, usage: res.usage };
    }
    return {
      ok: true,
      errors,
      warnings,
      draft: res.transcript,
      script: res.lines,
      ...(res.title ? { title: res.title } : {}),
      model: res.model,
      usage: res.usage,
    };
  }

  const res = await draftSceneProse(client, prepared.input, settings, collectConstraintRules(u.config));
  if (!res.ok || !res.draft) {
    return { ok: false, errors: [...errors, res.error ?? 'draft: the drafter failed.'], warnings, model: res.model, usage: res.usage };
  }
  return { ok: true, errors, warnings, draft: res.draft, model: res.model, usage: res.usage };
}
