/**
 * Single Narrator Pen Handoff Bundle (`pinakes compose`).
 *
 * Enforces third-person-limited POV structurally in code:
 * - The POV character receives their full winning move (`tactic`, `notice`,
 *   `say`, `holdBack`, `physicalTell`).
 * - Every non-POV character has `notice`, `holdBack`, and `tactic` stripped
 *   before serialization so the Narrator sees ONLY their observable surface
 *   (`say` + `physicalTell`).
 * - A `remote` non-POV character (in a group chat, on the phone) also loses
 *   `physicalTell`: the POV character can't see them, only what they send.
 */
import path from 'path';
import { nodeFS, type UniverseFS } from '../fs.js';
import type {
  CharacterMove,
  NarratorHandoffBundle,
  ObservableCharacterMove,
  PovCharacterMove,
  Presence,
} from './schemas.js';

export interface WinningCharacterMove {
  character: string;
  characterId?: string;
  move: CharacterMove;
  /** Defaults to `in-room`. */
  presence?: Presence;
}

export interface ComposeNarratorOptions {
  book?: string;
  chapter?: number | string;
  asOf?: string;
  povCharacter: string;
  sceneSetup: string;
  /** Narrator-only direction: where the scene should land. Never sent to a character. */
  intent?: string;
  winningMoves: WinningCharacterMove[];
  writingGuidePath?: string;
  /** `embed` (default) inlines the guide file; `path` writes a pointer instead. */
  writingGuideMode?: 'embed' | 'path';
  projectRoot?: string;
  extraGuidance?: string[];
  ufs?: UniverseFS;
}

export const DEFAULT_NARRATOR_GUIDANCE: readonly string[] = [
  'Third-person-limited POV lock: render interiority (`notice`, `holdBack`) ONLY for the POV character. Non-POV characters are represented strictly by observable speech (`say`) and physical tells (`physicalTell`); never head-hop into their private thoughts or unspoken motives.',
  'Avoid brief-to-dialogue seams: treat each character\'s sampled `say` and `physicalTell` as beat anchors to weave into natural, interrupting conversational rhythm—adjust turn-order phrasing where needed and vary overlapping physical gestures across characters rather than splicing verbatim blocks.',
  'Respect the observable surface: convey non-POV hesitation, deflection, or subtext solely through phrasing, timing, and physical tells as perceived by the POV character.',
];

/** Added to the guidance when any non-POV character is remote. */
export const REMOTE_PRESENCE_GUIDANCE =
  'Remote characters are rendered only through what the medium shows: words, timing, typing indicators. They have no physical tell, because the POV character cannot see them.';

/**
 * Distinctive physical-tell motifs that independent blind writers often
 * converge on in the same scene (e.g. tapping the table edge, squaring an
 * object to the table edge). Flagged as warnings so the narrator varies one.
 */
const TELL_MOTIFS: readonly { label: string; pattern: RegExp }[] = [
  { label: 'tapping the table/edge', pattern: /\btap(?:s|ping|ped)?\b[^.!?\n]{0,40}\b(?:table|edge|counter|wood|laminate)\b/i },
  { label: 'squaring/straightening to an edge', pattern: /\b(?:squar(?:es|ing|ed)|straighten(?:s|ing|ed))\b/i },
  { label: 'turning a mug/glass/jar', pattern: /\bturn(?:s|ing|ed)?\b[^.!?\n]{0,30}\b(?:mug|cup|glass|jar)\b/i },
  { label: 'hand in/out of pocket', pattern: /\b(?:pocket)\b/i },
  { label: 'folding/smoothing napkin or paper', pattern: /\b(?:napkin|placemat)\b/i },
];

/**
 * Detects when two or more in-room characters in a scene share the same
 * concrete physical-tell motif so the narrator can vary them in prose.
 */
export function detectOverlappingPhysicalTells(
  pov: PovCharacterMove,
  others: ObservableCharacterMove[]
): string[] {
  const active: { character: string; tell: string }[] = [];
  if (pov.physicalTell.trim()) active.push({ character: pov.character, tell: pov.physicalTell });
  for (const o of others) {
    if (o.presence !== 'remote' && o.physicalTell.trim()) {
      active.push({ character: o.character, tell: o.physicalTell });
    }
  }
  const warnings: string[] = [];
  for (const motif of TELL_MOTIFS) {
    const matched = active.filter((a) => motif.pattern.test(a.tell)).map((a) => a.character);
    if (matched.length >= 2) {
      warnings.push(`Overlapping physical tells (${motif.label}): ${matched.join(', ')}. Vary them in prose.`);
    }
  }
  return warnings;
}

function sameCharacter(a: string, b: string, aId?: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase();
  if (norm(a) === norm(b)) return true;
  if (aId && norm(aId) === norm(b)) return true;
  return false;
}

/**
 * Strips non-observable fields (`notice`, `holdBack`, `tactic`) from a non-POV
 * character's winning move. Returns a fresh object containing strictly
 * `{ character, characterId?, say, physicalTell }`. A `remote` character's
 * `physicalTell` is emptied too, and the entry is marked `presence: 'remote'`.
 */
export function stripToObservableSurface(entry: WinningCharacterMove): ObservableCharacterMove {
  const remote = entry.presence === 'remote';
  return {
    character: entry.character,
    ...(entry.characterId ? { characterId: entry.characterId } : {}),
    say: entry.move.say,
    physicalTell: remote ? '' : entry.move.physicalTell,
    ...(remote ? { presence: 'remote' as const } : {}),
  };
}

