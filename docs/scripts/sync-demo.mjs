/**
 * Writes docs/public/demo/records.json, the data behind the record browser
 * demo, by compiling a universe with this checkout's pinakes.
 *
 *   node scripts/sync-demo.mjs [path-to-universe]
 *
 * The default universe is a supper_club_secrets checkout next to this repository.
 *
 * It compiles rather than copying the universe's committed records/, so the
 * demo always shows what the current compiler emits, and it uses the library
 * API with `write: false`, so the universe itself is never touched. Build the
 * CLI first (`cd cli && npm run build`).
 *
 * The output is committed. The site build doesn't run this, because it would
 * need a second repository checked out.
 *
 * WHAT IT PUBLISHES. This file is served publicly, raw, so it holds only what
 * the universe publishes itself: Supper Club Secrets' tools/publish_records.mjs
 * (its PUBLISHABLE types and STRIP fields) and its release dates. Until
 * 2026-12-06 this wrote every compiled record. That put on a public site the
 * series-held secrets in place descriptions and character stretches, profile
 * `oneLine` scrapes that state the supporting cast's endings, the craft
 * synopses (`beat`, `primaryEvent`), and the private club-lane posts. So the
 * filter below is an allowlist and fails closed: a record type, a post lane or
 * a chapter date it doesn't recognise is left out, never guessed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, openUniverse } from '../../cli/dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, '../../../supper_club_secrets'));
const target = path.join(here, '../public/demo/records.json');

const universe = openUniverse(root);
const { ok, diagnostics, records: compiled } = compile(universe);
// A demo of records that fail their own Lexicons would demonstrate the wrong thing.
if (!ok) {
  for (const d of diagnostics) console.error(`${d.file}: [${d.rule}] ${d.message}`);
  console.error(`\n${root} does not compile cleanly; not writing demo data.`);
  process.exit(1);
}

/** Record types the universe publishes, by `$type` with the NSID removed. Not
 *  stretches (never published), affect events, items or custody events. */
const PUBLISHABLE = new Set(['scene', 'place', 'character.profile', 'character.stateEvent', 'character.post']);
/** Fields removed before a record leaves the universe, as publish_records.mjs does. */
const STRIP = {
  scene: ['beat', 'primaryEvent', 'sourceFile'],
  'character.profile': ['oneLine', 'sourceFile'],
  'character.stateEvent': ['sourceFile'],
  place: ['description', 'sourceFile'],
  'character.post': ['sourceFile'],
};
const nsid = universe.config.project.nsid;
const typeOf = (r) => (r.$type.startsWith(`${nsid}.`) ? r.$type.slice(nsid.length + 1) : null);
const now = new Date();

/** A chapter is out once its frontmatter publishDate has passed; no date, not out. */
function released(sourceFile) {
  if (!sourceFile) return false;
  const text = fs.readFileSync(path.join(root, sourceFile), 'utf-8');
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const raw = fm.match(/^publishDate:[ \t]*['"]?([^'"\n#]+?)['"]?[ \t]*(?:#.*)?$/m)?.[1];
  const when = raw ? new Date(raw) : null;
  return Boolean(when && !Number.isNaN(when.getTime()) && when <= now);
}

/** The browser reads one book: its slider is that book's chapters. */
const DEMO_BOOK = 'book1';
const inBook = (ref) => typeof ref === 'string' && ref.startsWith(`${DEMO_BOOK}#`);

const scenes = compiled.filter((r) => typeOf(r) === 'scene' && inBook(r.chapterRefs?.[0]) && released(r.sourceFile));
const sceneIds = new Set(scenes.map((s) => s.id));
// A character or place is public once a released scene names it.
const seen = new Set(scenes.flatMap((s) => [...(s.participants ?? []), ...(s.referenced ?? []), ...(s.placeRefs ?? [])]));

const keep = (r) => {
  const type = typeOf(r);
  if (!type || !PUBLISHABLE.has(type)) return false;
  switch (type) {
    case 'scene':
      return sceneIds.has(r.id);
    case 'character.stateEvent':
      return sceneIds.has(r.sceneRef);
    case 'place':
      return seen.has(r.id);
    case 'character.profile':
      return seen.has(r.subject);
    case 'character.post': {
      // Only a post positively marked public: the club lane is the private
      // register, and an absent or doubled lane tag is held, not guessed.
      const tags = r.tags ?? [];
      const date = r.publishDate ?? r.storyDate;
      return (
        inBook(r.chapterRef) &&
        tags.includes('lane-public') &&
        !tags.includes('lane-club') &&
        Boolean(date) &&
        new Date(date) <= now &&
        seen.has(r.author)
      );
    }
    default:
      return false;
  }
};
const records = compiled.filter(keep).map((r) => {
  const out = { ...r };
  for (const f of STRIP[typeOf(r)] ?? []) delete out[f];
  return out;
});
const left = compiled.length - records.length;

const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf-8' }).trim();
let commit = null;
try {
  commit = git('rev-parse', 'HEAD');
  if (git('status', '--porcelain', '--', 'codex', 'stories', 'pinakes.yaml')) {
    console.warn('Warning: the universe has uncommitted changes, so the recorded commit is not exactly what was compiled.');
  }
} catch {
  console.warn('Warning: not a git checkout; the demo will not name a source commit.');
}

const { version } = JSON.parse(fs.readFileSync(path.join(here, '../../cli/package.json'), 'utf-8'));

const data = {
  source: {
    name: universe.config.project.name,
    nsid: universe.config.project.nsid,
    // Scenes carry the grouping between book and chapter as `sequence`; this is its name here.
    sequenceName: universe.config.project.sequenceField,
    // The universe's repository is private, so the demo names no link to it.
    repo: null,
    commit,
    pinakes: version,
  },
  records,
};

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(data) + '\n', 'utf-8');
console.log(
  `wrote ${records.length} records from ${universe.config.project.name} to ${path.relative(process.cwd(), target)} (${left} held back)`
);
