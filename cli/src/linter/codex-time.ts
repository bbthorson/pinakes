/**
 * `codex-relative-time`: clock-relative phrases in the codex text a bundle
 * shows.
 *
 * The long tier is the same text on every date: `pinakes context` cuts the
 * codex by heading, not by time. A line like "three weeks out from the
 * opening" or "lately she's been tired" is true on one date and reaches the
 * bundles of every other date unchanged. The rule reads only what the bundle
 * would show (`context.codex.include`, after `exclude` and
 * `excludeParagraphs`), so held sections and paragraphs aren't flagged and
 * aren't quoted.
 */
import path from 'path';
import type { Config } from '../config.js';
import type { Registry } from '../registry/entities.js';
import { cutCodex } from '../context/bundle.js';
import type { Diagnostic, LinterEngine } from './engine.js';

const COUNT = String.raw`(?:\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a few|a couple of|several)`;
const UNIT = String.raw`(?:days?|weeks?|months?|years?)`;

/**
 * Phrases whose meaning depends on the date the text is read: a count of time
 * from now ("three weeks ago", "two months out", "eight years now"), or a word for the present
 * ("lately", "right now", "these days"). "The next week" is narrative time,
 * anchored to the event before it, so it isn't flagged.
 */
export const RELATIVE_TIME_RE = new RegExp(
  String.raw`\b(?:${COUNT}\s+${UNIT}\s+(?:ago|out|from now|now)|lately|these days|nowadays|right now|at the moment|(?<!\bthe\s)(?:this|last|next)\s+(?:week|month))\b`,
  'giu'
);

export function codexRelativeTimeDiagnostics(
  root: string,
  config: Config,
  registry: Registry,
  engine: LinterEngine
): Diagnostic[] {
  const severity = config.rules['codex-relative-time'];
  if (severity === 'off') return [];
  const codexCfg = config.context.codex;
  if (codexCfg.include.length === 0) return [];

  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const entity of registry.allEntities) {
    if (entity.type !== 'character' || !entity.sourceFile) continue;
    const abs = path.resolve(root, entity.sourceFile);
    if (seen.has(abs) || !engine.ufs.exists(abs)) continue;
    seen.add(abs);

    const exclude: string[] = [];
    for (const [name, headings] of Object.entries(codexCfg.exclude)) {
      if (registry.resolve(name, 'character')?.id === entity.id) exclude.push(...headings);
    }

    const raw = engine.ufs.readFile(abs);
    const { body } = engine.parseFrontmatter(raw);
    const { sections } = cutCodex(body, codexCfg.include, exclude, codexCfg.excludeParagraphs);
    const rawLines = raw.split(/\r?\n/);
    const rel = path.relative(root, abs);

    for (const section of sections) {
      for (const textLine of section.text.split('\n')) {
        for (const m of textLine.matchAll(RELATIVE_TIME_RE)) {
          const idx = rawLines.indexOf(textLine);
          diagnostics.push({
            file: rel,
            ...(idx >= 0 ? { line: idx + 1 } : {}),
            rule: 'codex-relative-time',
            severity: severity as 'error' | 'warning',
            message: `'${m[0]}' under '${section.heading}' reaches the bundle of every date. Anchor it to a date or an event ("since September 2026", "in 2024").`,
          });
        }
      }
    }
  }
  return diagnostics;
}
