/**
 * `pinakes init`: copy the template into a directory without touching anything
 * the author already has there.
 *
 * It used to `fs.cpSync` the template over the destination, which replaces
 * every file of the same name: `init` in an existing universe overwrote its
 * pinakes.yaml, entities.yaml, README.md and the rest with the blank template,
 * and said it had succeeded. Now any file the template would replace is a
 * conflict, and a conflict means nothing is written at all: half a template
 * mixed into someone's universe would be worse than none.
 *
 * The one file that may already exist is `.gitignore`: the author's own is
 * kept and the template's is dropped, as before.
 */
import fs from 'fs';
import path from 'path';

/** npm drops `.gitignore` from a published package, so the build ships each
 *  as `gitignore` (scripts/copy-template.mjs); `init` puts the dot back. */
const SHIPPED_GITIGNORE = 'gitignore';

export interface InitResult {
  /** Files written, relative to the destination. Empty when there were conflicts. */
  created: string[];
  /** Files that already exist where the template would write, relative to the destination. */
  conflicts: string[];
  /** Template `.gitignore` files not written because the author has one. */
  keptGitignores: string[];
}

interface Planned {
  from: string;
  /** Relative to the destination, with any `.gitignore` restored. */
  to: string;
}

function plan(src: string, rel = ''): Planned[] {
  return fs.readdirSync(path.join(src, rel), { withFileTypes: true }).flatMap((entry) => {
    const from = path.join(rel, entry.name);
    if (entry.isDirectory()) return plan(src, from);
    const to = entry.name === SHIPPED_GITIGNORE ? path.join(rel, '.gitignore') : from;
    return [{ from, to }];
  });
}

/** The first folder on the way to `rel` that exists but is not a folder. */
function blockingAncestor(dest: string, rel: string): string | null {
  const parts = rel.split(path.sep).slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const sub = path.join(...parts.slice(0, i));
    try {
      if (!fs.statSync(path.join(dest, sub)).isDirectory()) return sub;
    } catch {
      return null;
    }
  }
  return null;
}

export function initUniverse(templateDir: string, dest: string): InitResult {
  const files = plan(templateDir);
  const conflicts: string[] = [];
  const keptGitignores: string[] = [];
  const toWrite: Planned[] = [];

  for (const f of files) {
    const target = path.join(dest, f.to);
    // lstat, not exists: a dangling symlink is still something of the author's.
    let present = true;
    try {
      fs.lstatSync(target);
    } catch {
      present = false;
    }
    // A file where the template needs a folder (`codex` as a file) would stop
    // the copy partway, so it is a conflict too, named by that file.
    const blocker = blockingAncestor(dest, f.to);
    if (blocker) {
      if (!conflicts.includes(blocker)) conflicts.push(blocker);
    } else if (!present) {
      toWrite.push(f);
    } else if (path.basename(f.to) === '.gitignore') {
      keptGitignores.push(f.to);
    } else {
      conflicts.push(f.to);
    }
  }
  if (conflicts.length) return { created: [], conflicts, keptGitignores };

  for (const f of toWrite) {
    const target = path.join(dest, f.to);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // COPYFILE_EXCL: if something appeared since the check, fail rather than replace it.
    fs.copyFileSync(path.join(templateDir, f.from), target, fs.constants.COPYFILE_EXCL);
  }
  return { created: toWrite.map((f) => f.to), conflicts: [], keptGitignores };
}
