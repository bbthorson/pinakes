/**
 * Scene-Mode 3-Move Character Brief bundle builder and pre-sampling
 * hard constraint mask (`doNotReveal` / clue-timing filter).
 *
 * Firewall rule enforced in code: every character receives ONLY their own
 * `buildContext(..., { fullState: false })` plus the immediate scene setup.
 * Never `--full-state`, never `interiority/`, never other characters' private
 * state, never future chapters.
 */
import type { Config } from '../config.js';
import type { Registry } from '../registry/entities.js';
import type { LinterEngine } from '../linter/engine.js';
import { buildContext, renderMarkdown, type ContextBundle } from '../context/bundle.js';
import { compareBookChapter } from '../compiler/first-appearances.js';
import type {
  BriefRouteDecision,
  CharacterBrief,
  CharacterMove,
  MoveId,
  MoveMaskResult,
  SecretConstraintRule,
} from './schemas.js';

export interface SceneBriefRequest {
  story: string;
  book: string;
  chapter: number | string;
  asOf: string;
  characters: string[];
  sceneSetup: string;
  beatType?: string;
}

export interface CharacterBriefPromptBundle {
  character: { id: string; displayName: string };
  asOf: string;
  book: string;
  chapter: number | string;
  beatType?: string;
  /** Recommended model / reasoningEffort from `probabilistic.briefRouting`. */
  route: BriefRouteDecision;
  /** Strictly Scene-Mode (`fullState: false`), looking backward only. */
  context: ContextBundle;
  contextMarkdown: string;
  sceneSetup: string;
  /** The 3-move JSON contract instructions for the character model. */
  briefContract: string;
}

export interface BuildSceneBriefsResult {
  bundles: CharacterBriefPromptBundle[];
  errors: string[];
}

function matchesFilter(value: string | undefined, expected: string | string[] | undefined): boolean {
  if (expected === undefined) return true;
  if (!value) return false;
  const list = Array.isArray(expected) ? expected : [expected];
  const low = value.trim().toLowerCase();
  return list.some((e) => e.trim().toLowerCase() === low);
}

/**
 * Resolves the recommended model and reasoning effort for generating a
 * character's 3-Move Brief based on `probabilistic.briefRouting` rules
 * (affect attractor basin, beat type, main vs. guest scope, or character).
 */
export function resolveBriefRoute(
  config: Config,
  input: {
    characterId: string;
    characterName: string;
    basin?: string;
    beatType?: string;
    scope: 'main' | 'guest';
  }
): BriefRouteDecision {
  const routing = config.probabilistic.briefRouting;
  const baseModel = routing.default.model;
  const baseEffort = routing.default.reasoningEffort;

  for (let i = 0; i < routing.rules.length; i++) {
    const rule = routing.rules[i];
    const w = rule.when;
    const basinOk = matchesFilter(input.basin, w.basin);
    const beatOk = matchesFilter(input.beatType, w.beatType);
    const scopeOk = w.scope === undefined || w.scope === input.scope;
    const charOk =
      w.character === undefined ||
      matchesFilter(input.characterId, w.character) ||
      matchesFilter(input.characterName, w.character);

    if (basinOk && beatOk && scopeOk && charOk) {
      const label = rule.name ?? `rule[${i}]`;
      return {
        model: rule.model ?? baseModel,
        reasoningEffort: rule.reasoningEffort ?? baseEffort,
        matchedRule: label,
        reason: `Matched briefRouting rule '${label}' (basin=${input.basin ?? 'none'}, beatType=${input.beatType ?? 'none'}, scope=${input.scope})`,
      };
    }
  }

  return {
    model: baseModel,
    reasoningEffort: baseEffort,
    reason:
      baseModel || baseEffort
        ? 'Used probabilistic.briefRouting.default'
        : 'No briefRouting rules configured',
  };
}

export const THREE_MOVE_BRIEF_CONTRACT = [
  'Produce a JSON object matching the 3-Move Character Brief schema:',
  '{',
  '  "character": "<character name or id>",',
  '  "asOf": "<YYYY-MM-DD>",',
  '  "book": "<book key>",',
  '  "chapter": <chapter number>,',
  '  "moves": [',
  '    { "id": "A", "tactic": "characteristic move", "notice": "...", "say": "...", "holdBack": "...", "physicalTell": "..." },',
  '    { "id": "B", "tactic": "secondary contradiction-engine side", "notice": "...", "say": "...", "holdBack": "...", "physicalTell": "..." },',
  '    { "id": "C", "tactic": "guarded or lateral angle", "notice": "...", "say": "...", "holdBack": "...", "physicalTell": "..." }',
  '  ]',
  '}',
  'Stay strictly inside what this character knows as of the date above. Never invent or anticipate future plot beats.',
].join('\n');

