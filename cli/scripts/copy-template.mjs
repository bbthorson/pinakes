// Copies ../template into dist/template for `pinakes init`.
//
// npm leaves every `.gitignore` out of a published package, so the template's
// site/.gitignore never reached a new universe, and its first commit could take
// in node_modules/ and dist/. Each one is stored here as `gitignore`, which npm
// keeps; `pinakes init` restores the dot (cli.ts). The build never deletes from
// dist/template, so a stale `.gitignore` copy there is removed explicitly.
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve('../template');
const dest = path.resolve('./dist/template');

fs.cpSync(src, dest, { recursive: true });
fs.rmSync(path.join(dest, '.git'), { recursive: true, force: true });

(function rename(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) rename(p);
    else if (entry.name === '.gitignore') fs.renameSync(p, path.join(dir, 'gitignore'));
  }
})(dest);
