/**
 * Pinakes 2.8: per-character summaries, time-aware co-presence, moves from a
 * writer outside Pinakes, and rewriting or rerolling one character.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { appendConfig, chapter, cleanup, makeUniverse, readJson, run, withUniverse, type Files } from './helpers.ts';
import * as pinakes from '@bbthorson/pinakes';

const moves = (tag = '') => [
  { id: 'A', tactic: 'Tease.', notice: 'The steam.', say: `You burned it${tag}.`, holdBack: '', physicalTell: 'Grins.' },
  { id: 'B', tactic: 'Deflect.', notice: 'The clock.', say: `Later${tag}.`, holdBack: '', physicalTell: 'Shrugs.' },
  { id: 'C', tactic: 'Leave.', notice: 'The door.', say: `Night${tag}.`, holdBack: '', physicalTell: 'Waves.' },
];

function writer(reply: () => any) {
  const prompts: string[] = [];
  const client: pinakes.WriterClient = {
    beta: {
      messages: {
        async create(p: any) {
          prompts.push(p.messages[0].content);
          return reply();
        },
        async countTokens() {
          return { input_tokens: 1 };
        },
      },
    },
  };
  return { client, prompts };
}
const ok = (tag = '') => ({
  model: 'claude-opus-5-5',
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify({ moves: moves(tag) }) }],
  usage: { input_tokens: 10, output_tokens: 5 },
});

const SCENE = `id: kitchen
story: 01_book
chapter: 1
asOf: "2026-10-01"
pov: Emma
setup: Emma plates dinner.
characters:
  - name: Emma
  - name: Leo
    knows: The oven is broken.
`;

async function withScene(scene: string, fn: (s: { root: string; scenePath: string; dir: string; out: string }) => Promise<void>, files: Files = {}) {
  const root = makeUniverse({ 'scenes/kitchen/scene.yaml': scene, ...files });
  const dir = path.join(root, 'scenes/kitchen');
  try {
    await fn({ root, scenePath: path.join(dir, 'scene.yaml'), dir, out: path.join(root, 'out') });
  } finally {
    cleanup(root);
  }
}
const read = (...p: string[]) => fs.readFileSync(path.join(...p), 'utf-8');
const manifestOf = (dir: string, name: string) =>
  JSON.parse(read(dir, 'manifest.json')).characters.find((c: any) => c.character === name);
const scorer = () => new pinakes.MockDecisionScorer();

describe('on_page_summary_for', () => {
  const ch1 = (extra: string) => `---
chapter: 1
title: "One"
date: "2026-10-01"
location: ["The Bar"]
pov: Emma
characters_present: [Emma, Leo]
on_page_summary: "Emma buys bread and hears the loan officer has gone."
${extra}---
Body.
`;
  const universe = (extra: string): Files => ({
    'stories/01_book/chapters/01_one.md': ch1(extra),
    'stories/01_book/chapters/02_two.md': chapter({ num: 2, date: '2026-10-02' }),
  });
  const summary = (root: string, who: string) =>
    pinakes.context(root, who, '2026-10-02', { story: '01_book', chapter: 2 }).bundle?.history.scenes[0]?.summary;
  const recent = 'context:\n  recentScenes:\n    mode: pov-only\n';

  test("replaces the shared summary for that character and no one else's", () => {
    withUniverse(universe('on_page_summary_for:\n  Leo: "Leo waits outside on a call."\n'), (root) => {
      appendConfig(root, recent);
      assert.equal(summary(root, 'Leo'), 'Leo waits outside on a call.');
      assert.match(summary(root, 'Emma')!, /loan officer/);
      const { status, output } = run(root, 'compile');
      assert.equal(status, 0, output);
      const scene = readJson(root, 'records/book1/scenes.json')[0];
      assert.deepEqual(scene.onPageSummaryFor, [{ subject: 'char.leo', text: 'Leo waits outside on a call.' }]);
    });
  });

  for (const [what, extra, why] of [
    ['a misspelled name', 'on_page_summary_for:\n  Loe: "Outside."\n', /not one registered character/],
    ['someone not present', 'on_page_summary_for:\n  Mia: "Outside."\n', /not in `characters_present`/],
    ['no text', 'on_page_summary_for:\n  Leo:\n', /no text for 'Leo'/],
    ['a list', 'on_page_summary_for: ["Leo"]\n', /must be a map/],
  ] as const) {
    test(`${what} fails lint and compile, and shows nobody the shared summary`, () => {
      const registry = `characters:
  - { id: char.emma, type: character, displayName: Emma }
  - { id: char.leo, type: character, displayName: Leo }
  - { id: char.mia, type: character, displayName: Mia }
places:
  - { id: place.bar, type: place, displayName: The Bar }
`;
      withUniverse({ ...universe(extra), 'codex/entities.yaml': registry }, (root) => {
        appendConfig(root, recent);
        for (const cmd of ['lint', 'compile']) {
          const { status, output } = run(root, cmd);
          assert.equal(status, 1, output);
          assert.match(output, why);
        }
        assert.equal(summary(root, 'Leo'), undefined);
      });
    });
  }
});

describe('co-presence reads the time of day', () => {
  const registry = `characters:
  - { id: char.emma, type: character, displayName: Emma }
places:
  - { id: place.bar, type: place, displayName: The Bar }
  - { id: place.park, type: place, displayName: The Park }
`;
  const flagged = (a: string | null, b: string | null, dateB = '2026-10-01') => {
    let hit = false;
    const line = (t: string | null) => (t === null ? '' : `time: ${JSON.stringify(t)}\n`);
    withUniverse(
      {
        'codex/entities.yaml': registry,
        'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-10-01', extra: line(a) }),
        'stories/01_book/chapters/02_two.md': chapter({ num: 2, date: dateB, extra: line(b) }).replace('The Bar', 'The Park'),
      },
      (root) => {
        const { status, output } = run(root, 'lint');
        assert.equal(status, 0, output);
        hit = /co-presence-conflict/.test(output);
      }
    );
    return hit;
  };

  test('times that share no hour on one day are not a conflict', () => {
    assert.equal(flagged('morning', 'evening'), false);
    assert.equal(flagged('morning (McGolrick)', 'late evening (continuous with Ch 3)'), false);
    assert.equal(flagged('morning → early afternoon', 'evening'), false);
  });

  test('overlapping, neighbouring, missing or unreadable times still are', () => {
    assert.equal(flagged('evening', 'evening'), true);
    assert.equal(flagged('late afternoon', 'early evening'), true);
    assert.equal(flagged('morning → evening', 'afternoon'), true);
    assert.equal(flagged('morning', null), true);
    assert.equal(flagged('morning', 'Friday night launch, onward'), true);
    assert.equal(flagged('early morning', 'night'), true);
    assert.equal(flagged('evening → morning', 'afternoon'), true);
  });

  test('a chapter that covers more than one day is still compared by date', () => {
    assert.equal(flagged('morning', 'evening', '2026-10-01 to 2026-10-02'), true);
  });
});

describe('moves from an outside writer', () => {
  const put = (dir: string, who: string, body: unknown = { moves: moves() }) =>
    fs.writeFileSync(path.join(dir, who, 'moves.json'), typeof body === 'string' ? body : JSON.stringify(body));

  test('each brief goes out alone, and the moves come back checked and marked', async () => {
    await withScene(SCENE, async ({ root, scenePath, dir, out }) => {
      const sent = pinakes.exportSceneBriefs({ universe: root, scenePath }, out);
      assert.equal(sent.ok, true, sent.errors.join('\n'));
      assert.deepEqual(fs.readdirSync(path.join(out, 'emma')), ['brief.md']);
      assert.doesNotMatch(read(out, 'emma/brief.md'), /oven is broken/);
      assert.match(read(out, 'leo/brief.md'), /oven is broken/);

      put(out, 'emma');
      put(out, 'leo');
      const got = pinakes.importSceneMoves({ universe: root, scenePath, model: 'some-model' }, out);
      assert.equal(got.ok, true, got.errors.join('\n'));
      assert.equal(manifestOf(dir, 'Leo').movesSource, 'subagent');
      const saved = JSON.parse(read(dir, 'moves/leo.json'));
      assert.deepEqual([saved.character, saved.book, saved.briefModel], ['Leo', 'book1', 'some-model']);

      // The brief is the one the built-in writer would have been sent.
      const w = writer(() => ok());
      await pinakes.runScene({ universe: root, scenePath, stages: ['moves'], rewrite: ['Emma'], writerClient: w.client });
      assert.deepEqual(w.prompts, [read(out, 'emma/brief.md')]);

      // And the mark outlives later stages.
      const done = await pinakes.runScene({ universe: root, scenePath, stages: ['moves', 'sample', 'compose'], scorer: scorer() });
      assert.equal(done.ok, true, done.errors.join('\n'));
      assert.equal(manifestOf(dir, 'Leo').movesSource, 'subagent');
    });
  });

  test('one bad file and none are taken', async () => {
    await withScene(SCENE, async ({ root, scenePath, dir, out }) => {
      const cases: [unknown, RegExp][] = [
        ['not json', /not JSON/],
        [{ moves: moves().slice(0, 2) }, /not a valid brief/],
      ];
      for (const [body, why] of cases) {
        fs.rmSync(out, { recursive: true, force: true });
        pinakes.exportSceneBriefs({ universe: root, scenePath }, out);
        put(out, 'emma');
        put(out, 'leo', body);
        const got = pinakes.importSceneMoves({ universe: root, scenePath }, out);
        assert.equal(got.ok, false);
        assert.match(got.errors.join('\n'), why);
        assert.equal(fs.existsSync(path.join(dir, 'moves')), false);
      }
    });
  });

  test('refuses a missing file, a changed brief, and moves over moves', async () => {
    await withScene(SCENE, async ({ root, scenePath, out }) => {
      pinakes.exportSceneBriefs({ universe: root, scenePath }, out);
      put(out, 'emma');
      const take = () => pinakes.importSceneMoves({ universe: root, scenePath }, out);
      assert.match(take().errors.join('\n'), /Leo: .*moves\.json is missing/);
      put(out, 'leo');
      fs.writeFileSync(scenePath, SCENE.replace('plates dinner', 'burns dinner'));
      assert.match(take().errors.join('\n'), /isn't this scene's current brief/);
      fs.writeFileSync(scenePath, SCENE);
      assert.equal(take().ok, true);
      assert.match(take().errors.join('\n'), /already exists.*--rewrite/);
      assert.match(pinakes.exportSceneBriefs({ universe: root, scenePath }, out).errors.join('\n'), /everyone has moves already/);
      assert.match(
        pinakes.exportSceneBriefs({ universe: root, scenePath, rewrite: ['Leo'] }, out).errors.join('\n'),
        /moves\.json already exists/
      );
      assert.match(pinakes.importSceneMoves({ universe: root, scenePath }, path.join(root, 'none')).errors.join('\n'), /no folder for anyone/);
    });
  });

  test('three masked moves are refused, as from the built-in writer', async () => {
    await withScene(SCENE, async ({ root, scenePath, out }) => {
      appendConfig(
        root,
        'probabilistic:\n  heldSecrets:\n    - id: burned\n      description: held\n      terms: ["burned", "Later", "Night"]\n'
      );
      pinakes.exportSceneBriefs({ universe: root, scenePath }, out);
      put(out, 'emma');
      put(out, 'leo');
      assert.match(pinakes.importSceneMoves({ universe: root, scenePath }, out).errors.join('\n'), /all three written moves are masked/);
    });
  });

  test('a character who reacts to another is exported once that draw exists', async () => {
    await withScene(SCENE + '    after: [Emma]\n', async ({ root, scenePath, out }) => {
      const first = pinakes.exportSceneBriefs({ universe: root, scenePath }, out);
      assert.equal(first.ok, true, first.errors.join('\n'));
      assert.match(first.warnings.join('\n'), /Not exported yet\. Leo/);
      assert.deepEqual(fs.readdirSync(out), ['emma']);
      put(out, 'emma');
      assert.equal(pinakes.importSceneMoves({ universe: root, scenePath }, out).ok, true);
      const drawn = await pinakes.runScene({ universe: root, scenePath, stages: ['sample'], only: ['Emma'], scorer: scorer() });
      assert.equal(drawn.ok, true, drawn.errors.join('\n'));
      // Leo has no moves or draw yet, so neither stage is done for the scene.
      assert.ok(!drawn.manifest!.stagesRun.includes('moves') && !drawn.manifest!.stagesRun.includes('sample'));
      const second = pinakes.exportSceneBriefs({ universe: root, scenePath }, path.join(root, 'out2'));
      assert.equal(second.ok, true, second.errors.join('\n'));
      assert.match(read(root, 'out2/leo/brief.md'), /Already happened in this scene/);
    });
  });

  test('the CLI round trip, and the flags it refuses together', async () => {
    await withScene(SCENE, async ({ root, scenePath, dir, out }) => {
      const sent = run(root, 'scene', scenePath, '--export-briefs', out);
      assert.equal(sent.status, 0, sent.output);
      put(out, 'emma');
      put(out, 'leo');
      const got = run(root, 'scene', scenePath, '--import-moves', out);
      assert.equal(got.status, 0, got.output);
      assert.equal(manifestOf(dir, 'Emma').movesSource, 'subagent');
      for (const [args, why] of [
        [['--export-briefs', out, '--import-moves', out], /not both/],
        [['--export-briefs', out, '--stage', 'moves'], /run no stage/],
        [['--rewrite', ''], /at least one name/],
        [['--only', 'Mia'], /Not in this scene: Mia/],
      ] as [string[], RegExp][]) {
        const { status, output } = run(root, 'scene', scenePath, ...args);
        assert.equal(status, 1, output);
        assert.match(output, why);
      }
    });
  });
});

describe('one character at a time', () => {
  const setup = async (root: string, scenePath: string) => {
    const res = await pinakes.runScene({
      universe: root, scenePath, stages: ['brief', 'moves', 'sample', 'compose'], writerClient: writer(() => ok()).client, scorer: scorer(),
    });
    assert.equal(res.ok, true, res.errors.join('\n'));
  };

  test('--rewrite replaces their moves and draw and touches no one else', async () => {
    await withScene(SCENE, async ({ root, scenePath, dir }) => {
      await setup(root, scenePath);
      const before = ['moves/emma.json', 'rolls/emma.json'].map((f) => read(dir, f));
      const w = writer(() => ok(' again'));
      const only = (stages: pinakes.SceneStage[]) =>
        pinakes.runScene({ universe: root, scenePath, stages, rewrite: ['leo'], writerClient: w.client, scorer: scorer() });
      assert.equal((await only(['moves'])).ok, true);
      assert.equal(w.prompts.length, 1);

      // The old draw is no longer one of Leo's moves, so nothing may use it.
      const stale = await pinakes.runScene({ universe: root, scenePath, stages: ['compose'] });
      assert.equal(stale.ok, false);
      assert.match(stale.errors.join('\n'), /Leo: .*drawn from older moves/);

      const redrawn = await pinakes.runScene({ universe: root, scenePath, stages: ['sample', 'compose'], only: ['Leo'], scorer: scorer() });
      assert.equal(redrawn.ok, true, redrawn.errors.join('\n'));
      assert.match(redrawn.handoff!.others[0].say, /again/);
      assert.deepEqual(['moves/emma.json', 'rolls/emma.json'].map((f) => read(dir, f)), before);
    });
  });

  test('a rewrite that fails keeps the old moves and the old draw', async () => {
    await withScene(SCENE, async ({ root, scenePath, dir }) => {
      await setup(root, scenePath);
      const before = ['moves/leo.json', 'rolls/leo.json'].map((f) => read(dir, f));
      const bad = await pinakes.runScene({
        universe: root, scenePath, stages: ['moves'], rewrite: ['Leo'], writerClient: writer(() => ({ stop_reason: 'refusal' })).client,
      });
      assert.equal(bad.ok, false);
      assert.deepEqual(['moves/leo.json', 'rolls/leo.json'].map((f) => read(dir, f)), before);
      assert.equal((await pinakes.runScene({ universe: root, scenePath, stages: ['compose'] })).ok, true);
    });
  });

  test('a draw from before 2.8 is retired by a rewrite too, and otherwise still composes', async () => {
    await withScene(SCENE, async ({ root, scenePath, dir }) => {
      await setup(root, scenePath);
      const m = JSON.parse(read(dir, 'manifest.json'));
      for (const c of m.characters) delete c.rollFromMovesHash;
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
      assert.equal((await pinakes.runScene({ universe: root, scenePath, stages: ['compose'] })).ok, true);
      await pinakes.runScene({ universe: root, scenePath, stages: ['moves'], rewrite: ['Leo'], writerClient: writer(() => ok(' again')).client });
      assert.match((await pinakes.runScene({ universe: root, scenePath, stages: ['compose'] })).errors.join('\n'), /older moves/);
    });
  });

  test("a character's own reroll changes their seed and no one else's", async () => {
    await withScene(SCENE + '    reroll: 2\n', async ({ root, scenePath, dir }) => {
      await setup(root, scenePath);
      const seed = (n: string) => JSON.parse(read(dir, `rolls/${n}.json`)).seedInput;
      assert.equal(seed('emma'), 'book1:1:2026-10-01:Emma:kitchen');
      assert.equal(seed('leo'), 'book1:1:2026-10-01:Leo:kitchen:2');
    });
  });

  test('says so when someone who reacts to them is left as they were', async () => {
    await withScene(SCENE + '    after: [Emma]\n', async ({ root, scenePath }) => {
      await setup(root, scenePath);
      const res = await pinakes.runScene({ universe: root, scenePath, stages: ['sample'], only: ['Emma'], scorer: scorer() });
      assert.equal(res.ok, true, res.errors.join('\n'));
      assert.match(res.warnings.join('\n'), /Leo reacts to Emma/);
    });
  });
});