/**
 * Contract for the blind move writer (`pinakes moves` / `pinakes scene`),
 * matching `MOVES_OUTPUT_SCHEMA`: only the `moves` array, since character,
 * date, book and chapter come from the bundle and cannot be invented.
 */
export const MOVES_ONLY_BRIEF_CONTRACT = [
  'Produce a JSON object with a single "moves" array of three moves:',
  '{',
  '  "moves": [',
  '    { "id": "A", "tactic": "characteristic move", "notice": "...", "say": "...", "holdBack": "...", "physicalTell": "..." },',
  '    { "id": "B", "tactic": "secondary contradiction-engine side", "notice": "...", "say": "...", "holdBack": "...", "physicalTell": "..." },',
  '    { "id": "C", "tactic": "guarded or lateral angle", "notice": "...", "say": "...", "holdBack": "...", "physicalTell": "..." }',
  '  ]',
  '}',
  'Stay strictly inside what this character knows as of the date above. Never invent or anticipate future plot beats.',
].join('\n');

export function buildSceneBriefBundles(
  root: string,
  config: Config,
  registry: Registry,
  engine: LinterEngine,
  records: any[],
  req: SceneBriefRequest
): BuildSceneBriefsResult {
  const bundles: CharacterBriefPromptBundle[] = [];
  const errors: string[] = [];

  for (const name of req.characters) {
    // Hardcoded `fullState: false`: Scene-Mode firewall enforced in code.
    const res = buildContext(root, config, registry, engine, records, name, req.asOf, {
      fullState: false,
      story: req.story,
      registryFallback: true,
      chapter: req.chapter,
    });
    if (!res.bundle) {
      errors.push(...res.errors);
      continue;
    }
    const route = resolveBriefRoute(config, {
      characterId: res.bundle.character.id,
      characterName: res.bundle.character.displayName,
      basin: res.bundle.affect?.state?.attractorBasin,
      beatType: req.beatType,
      scope: res.bundle.long.sourceScope === 'series' ? 'main' : 'guest',
    });
    bundles.push({
      character: res.bundle.character,
      asOf: req.asOf,
      book: req.book,
      chapter: req.chapter,
      ...(req.beatType ? { beatType: req.beatType } : {}),
      route,
      context: res.bundle,
      contextMarkdown: renderMarkdown(res.bundle),
      sceneSetup: req.sceneSetup,
      briefContract: THREE_MOVE_BRIEF_CONTRACT,
    });
  }

  return { bundles, errors };
}

export function renderCharacterBriefPrompt(bundle: CharacterBriefPromptBundle): string {
  const routeBits = [
    bundle.route.model ? `Model: \`${bundle.route.model}\`` : null,
    bundle.route.reasoningEffort ? `Reasoning: \`${bundle.route.reasoningEffort}\`` : null,
    bundle.route.matchedRule ? `Rule: \`${bundle.route.matchedRule}\`` : null,
  ].filter(Boolean);

  return [
    `# Scene-Mode Brief Input — ${bundle.character.displayName}`,
    '',
    `Book: \`${bundle.book}\` | Chapter: \`${bundle.chapter}\` | Date: \`${bundle.asOf}\`${bundle.beatType ? ` | Beat: \`${bundle.beatType}\`` : ''}`,
    ...(routeBits.length ? [`Routing: ${routeBits.join(' | ')}`] : []),
    '',
    '## Scene Setup',
    '',
    bundle.sceneSetup.trim() || '_No scene setup provided._',
    '',
    '## Character Context (Scene-Mode Firewall: Backward-Only, No Author State)',
    '',
    bundle.contextMarkdown.trim(),
    '',
    '## Required Output Contract (3-Move Character Brief)',
    '',
    '```text',
    bundle.briefContract,
    '```',
    '',
  ].join('\n');
}

