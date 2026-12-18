import type { Registry } from '../../registry/entities.js';
import type { ChapterData, Diagnostic } from '../engine.js';
import type { Severity, StoryRule } from './types.js';

/** Every name in a chapter's frontmatter resolves, unambiguously, to a registry entity of the right type. */
export const unresolvedEntities: StoryRule = {
  id: 'unresolved-entities',
  check({ chapters, registry }, severity) {
    const out: Diagnostic[] = [];
    const check = (name: string, type: 'character' | 'place' | 'item', ch: ChapterData, field: string) =>
      checkEntity(registry, name, type, ch, field, severity, out);
    for (const ch of chapters) {
      if (ch.pov) check(ch.pov, 'character', ch, 'pov');
      for (const loc of ch.locationNames) check(loc, 'place', ch, 'location');
      for (const c of ch.charactersPresent) check(c, 'character', ch, 'characters_present');
      for (const c of ch.charactersReferenced) check(c, 'character', ch, 'characters_referenced');
      for (const c of Object.keys(ch.registers)) check(c, 'character', ch, 'registers keys');
      for (const c of Object.keys(ch.affect)) check(c, 'character', ch, 'affect keys');
      // An unregistered item or holder would otherwise be dropped silently by
      // the compiler, losing the hand-off.
      for (const entry of ch.custody) {
        check(entry.item, 'item', ch, 'custody item');
        check(entry.holder, 'character', ch, 'custody holder');
        if (entry.from) check(entry.from, 'character', ch, 'custody from');
      }
    }
    return out;
  },
};

function checkEntity(
  registry: Registry,
  name: string,
  type: 'character' | 'place' | 'item',
  ch: ChapterData,
  field: string,
  severity: Severity,
  out: Diagnostic[]
): void {
  const norm = registry.normalize(name);
  if (!norm) return;
  if (registry.resolve(norm, type)) return;

  const ambiguousIds = registry.ambiguity(norm, type);
  if (!ambiguousIds && registry.isNonEntity(norm)) return;

  // The first frontmatter line naming it; line 1 is the opening ---.
  let line: number | undefined;
  const lines = ch.frontmatterText.split(/\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(name)) {
      line = i + 2;
      break;
    }
  }

  out.push({
    file: ch.relativeFilePath,
    line,
    rule: 'unresolved-entities',
    severity,
    message: ambiguousIds
      ? `Ambiguous reference to ${type} '${norm}' in field '${field}': it could be ${ambiguousIds.join(' or ')}`
      : `Unresolved reference to ${type} '${norm}' in field '${field}'`,
  });
}