export function composeNarratorBundle(options: ComposeNarratorOptions): {
  bundle?: NarratorHandoffBundle;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const ufs = options.ufs ?? nodeFS;
  if (options.winningMoves.length === 0) {
    return { errors: ['No winning character moves provided.'], warnings: [] };
  }

  const povMatches = options.winningMoves.filter((w) =>
    sameCharacter(w.character, options.povCharacter, w.characterId)
  );
  if (povMatches.length === 0) {
    errors.push(`POV character '${options.povCharacter}' was not found among the provided winning moves.`);
    return { errors, warnings: [] };
  }
  if (povMatches.length > 1) {
    errors.push(`Multiple winning moves matched POV character '${options.povCharacter}'.`);
    return { errors, warnings: [] };
  }

  const povEntry = povMatches[0];
  const pov: PovCharacterMove = {
    character: povEntry.character,
    ...(povEntry.characterId ? { characterId: povEntry.characterId } : {}),
    id: povEntry.move.id,
    tactic: povEntry.move.tactic,
    notice: povEntry.move.notice,
    say: povEntry.move.say,
    holdBack: povEntry.move.holdBack,
    physicalTell: povEntry.move.physicalTell,
  };

  const others: ObservableCharacterMove[] = options.winningMoves
    .filter((w) => w !== povEntry)
    .map(stripToObservableSurface);

  const warnings = detectOverlappingPhysicalTells(pov, others);

  let writingGuide: { path: string; content?: string } | undefined;
  if (options.writingGuidePath) {
    const abs = options.projectRoot
      ? path.resolve(options.projectRoot, options.writingGuidePath)
      : path.resolve(options.writingGuidePath);
    if (!ufs.exists(abs)) {
      errors.push(`Writing guide not found at ${options.writingGuidePath}.`);
      return { errors, warnings };
    }
    writingGuide =
      options.writingGuideMode === 'path'
        ? { path: options.writingGuidePath }
        : {
            path: options.writingGuidePath,
            content: ufs.readFile(abs).trim(),
          };
  }

  return {
    errors: [],
    warnings,
    bundle: {
      ...(options.book ? { book: options.book } : {}),
      ...(options.chapter !== undefined ? { chapter: options.chapter } : {}),
      ...(options.asOf ? { asOf: options.asOf } : {}),
      sceneSetup: options.sceneSetup,
      ...(options.intent?.trim() ? { intent: options.intent.trim() } : {}),
      pov,
      others,
      ...(writingGuide ? { writingGuide } : {}),
      narratorGuidance: [
        ...DEFAULT_NARRATOR_GUIDANCE,
        ...(others.some((o) => o.presence === 'remote') ? [REMOTE_PRESENCE_GUIDANCE] : []),
        ...warnings,
        ...(options.extraGuidance ?? []),
      ],
    },
  };
}

export function renderNarratorBundleMarkdown(bundle: NarratorHandoffBundle): string {
  const out: string[] = [];
  const meta = [
    bundle.book ? `Book: \`${bundle.book}\`` : null,
    bundle.chapter !== undefined ? `Chapter: \`${bundle.chapter}\`` : null,
    bundle.asOf ? `Date: \`${bundle.asOf}\`` : null,
    `POV: **${bundle.pov.character}**`,
  ]
    .filter(Boolean)
    .join(' | ');

  out.push('# Single Narrator Pen Handoff Bundle', '', meta, '');
  out.push('## Scene Setup', '', bundle.sceneSetup.trim() || '_No scene setup provided._', '');
  if (bundle.intent) {
    out.push(
      '## Author Intent (Narrator Only)',
      '',
      '_No character was given this. Steer the scene toward it through what they say and do; never put it in their heads._',
      '',
      bundle.intent,
      ''
    );
  }

  out.push(`## POV Character — ${bundle.pov.character} (Full Interiority, Move ${bundle.pov.id})`, '');
  out.push(`- **Tactic:** ${bundle.pov.tactic}`);
  out.push(`- **Notice:** ${bundle.pov.notice}`);
  out.push(`- **Say:** ${bundle.pov.say}`);
  out.push(`- **Hold Back:** ${bundle.pov.holdBack}`);
  out.push(`- **Physical Tell:** ${bundle.pov.physicalTell}`, '');

  out.push('## Non-POV Characters (Observable Surface Only — Interiority Stripped)', '');
  if (bundle.others.length === 0) {
    out.push('_No other characters in this scene._', '');
  } else {
    for (const other of bundle.others) {
      if (other.presence === 'remote') {
        out.push(`### ${other.character} (remote)`, '');
        out.push(`- **Say:** ${other.say}`, '');
      } else {
        out.push(`### ${other.character}`, '');
        out.push(`- **Say:** ${other.say}`);
        out.push(`- **Physical Tell:** ${other.physicalTell}`, '');
      }
    }
  }

  out.push('## Narrator Guidance', '');
  for (const g of bundle.narratorGuidance) out.push(`- ${g}`);
  out.push('');

  if (bundle.writingGuide) {
    if (bundle.writingGuide.content) {
      out.push(`## Writing Guide (\`${bundle.writingGuide.path}\`)`, '', bundle.writingGuide.content, '');
    } else {
      out.push('## Writing Guide', '', `Read \`${bundle.writingGuide.path}\` before drafting.`, '');
    }
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}