/** Renders the prompt sent to the blind move writer (`MOVES_ONLY_BRIEF_CONTRACT`). */
export function renderWriterBriefPrompt(bundle: CharacterBriefPromptBundle): string {
  return renderCharacterBriefPrompt({ ...bundle, briefContract: MOVES_ONLY_BRIEF_CONTRACT });
}

/**
 * Whether a `doNotReveal` / `heldSecret` rule is still active (held) at
 * `(book, chapter, asOf)`. Fails closed: if `holdUntil` is omitted, the rule
 * is always active.
 */
export function isConstraintActive(
  rule: SecretConstraintRule,
  target: { book: string; chapter: number | string; asOf: string }
): boolean {
  const h = rule.holdUntil;
  if (!h) return true;
  if (h.date && target.asOf < h.date) return true;
  if (h.book && h.chapter !== undefined) {
    return compareBookChapter({ book: target.book, chapter: target.chapter }, { book: h.book, chapter: h.chapter }) < 0;
  }
  if (h.chapter !== undefined) {
    const chNum = typeof target.chapter === 'number' ? target.chapter : Number(target.chapter);
    if (Number.isFinite(chNum)) return chNum < h.chapter;
    return true;
  }
  if (h.book) {
    return compareBookChapter({ book: target.book, chapter: 1 }, { book: h.book, chapter: 1 }) < 0;
  }
  return false;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Evaluates active `doNotReveal` / `heldSecrets` rules deterministically
 * against a single character move (used for both 3-Move briefs and locked moves).
 */
export function evaluateMoveMask(
  move: CharacterMove,
  target: { book: string; chapter: number | string; asOf: string },
  rules: SecretConstraintRule[]
): MoveMaskResult {
  const active = rules.filter((r) => isConstraintActive(r, target));
  const reasons: string[] = [];

  for (const rule of active) {
    const fields = rule.checkFields?.length ? rule.checkFields : (['say', 'tactic', 'physicalTell'] as const);
    const haystack = fields.map((f) => move[f] ?? '').join('\n');

    let matched = false;
    for (const term of rule.terms ?? []) {
      if (!term.trim()) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(term.trim())}(?![\\p{L}\\p{N}_])`, 'iu');
      if (re.test(haystack)) {
        reasons.push(`[${rule.id}] matched held term "${term}" (${rule.description})`);
        matched = true;
        break;
      }
    }
    if (!matched) {
      for (const pat of rule.patterns ?? []) {
        if (!pat) continue;
        try {
          const re = new RegExp(pat, 'iu');
          if (re.test(haystack)) {
            reasons.push(`[${rule.id}] matched held pattern /${pat}/ (${rule.description})`);
            break;
          }
        } catch {
          // Fail closed on invalid regex in a constraint rule.
          reasons.push(`[${rule.id}] invalid constraint regex /${pat}/ (failed closed)`);
          break;
        }
      }
    }
  }

  return { moveId: move.id, masked: reasons.length > 0, reasons };
}

/**
 * Evaluates active `doNotReveal` / `heldSecrets` rules deterministically
 * against each move in a 3-Move Character Brief before sampling.
 */
export function evaluateDeterministicMask(
  brief: CharacterBrief,
  rules: SecretConstraintRule[]
): Record<MoveId, MoveMaskResult> {
  const target = { book: brief.book, chapter: brief.chapter, asOf: brief.asOf };
  const out: Record<MoveId, MoveMaskResult> = {
    A: { moveId: 'A', masked: false, reasons: [] },
    B: { moveId: 'B', masked: false, reasons: [] },
    C: { moveId: 'C', masked: false, reasons: [] },
  };

  for (const move of brief.moves) {
    out[move.id] = evaluateMoveMask(move, target, rules);
  }

  return out;
}

/** Combines `heldSecrets` and `doNotReveal` from `config.probabilistic` with any caller overrides. */
export function collectConstraintRules(
  config: Config,
  extra: SecretConstraintRule[] = []
): SecretConstraintRule[] {
  return [...config.probabilistic.heldSecrets, ...config.probabilistic.doNotReveal, ...extra];
}

export function findMove(brief: CharacterBrief, id: MoveId): CharacterMove {
  const found = brief.moves.find((m) => m.id === id);
  if (!found) throw new Error(`Move '${id}' not found in brief for ${brief.character}`);
  return found;
}
