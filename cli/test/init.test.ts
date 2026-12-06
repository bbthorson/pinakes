/**
 * `pinakes init` and the template it copies (cli/dist/template).
 *
 * npm leaves every `.gitignore` out of a published package, so the template's
 * site/.gitignore never reached a universe made from the npm package, and its
 * first commit could take in node_modules/ and dist/. The build stores it as
 * `gitignore` (scripts/copy-template.mjs) and init restores the dot.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

test('the packaged template holds no file npm would drop as .gitignore', () => {
  const dropped = walk(path.join(DIST, 'template')).filter((f) => path.basename(f) === '.gitignore');
  assert.deepEqual(dropped, [], 'npm publishes no .gitignore: ship it as `gitignore`');
  assert.ok(fs.existsSync(path.join(DIST, 'template/site/gitignore')));
});

test('init gives the new universe its site/.gitignore', () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'pinakes-init-'));
  try {
    const res = spawnSync(process.execPath, [path.join(DIST, 'cli.js'), 'init', dest], { encoding: 'utf-8' });
    assert.equal(res.status, 0, `${res.stdout}${res.stderr}`);
    const ignore = path.join(dest, 'site/.gitignore');
    assert.ok(fs.existsSync(ignore), 'site/.gitignore is missing');
    assert.match(fs.readFileSync(ignore, 'utf8'), /^node_modules\/$/m);
    assert.equal(fs.existsSync(path.join(dest, 'site/gitignore')), false, 'the undotted copy was left behind');
    assert.ok(fs.existsSync(path.join(dest, '.github/workflows/rebuild-site.yml')));
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test("init leaves an existing .gitignore of the author's alone", () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'pinakes-init-'));
  try {
    fs.mkdirSync(path.join(dest, 'site'));
    fs.writeFileSync(path.join(dest, 'site/.gitignore'), 'mine\n');
    const res = spawnSync(process.execPath, [path.join(DIST, 'cli.js'), 'init', dest], { encoding: 'utf-8' });
    assert.equal(res.status, 0, `${res.stdout}${res.stderr}`);
    assert.equal(fs.readFileSync(path.join(dest, 'site/.gitignore'), 'utf8'), 'mine\n');
    assert.equal(fs.existsSync(path.join(dest, 'site/gitignore')), false, 'the undotted copy was left behind');
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

/**
 * init used to `cpSync` the template over the destination, replacing every file
 * of the same name: run in an existing universe, it overwrote the author's
 * pinakes.yaml, registry and README with blank ones and reported success.
 */
test("init refuses to replace the author's files, and writes nothing", () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'pinakes-init-'));
  try {
    fs.writeFileSync(path.join(dest, 'pinakes.yaml'), 'mine: true\n');
    fs.writeFileSync(path.join(dest, 'README.md'), '# My universe\n');
    const res = spawnSync(process.execPath, [path.join(DIST, 'cli.js'), 'init', dest], { encoding: 'utf-8' });
    assert.equal(res.status, 1, `${res.stdout}${res.stderr}`);
    assert.match(res.stderr, /pinakes\.yaml/);
    assert.match(res.stderr, /README\.md/);
    assert.equal(fs.readFileSync(path.join(dest, 'pinakes.yaml'), 'utf8'), 'mine: true\n');
    assert.equal(fs.readFileSync(path.join(dest, 'README.md'), 'utf8'), '# My universe\n');
    assert.deepEqual(fs.readdirSync(dest).sort(), ['README.md', 'pinakes.yaml'], 'init wrote part of the template');
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test('a second init in the same universe changes nothing', () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'pinakes-init-'));
  try {
    const cli = path.join(DIST, 'cli.js');
    assert.equal(spawnSync(process.execPath, [cli, 'init', dest]).status, 0);
    const registry = path.join(dest, 'codex/entities.yaml');
    fs.writeFileSync(registry, 'characters: []\n# edited\n');
    const again = spawnSync(process.execPath, [cli, 'init', dest], { encoding: 'utf-8' });
    assert.equal(again.status, 1, again.stdout);
    assert.equal(fs.readFileSync(registry, 'utf8'), 'characters: []\n# edited\n');
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test('a file where the template needs a folder is a conflict, not a half-written universe', () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'pinakes-init-'));
  try {
    fs.writeFileSync(path.join(dest, 'codex'), 'not a folder\n');
    const res = spawnSync(process.execPath, [path.join(DIST, 'cli.js'), 'init', dest], { encoding: 'utf-8' });
    assert.equal(res.status, 1, `${res.stdout}${res.stderr}`);
    assert.match(res.stderr, /^\s+codex$/m);
    assert.deepEqual(fs.readdirSync(dest), ['codex']);
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});
