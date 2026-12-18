/**
 * Pinakes 2.2 Scene Mode: scene ids in the seed, remote presence, the blind
 * move writer, cost estimates, scene files, and the `codex-relative-time`
 * lint.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appendConfig, chapter, cleanup, makeUniverse, run, withUniverse, type Files } from './helpers.ts';
import * as pinakes from '@bbthorson/pinakes';

const MOVES = [
  { id: 'A', tactic: 'Tease.', notice: 'The steam.', say: 'You burned it.', holdBack: 'She liked it.', physicalTell: 'Grins.' },
  { id: 'B', tactic: 'Deflect.', notice: 'The clock.', say: 'Later.', holdBack: 'She is tired.', physicalTell: 'Shrugs.' },
  { id: 'C', tactic: 'Leave.', notice: 'The door.', say: 'Night.', holdBack: 'Nothing.', physicalTell: 'Waves from the doorway.' },
];

/** A fake Anthropic client: records every request, answers from `reply`. */
function fakeClient(reply: (params: any) => any = () => okReply({ moves: MOVES })) {
  const creates: any[] = [];
  const counts: any[] = [];
  const client: pinakes.WriterClient = {
    beta: {
      messages: {
        async create(params: any) {
          creates.push(params);
          return reply(params);
        },
        async countTokens(params: any) {
          counts.push(params);
          return { input_tokens: 1000 };
        },
      },
    },
  };
  return { client, creates, counts };
}

function okReply(body: unknown, extra: Record<string, unknown> = {}) {
  return {
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify(body) }],
    usage: { input_tokens: 2000, output_tokens: 500 },
    ...extra,
  };
}

function bundleFor(root: string, setup = 'Emma plates dinner.') {
  const { bundles, errors } = pinakes.briefBundles(root, {
    story: '01_book',
    chapter: 1,
    asOf: '2026-10-01',
    characters: ['Emma'],
    sceneSetup: setup,
  });
  assert.deepEqual(errors, []);
  return bundles[0];
}

const SETTINGS: pinakes.WriterSettings = {
  model: 'claude-opus-5-5',
  effort: 'low',
  maxTokens: 16000,
  fallbacks: true,
  apiKeyEnv: 'PINAKES_TEST_NO_SUCH_KEY',
};

describe('Scene ids in the seed', () => {
  test('without a scene the seed is the 2.1 seed, byte for byte', () => {
    const s = pinakes.computeSeed({ book: 'book3', chapter: 1, asOf: '2026-11-30', character: 'Emma', reroll: 'x' });
    assert.equal(s.seedInput, 'book3:1:2026-11-30:Emma:x');
    assert.equal(s.seedHash, crypto.createHash('sha256').update('book3:1:2026-11-30:Emma:x').digest('hex'));
  });

  test('a scene id goes before the reroll token and changes the draw', () => {
    const base = { book: 'book3', chapter: 1, asOf: '2026-11-30', character: 'Emma' };
    const kitchen = pinakes.computeSeed({ ...base, scene: 'kitchen' });
    const counter = pinakes.computeSeed({ ...base, scene: 'counter' });
    assert.equal(kitchen.seedInput, 'book3:1:2026-11-30:Emma:kitchen');
    assert.equal(pinakes.computeSeed({ ...base, scene: 'kitchen', reroll: 2 }).seedInput, 'book3:1:2026-11-30:Emma:kitchen:2');
    assert.notEqual(kitchen.u, counter.u);
  });
});

describe('Remote presence', () => {
  const move = MOVES[0] as pinakes.CharacterMove;

  test('a remote character keeps what they say and loses the physical tell', () => {
    const out = pinakes.stripToObservableSurface({ character: 'Noah', move, presence: 'remote' });
    assert.equal(out.say, 'You burned it.');
    assert.equal(out.physicalTell, '');
    assert.equal(out.presence, 'remote');
  });

  test('the handoff says how to render remote characters and prints no tell for them', () => {
    const { bundle } = pinakes.composeNarratorBundle({
      povCharacter: 'Emma',
      sceneSetup: 'Group chat.',
      winningMoves: [
        { character: 'Emma', move },
        { character: 'Noah', move: { ...move, physicalTell: 'Opens his spreadsheet.' }, presence: 'remote' },
        { character: 'Leo', move: { ...move, physicalTell: 'Leans on the counter.' } },
      ],
    });
    assert.ok(bundle);
    assert.ok(bundle.narratorGuidance.includes(pinakes.REMOTE_PRESENCE_GUIDANCE));
    const md = pinakes.renderNarratorBundleMarkdown(bundle);
    assert.doesNotMatch(md, /Opens his spreadsheet/);
    assert.match(md, /Leans on the counter/);
    assert.match(md, /### Noah \(remote\)/);
  });

  test('an in-room scene gets no remote guidance', () => {
    const { bundle } = pinakes.composeNarratorBundle({
      povCharacter: 'Emma',
      sceneSetup: '',
      winningMoves: [{ character: 'Emma', move }, { character: 'Leo', move }],
    });
    assert.ok(!bundle!.narratorGuidance.includes(pinakes.REMOTE_PRESENCE_GUIDANCE));
  });
});

describe('The blind move writer', () => {
  test('sends the brief prompt as the only message, and fills the brief from the bundle', async () => {
    const root = makeUniverse();
    try {
      const bundle = bundleFor(root);
      const { client, creates } = fakeClient();
      const res = await pinakes.writeCharacterMoves(client, bundle, SETTINGS, []);
      assert.equal(res.ok, true, res.error);
      assert.equal(creates.length, 1);
      const req = creates[0];
      assert.equal(req.system, undefined);
      assert.deepEqual(req.messages, [{ role: 'user', content: pinakes.renderWriterBriefPrompt(bundle) }]);
      assert.equal(req.output_config.format.type, 'json_schema');
      assert.equal(req.output_config.effort, 'low');
      assert.equal(req.fallbacks, 'default');
      assert.equal(res.brief!.character, 'Emma');
      assert.equal(res.brief!.asOf, '2026-10-01');
      assert.equal(res.brief!.briefModel, 'claude-opus-5-5');
      assert.equal(res.brief!.reasoningEffort, 'low');
      assert.equal(res.usage!.inputTokens, 2000);
      assert.equal(res.usage!.cost, (2000 * 4 + 500 * 20) / 1e6);
    } finally {
      cleanup(root);
    }
  });

  test('a reply that is not a valid brief fails, and so does a refusal', async () => {
    const root = makeUniverse();
    try {
      const bundle = bundleFor(root);
      const two = fakeClient(() => okReply({ moves: MOVES.slice(0, 2) }));
      const bad = await pinakes.writeCharacterMoves(two.client, bundle, SETTINGS, []);
      assert.equal(bad.ok, false);
      assert.match(bad.error!, /not a valid brief/);

      const refused = fakeClient(() => okReply({}, { stop_reason: 'refusal', content: [] }));
      const r = await pinakes.writeCharacterMoves(refused.client, bundle, SETTINGS, []);
      assert.equal(r.ok, false);
      assert.match(r.error!, /refused/);

      const cut = fakeClient(() => okReply({}, { stop_reason: 'max_tokens' }));
      const c = await pinakes.writeCharacterMoves(cut.client, bundle, SETTINGS, []);
      assert.equal(c.ok, false);
      assert.match(c.error!, /max_tokens/);
    } finally {
      cleanup(root);
    }
  });

  test('three masked moves fail before the sampler', async () => {
    const root = makeUniverse();
    try {
      const rule: pinakes.SecretConstraintRule = {
        id: 'held',
        description: 'held',
        terms: ['Night', 'Later', 'burned'],
        patterns: [],
        checkFields: ['say'],
      };
      const res = await pinakes.writeCharacterMoves(fakeClient().client, bundleFor(root), SETTINGS, [rule]);
      assert.equal(res.ok, false);
      assert.match(res.error!, /all three written moves are masked/);
    } finally {
      cleanup(root);
    }
  });

  test('no key fails closed and names the variable', () => {
    delete process.env.PINAKES_TEST_NO_SUCH_KEY;
    assert.throws(() => pinakes.createWriterClient('PINAKES_TEST_NO_SUCH_KEY'), /PINAKES_TEST_NO_SUCH_KEY/);
  });

  test('an estimate counts tokens and makes no generation call', async () => {
    const root = makeUniverse();
    try {
      const { client, creates, counts } = fakeClient(() => {
        throw new Error('generation called');
      });
      const est = await pinakes.estimateMoves(client, [{ bundle: bundleFor(root), settings: SETTINGS }]);
      assert.equal(creates.length, 0);
      assert.equal(counts.length, 1);
      assert.equal(est.inputTokens, 1000);
      assert.equal(est.cost, (1000 * 4 + pinakes.ESTIMATED_OUTPUT_TOKENS * 20) / 1e6);
      assert.equal(est.batchCost, est.cost! / 2);
    } finally {
      cleanup(root);
    }
  });
});

describe('Scene files', () => {
  const SCENE = `id: kitchen
story: 01_book
chapter: 1
asOf: "2026-10-01"
pov: Emma
setup: Emma plates dinner; Leo is on the group chat.
characters:
  - name: Emma
  - name: Leo
    presence: remote
`;

  function sceneUniverse() {
    const root = makeUniverse({ 'scenes/kitchen/scene.yaml': SCENE });
    return { root, scenePath: path.join(root, 'scenes/kitchen/scene.yaml'), dir: path.join(root, 'scenes/kitchen') };
  }

  test('runs every stage, seeds with the scene id, and strips the remote tell', async () => {
    const { root, scenePath, dir } = sceneUniverse();
    try {
      const { client, creates } = fakeClient();
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(res.ok, true, res.errors.join('\n'));
      assert.equal(creates.length, 3);
      for (const f of ['briefs/emma.md', 'moves/leo.json', 'rolls/emma.json', 'handoff.md', 'draft.md', 'manifest.json']) {
        assert.ok(fs.existsSync(path.join(dir, f)), f);
      }
      // Leo's brief tells him he isn't in the room; Emma's doesn't.
      assert.match(fs.readFileSync(path.join(dir, 'briefs/leo.md'), 'utf-8'), /You are not in the room/);
      assert.doesNotMatch(fs.readFileSync(path.join(dir, 'briefs/emma.md'), 'utf-8'), /You are not in the room/);
      const roll = JSON.parse(fs.readFileSync(path.join(dir, 'rolls/emma.json'), 'utf-8'));
      assert.equal(roll.scene, 'kitchen');
      assert.match(roll.seedInput, /:Emma:kitchen$/);
      const leo = res.handoff!.others.find((o) => o.character === 'Leo')!;
      assert.equal(leo.presence, 'remote');
      assert.equal(leo.physicalTell, '');
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf-8'));
      assert.deepEqual(manifest.stagesRun, ['brief', 'moves', 'sample', 'compose', 'draft']);
      assert.equal(manifest.totals.inputTokens, 6000);
    } finally {
      cleanup(root);
    }
  });

  test('resumes from files on disk, and refuses moves written from an older brief', async () => {
    const { root, scenePath, dir } = sceneUniverse();
    try {
      const first = await pinakes.runScene({ universe: root, scenePath, stages: ['brief', 'moves'], writerClient: fakeClient().client });
      assert.equal(first.ok, true, first.errors.join('\n'));

      // The moves are on disk, so the writer isn't called again.
      const again = fakeClient(() => {
        throw new Error('writer called');
      });
      const second = await pinakes.runScene({ universe: root, scenePath, stages: ['moves'], writerClient: again.client });
      assert.equal(second.ok, true, second.errors.join('\n'));
      assert.equal(again.creates.length, 0);

      // A hand-edited moves file is the author's call and is kept.
      const leoFile = path.join(dir, 'moves/leo.json');
      const edited = JSON.parse(fs.readFileSync(leoFile, 'utf-8'));
      edited.moves[0].say = 'Edited by hand.';
      fs.writeFileSync(leoFile, JSON.stringify(edited));
      const sampled = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['sample'],
        scorer: new pinakes.MockDecisionScorer({}),
      });
      assert.equal(sampled.ok, true, sampled.errors.join('\n'));
      assert.deepEqual(sampled.manifest!.stagesRun, ['brief', 'moves', 'sample']);
      assert.equal(sampled.manifest!.characters.find((c) => c.character === 'Leo')!.movesSource, 'writer');

      // Change the setup: the moves no longer match their brief.
      fs.writeFileSync(scenePath, SCENE.replace('plates dinner', 'burns dinner'));
      const stale = await pinakes.runScene({ universe: root, scenePath, stages: ['moves'], writerClient: again.client });
      assert.equal(stale.ok, false);
      assert.match(stale.errors.join('\n'), /older brief/);
    } finally {
      cleanup(root);
    }
  });

  test('compose refuses rolls drawn for another scene', async () => {
    const { root, scenePath, dir } = sceneUniverse();
    try {
      const all = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: fakeClient().client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(all.ok, true, all.errors.join('\n'));
      fs.writeFileSync(scenePath, SCENE.replace('id: kitchen', 'id: counter'));
      const res = await pinakes.runScene({ universe: root, scenePath, stages: ['compose'] });
      assert.equal(res.ok, false);
      assert.match(res.errors.join('\n'), /not drawn for scene 'counter'/);
      assert.ok(fs.existsSync(path.join(dir, 'handoff.md')));
    } finally {
      cleanup(root);
    }
  });

  test('intent reaches the handoff and nothing a character or the scorer sees', async () => {
    const SECRET = 'INTENT-SENTINEL-7Q: leave the Sunday offer unanswered';
    const root = makeUniverse({
      'scenes/kitchen/scene.yaml': SCENE.replace('characters:', `intent: "${SECRET}"\ncharacters:`),
    });
    const scenePath = path.join(root, 'scenes/kitchen/scene.yaml');
    const dir = path.dirname(scenePath);
    try {
      const { client, creates } = fakeClient();
      const drafter = fakeClient(() => okReply('Drafted scene prose.'));
      const scored: string[] = [];
      const inner = new pinakes.MockDecisionScorer();
      const scorer: pinakes.DecisionScorer = {
        name: 'recording',
        async score(req) {
          scored.push(JSON.stringify(req));
          return inner.score(req);
        },
      };
      const res = await pinakes.runScene({ universe: root, scenePath, writerClient: client, drafterClient: drafter.client, scorer });
      assert.equal(res.ok, true, res.errors.join('\n'));
      assert.equal(res.handoff!.intent, SECRET);
      assert.match(fs.readFileSync(path.join(dir, 'handoff.md'), 'utf-8'), /## Author Intent \(Narrator Only\)[\s\S]*INTENT-SENTINEL-7Q/);
      for (const f of fs.readdirSync(path.join(dir, 'briefs'))) {
        assert.doesNotMatch(fs.readFileSync(path.join(dir, 'briefs', f), 'utf-8'), /INTENT-SENTINEL/, f);
      }
      assert.ok(creates.length > 0 && scored.length > 0);
      for (const req of creates) assert.doesNotMatch(JSON.stringify(req), /INTENT-SENTINEL/);
      for (const req of scored) assert.doesNotMatch(req, /INTENT-SENTINEL/);
      assert.equal(drafter.creates.length, 1);
      assert.match(JSON.stringify(drafter.creates[0]), /INTENT-SENTINEL/);
    } finally {
      cleanup(root);
    }
  });

  test('each character is its own request, carrying only their brief, with their own writer settings', async () => {
    const root = makeUniverse({
      'scenes/kitchen/scene.yaml': SCENE.replace(
        '    presence: remote\n',
        '    presence: remote\n    writer:\n      model: claude-sonnet-5-5\n      effort: high\n'
      ),
    });
    const scenePath = path.join(root, 'scenes/kitchen/scene.yaml');
    try {
      let inFlight = 0;
      let maxInFlight = 0;
      const { client, creates } = fakeClient();
      const slow: pinakes.WriterClient = {
        beta: {
          messages: {
            async create(params: any) {
              inFlight++;
              maxInFlight = Math.max(maxInFlight, inFlight);
              await new Promise((r) => setTimeout(r, 20));
              inFlight--;
              return client.beta.messages.create(params);
            },
            countTokens: client.beta.messages.countTokens,
          },
        },
      };
      const res = await pinakes.runScene({ universe: root, scenePath, stages: ['brief', 'moves'], writerClient: slow });
      assert.equal(res.ok, true, res.errors.join('\n'));
      assert.equal(creates.length, 2);
      assert.equal(maxInFlight, 2);
      const byName = (n: string) => creates.find((r) => r.messages[0].content.includes(`Scene-Mode Brief Input — ${n}`));
      const emma = byName('Emma');
      const leo = byName('Leo');
      for (const req of creates) assert.equal(req.messages.length, 1);
      assert.doesNotMatch(emma.messages[0].content, /Scene-Mode Brief Input — Leo/);
      assert.doesNotMatch(leo.messages[0].content, /Scene-Mode Brief Input — Emma/);
      assert.equal(emma.model, 'claude-opus-5-5');
      assert.equal(leo.model, 'claude-sonnet-5-5');
      assert.equal(leo.output_config.effort, 'high');
    } finally {
      cleanup(root);
    }
  });

  test('a scene whose POV is not in the cast is refused', () => {
    withUniverse({ 'scene.yaml': SCENE.replace('pov: Emma', 'pov: Marta') }, (root) => {
      assert.throws(() => pinakes.loadSceneSpec(path.join(root, 'scene.yaml')), /POV character 'Marta'/);
    });
  });

  test('`pinakes scene --estimate` without a key fails closed and generates nothing', () => {
    const { root } = sceneUniverse();
    try {
      const res = run(root, 'scene', path.join(root, 'scenes/kitchen/scene.yaml'), '--estimate');
      assert.equal(res.status, 1);
      assert.match(res.output, /ANTHROPIC_API_KEY/);
      assert.ok(!fs.existsSync(path.join(root, 'scenes/kitchen/moves')));
    } finally {
      cleanup(root);
    }
  });

  test('`pinakes scene --stage brief` writes the briefs and nothing after them', () => {
    const { root, dir } = sceneUniverse();
    try {
      const res = run(root, 'scene', path.join(dir, 'scene.yaml'), '--stage', 'brief');
      assert.equal(res.status, 0, res.output);
      assert.ok(fs.existsSync(path.join(dir, 'briefs/emma.md')));
      assert.ok(!fs.existsSync(path.join(dir, 'moves')));
    } finally {
      cleanup(root);
    }
  });
});

describe('Scene files: knows', () => {
  const SCENE = `id: pivot
story: 01_book
chapter: 1
asOf: "2026-10-01"
pov: Emma
setup: Emma plates dinner; Leo is at the table.
characters:
  - name: Emma
  - name: Leo
    knows: The complaint named the walk-in cooler by name.
`;

  test("goes into that character's brief and scorer only, never the others' or the handoff", async () => {
    const root = makeUniverse({ 'scenes/pivot/scene.yaml': SCENE });
    const scenePath = path.join(root, 'scenes/pivot/scene.yaml');
    const dir = path.join(root, 'scenes/pivot');
    try {
      const { client, creates } = fakeClient();
      const mock = new pinakes.MockDecisionScorer();
      const contexts: string[] = [];
      const scorer: pinakes.DecisionScorer = {
        name: 'capture',
        async score(request) {
          contexts.push(request.context);
          return mock.score(request);
        },
      };
      const res = await pinakes.runScene({ universe: root, scenePath, writerClient: client, scorer });
      assert.equal(res.ok, true, res.errors.join('\n'));

      const leoBrief = fs.readFileSync(path.join(dir, 'briefs/leo.md'), 'utf-8');
      const emmaBrief = fs.readFileSync(path.join(dir, 'briefs/emma.md'), 'utf-8');
      assert.match(leoBrief, /Only you know this going in[\s\S]*walk-in cooler by name/);
      assert.doesNotMatch(emmaBrief, /walk-in cooler/);
      // Each writer request carries only its own brief.
      const sent = creates.map((c) => JSON.stringify(c.messages));
      assert.equal(sent.filter((m) => m.includes('walk-in cooler')).length, 1);

      // The scorer saw it once, for Leo, and the narrator never does.
      assert.equal(contexts.filter((c) => c.includes('walk-in cooler')).length, 1);
      assert.doesNotMatch(fs.readFileSync(path.join(dir, 'handoff.md'), 'utf-8'), /walk-in cooler/);
    } finally {
      cleanup(root);
    }
  });
});

describe('codex-relative-time', () => {
  const REGISTRY = `characters:
  - id: char.emma
    type: character
    displayName: Emma
    sourceFile: codex/characters/emma.md
  - id: char.leo
    type: character
    displayName: Leo
places:
  - id: place.bar
    type: place
    displayName: The Bar
`;
  const CODEX = `# Emma

## Overview

She moved to Brooklyn three weeks ago. Olivia hired her to teach the next week.

## Secrets

She has been lying about it lately.

## Present

**Held:** Her side income dried up a few months ago.
`;

  test('flags clock-relative phrases the bundle shows, and nothing it withholds', () => {
    withUniverse({ 'codex/entities.yaml': REGISTRY, 'codex/characters/emma.md': CODEX }, (root) => {
      appendConfig(root, `context:\n  codex:\n    include: [Overview, Present]\n    excludeParagraphs: ["**Held"]\n`);
      const { diagnostics } = pinakes.lint(root);
      const hits = diagnostics.filter((d) => d.rule === 'codex-relative-time');
      assert.equal(hits.length, 1, JSON.stringify(hits));
      assert.match(hits[0].message, /'three weeks ago' under 'Overview'/);
      assert.equal(hits[0].severity, 'warning');
      assert.equal(hits[0].line, 5);
    });
  });

  test('flags a span counted up to now', () => {
    const codex = `# Emma\n\n## Overview\n\nShe has lived in Brooklyn for about eight years now.\n`;
    withUniverse({ 'codex/entities.yaml': REGISTRY, 'codex/characters/emma.md': codex }, (root) => {
      appendConfig(root, `context:\n  codex:\n    include: [Overview]\n`);
      const hits = pinakes.lint(root).diagnostics.filter((d) => d.rule === 'codex-relative-time');
      assert.equal(hits.length, 1, JSON.stringify(hits));
      assert.match(hits[0].message, /'eight years now' under 'Overview'/);
    });
  });

  test('stays quiet when the codex shows nothing', () => {
    withUniverse({ 'codex/entities.yaml': REGISTRY, 'codex/characters/emma.md': CODEX }, (root) => {
      const { diagnostics } = pinakes.lint(root);
      assert.equal(diagnostics.filter((d) => d.rule === 'codex-relative-time').length, 0);
    });
  });
});

describe('chapter horizon', () => {
  // Chapters 2 and 3 share a date. A bundle for Ch 2 must not show Ch 3.
  const files: Files = {
    'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30', extra: 'registers:\n  Emma: "private"\n' }),
    'stories/01_book/chapters/02_two.md': chapter({ num: 2, date: '2026-10-01', extra: 'registers:\n  Emma: "public"\n' }),
    'stories/01_book/chapters/03_three.md': chapter({ num: 3, date: '2026-10-01', extra: 'registers:\n  Emma: "under-pressure"\n' }),
  };

  test('without a chapter, the date alone lets in every chapter on that day', () => {
    withUniverse(files, (root) => {
      const { bundle } = pinakes.context(root, 'Emma', '2026-10-01');
      assert.ok(bundle);
      assert.deepEqual(bundle.history.scenes.map((s) => s.id), ['scene.book1.ch1', 'scene.book1.ch2', 'scene.book1.ch3']);
    });
  });

  test('with a chapter, nothing from that chapter on reaches history, and no later state', () => {
    withUniverse(files, (root) => {
      const { bundle, errors } = pinakes.context(root, 'Emma', '2026-10-01', { story: '01_book', chapter: 2 });
      assert.deepEqual(errors, []);
      assert.ok(bundle);
      assert.deepEqual(bundle.history.scenes.map((s) => s.id), ['scene.book1.ch1']);
      assert.deepEqual(bundle.short.map((s) => s.register), ['public']);
    });
  });

  test('a scene brief cuts by its chapter', () => {
    withUniverse(files, (root) => {
      const { bundles, errors } = pinakes.briefBundles(root, {
        story: '01_book',
        chapter: 2,
        asOf: '2026-10-01',
        characters: ['Emma'],
        sceneSetup: 'Emma opens the door.',
      });
      assert.deepEqual(errors, []);
      assert.doesNotMatch(bundles[0].contextMarkdown, /Chapter 3|under-pressure/);
      assert.match(bundles[0].contextMarkdown, /Chapter 1/);
    });
  });

  test('a chapter without a story to place it fails closed', () => {
    withUniverse(files, (root) => {
      const { bundle, errors } = pinakes.context(root, 'Emma', '2026-10-01', { chapter: 2 });
      assert.equal(bundle, undefined);
      assert.match(errors.join('\n'), /needs the story/);
    });
  });
});

describe('Scene Mode 2.4 improvements', () => {
  test('editing intent after sample preserves stagesRun in manifest', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-intent-hash');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      const writeYaml = (intent: string) =>
        fs.writeFileSync(
          scenePath,
          `id: intent-hash
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma and Leo meet at the bar.
intent: ${intent}
characters:
  - name: Emma
  - name: Leo
`,
          'utf-8'
        );
      writeYaml('Initial intent.');
      const first = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: fakeClient().client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(first.ok, true, first.errors.join('; '));
      assert.deepEqual(first.manifest?.stagesRun, ['brief', 'moves', 'sample', 'compose', 'draft']);
      const firstSpecHash = first.manifest?.specHash;
      const firstIntentHash = first.manifest?.intentHash;

      // Update only intent and re-run compose: specHash and stagesRun stay intact.
      writeYaml('Refined intent after reading the draws.');
      const second = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['compose'],
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(second.ok, true, second.errors.join('; '));
      assert.equal(second.manifest?.specHash, firstSpecHash);
      assert.notEqual(second.manifest?.intentHash, firstIntentHash);
      assert.deepEqual(second.manifest?.stagesRun, ['brief', 'moves', 'sample', 'compose', 'draft']);
      assert.match(fs.readFileSync(path.join(dir, 'handoff.md'), 'utf-8'), /Refined intent after reading the draws/);
    } finally {
      cleanup(root);
    }
  });

  test('writer prompt uses moves-only contract matching MOVES_OUTPUT_SCHEMA', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-contract');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: contract
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma enters the bar.
characters:
  - name: Emma
`,
        'utf-8'
      );
      const fake = fakeClient();
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['brief', 'moves'],
        writerClient: fake.client,
      });
      assert.equal(res.ok, true, res.errors.join('; '));
      assert.equal(fake.creates.length, 1);
      const sent = String(fake.creates[0].messages?.[0]?.content ?? '');
      assert.match(sent, /single "moves" array/);
      assert.doesNotMatch(sent, /"character": "<character name or id>"/);
    } finally {
      cleanup(root);
    }
  });

  test('writingGuideMode: path writes a pointer instead of embedding the guide', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
      'lore/guide.md': '# Guide\n\nUNIQUE_GUIDE_BODY_SENTINEL\n',
    });
    try {
      const dir = path.join(root, 'scenes/ch02-guide');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: guide
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma enters the bar.
writingGuide: lore/guide.md
writingGuideMode: path
characters:
  - name: Emma
`,
        'utf-8'
      );
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: fakeClient().client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(res.ok, true, res.errors.join('; '));
      const md = fs.readFileSync(path.join(dir, 'handoff.md'), 'utf-8');
      assert.match(md, /Read `lore\/guide\.md` before drafting\./);
      assert.doesNotMatch(md, /UNIQUE_GUIDE_BODY_SENTINEL/);
    } finally {
      cleanup(root);
    }
  });

  test('compose warns on overlapping physical tells across in-room characters', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-tells');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: tells
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma and Leo sit at the table.
characters:
  - name: Emma
  - name: Leo
`,
        'utf-8'
      );
      const dupTellMoves = {
        moves: [
          { id: 'A', tactic: 'direct', notice: 'n', say: 'Hi.', holdBack: 'h', physicalTell: 'Taps two fingers on the table edge.' },
          { id: 'B', tactic: 'warm', notice: 'n', say: 'Hey.', holdBack: 'h', physicalTell: 'Taps one finger on the table edge.' },
          { id: 'C', tactic: 'guarded', notice: 'n', say: 'Yo.', holdBack: 'h', physicalTell: 'Taps fingers against the table edge.' },
        ],
      };
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: fakeClient(() => okReply(dupTellMoves)).client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(res.ok, true, res.errors.join('; '));
      assert.ok(
        res.warnings.some((w) => w.includes('Overlapping physical tells') && w.includes('Emma') && w.includes('Leo')),
        `expected overlap warning, got: ${JSON.stringify(res.warnings)}`
      );
      assert.match(fs.readFileSync(path.join(dir, 'handoff.md'), 'utf-8'), /Overlapping physical tells/);
    } finally {
      cleanup(root);
    }
  });

  test('after: runs in topological waves and passes only observable surface to reactive briefs', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-waves');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: waves
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma and Leo meet at the bar.
intent: SECRET_INTENT_MARKER
characters:
  - name: Emma
    knows: EMMA_PRIVATE_KNOWS_MARKER
  - name: Leo
    after: [Emma]
`,
        'utf-8'
      );
      const emmaMoves = {
        moves: [
          { id: 'A', tactic: 'EMMA_TACTIC_SECRET', notice: 'EMMA_NOTICE_SECRET', say: 'EMMA_SPOKEN_LINE', holdBack: 'EMMA_HOLDBACK_SECRET', physicalTell: 'EMMA_VISIBLE_TELL' },
          { id: 'B', tactic: 'EMMA_TACTIC_SECRET', notice: 'EMMA_NOTICE_SECRET', say: 'EMMA_SPOKEN_LINE', holdBack: 'EMMA_HOLDBACK_SECRET', physicalTell: 'EMMA_VISIBLE_TELL' },
          { id: 'C', tactic: 'EMMA_TACTIC_SECRET', notice: 'EMMA_NOTICE_SECRET', say: 'EMMA_SPOKEN_LINE', holdBack: 'EMMA_HOLDBACK_SECRET', physicalTell: 'EMMA_VISIBLE_TELL' },
        ],
      };
      const fake = fakeClient((params) => {
        const prompt = String(params.messages?.[0]?.content ?? '');
        return okReply(prompt.includes('Brief Input — Emma') ? emmaMoves : { moves: MOVES });
      });
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['brief', 'moves', 'sample', 'compose'],
        writerClient: fake.client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(res.ok, true, res.errors.join('; '));
      assert.equal(fake.creates.length, 2);
      const leoPrompt = String(fake.creates[1].messages?.[0]?.content ?? '');
      assert.match(leoPrompt, /Already happened in this scene/);
      assert.match(leoPrompt, /EMMA_SPOKEN_LINE/);
      assert.match(leoPrompt, /EMMA_VISIBLE_TELL/);
      // Firewall: Leo must never see Emma's interiority, knows, or scene intent.
      assert.doesNotMatch(leoPrompt, /EMMA_TACTIC_SECRET|EMMA_NOTICE_SECRET|EMMA_HOLDBACK_SECRET|EMMA_PRIVATE_KNOWS_MARKER|SECRET_INTENT_MARKER/);
    } finally {
      cleanup(root);
    }
  });

  test('context.recentScenes surfaces same-book post-stretch POV summaries without leaking to non-POV', () => {
    const ch1 = `---
chapter: 1
title: "Chapter 1"
date: "2026-10-01"
location: ["The Bar"]
pov: Emma
characters_present: [Emma, Leo]
beat_purpose: "Emma noticed the empty jar without saying a word."
---
Body of chapter 1.
`;
    const ch2 = `---
chapter: 2
title: "Chapter 2"
date: "2026-10-01"
location: ["The Bar"]
pov: Emma
characters_present: [Emma, Leo]
---
Body of chapter 2.
`;
    const files: Files = {
      'stories/01_book/chapters/01_one.md': ch1,
      'stories/01_book/chapters/02_two.md': ch2,
    };
    withUniverse(files, (root) => {
      appendConfig(root, 'context:\n  recentScenes:\n    mode: pov-only\n');
      const emmaCtx = pinakes.context(root, 'Emma', '2026-10-01', { story: '01_book', chapter: 2 });
      assert.deepEqual(emmaCtx.errors, []);
      assert.equal(emmaCtx.bundle?.history.scenes[0]?.summary, 'Emma noticed the empty jar without saying a word.');

      // Leo was present in Ch 1, but Emma was POV: Leo must not see Emma's beat_purpose.
      const leoCtx = pinakes.context(root, 'Leo', '2026-10-01', { story: '01_book', chapter: 2 });
      assert.deepEqual(leoCtx.errors, []);
      assert.equal(leoCtx.bundle?.history.scenes[0]?.summary, undefined);
    });
  });
});

describe('Scene Mode 2.5: draft stage', () => {
  const okProse = (text: string) => ({
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text }],
    usage: { input_tokens: 5000, output_tokens: 2000 },
  });

  test('drafts prose from handoff, loads writingGuide even in path mode, includes prior chapter, and firewalls non-POV knows', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }).replace(
        'Body of chapter 1.',
        'PRIOR_CHAPTER_CADENCE_SENTINEL: Emma closed the oven door.'
      ),
      'lore/guide.md': '# Writing Guide\n\nWRITING_GUIDE_BODY_SENTINEL\n',
    });
    try {
      const dir = path.join(root, 'scenes/ch02-draft');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: draft-test
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma and Leo meet at the bar.
intent: NARRATOR_INTENT_SENTINEL
writingGuide: lore/guide.md
writingGuideMode: path
characters:
  - name: Emma
  - name: Leo
    knows: LEO_PRIVATE_KNOWS_SENTINEL
`,
        'utf-8'
      );
      const writer = fakeClient();
      const drafter = fakeClient(() => okProse('Emma slid onto the stool and looked at Leo.'));
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: writer.client,
        drafterClient: drafter.client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(res.ok, true, res.errors.join('; '));
      assert.equal(drafter.creates.length, 1);
      const draftPrompt = String(drafter.creates[0].messages?.[0]?.content ?? '');
      // Sees intent, writing guide body (even though handoff used path mode), and prior chapter prose.
      assert.match(draftPrompt, /NARRATOR_INTENT_SENTINEL/);
      assert.match(draftPrompt, /WRITING_GUIDE_BODY_SENTINEL/);
      assert.match(draftPrompt, /PRIOR_CHAPTER_CADENCE_SENTINEL/);
      // Never sees non-POV `knows`.
      assert.doesNotMatch(draftPrompt, /LEO_PRIVATE_KNOWS_SENTINEL/);
      assert.equal(fs.readFileSync(path.join(dir, 'draft.md'), 'utf-8'), 'Emma slid onto the stool and looked at Leo.\n');
      assert.equal(res.manifest?.draft?.source, 'drafter');
      assert.equal(res.manifest?.draft?.model, 'claude-opus-5-5');
      assert.equal(res.manifest?.draft?.usage?.outputTokens, 2000);
      assert.deepEqual(res.manifest?.stagesRun, ['brief', 'moves', 'sample', 'compose', 'draft']);
    } finally {
      cleanup(root);
    }
  });

  test('preserves draft.md on disk and fails closed if handoff.md changed since drafting', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-resume');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: resume
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma enters the bar.
intent: First intent.
characters:
  - name: Emma
`,
        'utf-8'
      );
      const drafter = fakeClient(() => okProse('First draft.'));
      const first = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: fakeClient().client,
        drafterClient: drafter.client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(first.ok, true, first.errors.join('; '));

      // Running draft again keeps draft.md without calling the API.
      const noCall = fakeClient(() => {
        throw new Error('drafter should not be called');
      });
      const second = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['draft'],
        drafterClient: noCall.client,
      });
      assert.equal(second.ok, true, second.errors.join('; '));
      assert.equal(noCall.creates.length, 0);

      // Updating intent + recomposing invalidates draft.md until deleted.
      fs.writeFileSync(scenePath, fs.readFileSync(scenePath, 'utf-8').replace('First intent.', 'Updated intent.'));
      const recomposed = await pinakes.runScene({ universe: root, scenePath, stages: ['compose'] });
      assert.equal(recomposed.ok, true, recomposed.errors.join('; '));
      const stale = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['draft'],
        drafterClient: noCall.client,
      });
      assert.equal(stale.ok, false);
      assert.match(stale.errors.join('\n'), /older handoff/);
    } finally {
      cleanup(root);
    }
  });

  test('fails closed if drafted prose leaks an active held secret', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    appendConfig(
      root,
      `probabilistic:
  heldSecrets:
    - id: emma-secret
      description: "Emma's secret side gig"
      terms: ["OnlyFans"]
`
    );
    try {
      const dir = path.join(root, 'scenes/ch02-leak');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: leak
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma enters the bar.
characters:
  - name: Emma
`,
        'utf-8'
      );
      const drafter = fakeClient(() => okProse('Emma casually mentioned her OnlyFans to the bartender.'));
      const res = await pinakes.runScene({
        universe: root,
        scenePath,
        writerClient: fakeClient().client,
        drafterClient: drafter.client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(res.ok, false);
      assert.match(res.errors.join('\n'), /matched active held-secret/);
      assert.equal(fs.existsSync(path.join(dir, 'draft.md')), false);
    } finally {
      cleanup(root);
    }
  });

  test('estimates draft cost with --stage draft --estimate without calling messages.create', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-est');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      fs.writeFileSync(
        scenePath,
        `id: est
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma enters the bar.
characters:
  - name: Emma
`,
        'utf-8'
      );
      const prep = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['brief', 'moves', 'sample', 'compose'],
        writerClient: fakeClient().client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(prep.ok, true, prep.errors.join('; '));

      const estClient = fakeClient(() => {
        throw new Error('should not generate during estimate');
      });
      const est = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['draft'],
        estimate: true,
        drafterClient: estClient.client,
      });
      assert.equal(est.ok, true, est.errors.join('; '));
      assert.equal(estClient.creates.length, 0);
      assert.equal(estClient.counts.length, 1);
      assert.equal(est.draftEstimate?.inputTokens, 1000);
      assert.equal(est.draftEstimate?.outputTokens, pinakes.ESTIMATED_DRAFT_OUTPUT_TOKENS);
    } finally {
      cleanup(root);
    }
  });
});

describe('draft: prior chapters and the writing guide fail closed', () => {
  const okProse = (text: string) => ({
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text }],
    usage: { input_tokens: 5000, output_tokens: 2000 },
  });
  type Handoff = pinakes.DraftSceneOptions['handoff'];
  const handoff = (extra: Partial<Handoff> = {}): Handoff => {
    const root = makeUniverse({});
    try {
      const composed = pinakes.composeNarrator(root, {
        povCharacter: 'Emma',
        sceneSetup: 'Emma enters the bar.',
        winningMoves: [{ character: 'Emma', move: { ...MOVES[0], id: 'A' as const } }],
        book: 'book1',
        chapter: 2,
        asOf: '2026-10-01',
      });
      assert.deepEqual(composed.errors, []);
      return { ...composed.bundle!, ...extra };
    } finally {
      cleanup(root);
    }
  };
  const noCall = () =>
    fakeClient(() => {
      throw new Error('drafter should not be called');
    });

  // The draft stage used to match the story with a silent fallback to no prior
  // chapters, so a typo in `story:` drafted without the book's voice and said nothing.
  test('a scene whose story matches nothing fails the draft stage instead of drafting without prior chapters', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const dir = path.join(root, 'scenes/ch02-typo');
      fs.mkdirSync(dir, { recursive: true });
      const scenePath = path.join(dir, 'scene.yaml');
      const spec = `id: typo
story: 01_book
chapter: 2
asOf: "2026-10-01"
pov: Emma
setup: Emma enters the bar.
characters:
  - name: Emma
`;
      fs.writeFileSync(scenePath, spec, 'utf-8');
      const first = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['brief', 'moves', 'sample', 'compose'],
        writerClient: fakeClient().client,
        scorer: new pinakes.MockDecisionScorer(),
      });
      assert.equal(first.ok, true, first.errors.join('; '));

      fs.writeFileSync(scenePath, spec.replace('story: 01_book', 'story: 01_bok'), 'utf-8');
      const drafter = noCall();
      const res = await pinakes.runScene({ universe: root, scenePath, stages: ['draft'], drafterClient: drafter.client });
      assert.equal(res.ok, false);
      assert.match(res.errors.join('\n'), /story '01_bok' did not match any story directory/);
      assert.equal(drafter.creates.length, 0);
      assert.equal(fs.existsSync(path.join(dir, 'draft.md')), false);

      const est = await pinakes.runScene({
        universe: root,
        scenePath,
        stages: ['draft'],
        estimate: true,
        drafterClient: drafter.client,
      });
      assert.equal(est.ok, false);
      assert.match(est.errors.join('\n'), /did not match any story directory/);
    } finally {
      cleanup(root);
    }
  });

  test('draftScene: an ambiguous story, or a chapter that is not a number, is an error', async () => {
    const root = makeUniverse({
      'stories/02_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const drafter = noCall();
      const ambiguous = await pinakes.draftScene(root, { handoff: handoff(), story: 'book', client: drafter.client });
      assert.equal(ambiguous.ok, false);
      assert.match(ambiguous.errors.join('\n'), /more than one story/);

      const prologue = await pinakes.draftScene(root, { handoff: handoff({ chapter: 'prologue' }), client: drafter.client });
      assert.equal(prologue.ok, false);
      assert.match(prologue.errors.join('\n'), /isn't a number/);
      assert.equal(drafter.creates.length, 0);

      // priorChapters: 0 is the way out, and then neither is needed.
      const drafted = fakeClient(() => okProse('Emma sat.'));
      const none = await pinakes.draftScene(root, {
        handoff: handoff({ chapter: 'prologue' }),
        priorChapters: 0,
        client: drafted.client,
      });
      assert.equal(none.ok, true, none.errors.join('; '));
      assert.equal(none.draft, 'Emma sat.\n');
    } finally {
      cleanup(root);
    }
  });

  test('draftScene: an exact book key wins over a substring, and sends that book\'s prose', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }).replace('Body of chapter 1.', 'BOOK_ONE_PROSE'),
      'stories/10_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }).replace('Body of chapter 1.', 'BOOK_TEN_PROSE'),
    });
    try {
      const drafter = fakeClient(() => okProse('Emma sat.'));
      const res = await pinakes.draftScene(root, { handoff: handoff(), client: drafter.client });
      assert.equal(res.ok, true, res.errors.join('; '));
      const prompt = String(drafter.creates[0].messages[0].content);
      assert.match(prompt, /BOOK_ONE_PROSE/);
      assert.doesNotMatch(prompt, /BOOK_TEN_PROSE/);
    } finally {
      cleanup(root);
    }
  });

  test('draftScene: a writing guide the handoff names but that cannot be read is an error', async () => {
    const root = makeUniverse({});
    try {
      const drafter = noCall();
      const res = await pinakes.draftScene(root, {
        handoff: handoff({ writingGuide: { path: 'lore/missing.md' } }),
        priorChapters: 0,
        client: drafter.client,
      });
      assert.equal(res.ok, false);
      assert.match(res.errors.join('\n'), /lore\/missing\.md/);
      assert.equal(drafter.creates.length, 0);
    } finally {
      cleanup(root);
    }
  });
});

describe('MCP pinakes_draft', () => {
  const okProse = (text: string) => ({
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text }],
    usage: { input_tokens: 5000, output_tokens: 2000 },
  });

  test('is offered only in author mode, and only when the host supplies a drafter client', () => {
    const root = makeUniverse({});
    try {
      const names = (opts: Partial<ConstructorParameters<typeof pinakes.PinakesMcpServer>[0]>) =>
        new pinakes.PinakesMcpServer({ mode: 'author', getUniverse: () => pinakes.openUniverse(root), ...opts })
          .listTools()
          .map((t) => t.name);
      const client = () => fakeClient().client;
      assert.ok(names({ getDrafterClient: client }).includes('pinakes_draft'));
      assert.ok(!names({}).includes('pinakes_draft'));
      assert.ok(!names({ mode: 'scene', getDrafterClient: client }).includes('pinakes_draft'));
    } finally {
      cleanup(root);
    }
  });

  test('drafts from a composed handoff, and reports a missing key as a tool error', async () => {
    const root = makeUniverse({
      'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
    });
    try {
      const universe = () => pinakes.openUniverse(root);
      const composed = pinakes.composeNarrator(root, {
        povCharacter: 'Emma',
        sceneSetup: 'Emma enters the bar.',
        winningMoves: [{ character: 'Emma', move: { ...MOVES[0], id: 'A' as const } }],
        book: 'book1',
        chapter: 2,
        asOf: '2026-10-01',
      });
      assert.deepEqual(composed.errors, []);
      const drafter = fakeClient(() => okProse('Emma sat at the bar.'));
      const server = new pinakes.PinakesMcpServer({ mode: 'author', getUniverse: universe, getDrafterClient: () => drafter.client });
      const res = await server.callTool('pinakes_draft', { handoff: composed.bundle });
      assert.equal(res.isError, undefined, res.content[0].text);
      assert.equal(res.content[0].text.trim(), 'Emma sat at the bar.');

      const keyless = new pinakes.PinakesMcpServer({
        mode: 'author',
        getUniverse: universe,
        getDrafterClient: () => {
          throw new Error('No drafter key: set ANTHROPIC_API_KEY (probabilistic.drafter.apiKeyEnv).');
        },
      });
      const err = await keyless.callTool('pinakes_draft', { handoff: composed.bundle });
      assert.equal(err.isError, true);
      assert.match(err.content[0].text, /No drafter key/);

      const bad = await server.callTool('pinakes_draft', { handoff: { nope: true } });
      assert.equal(bad.isError, true);
    } finally {
      cleanup(root);
    }
  });
});

// The draft stage built its client with createWriterClient, whose missing-key
// message names probabilistic.writer.apiKeyEnv: an author who had set the
// drafter's own variable was told to fix the move writer's.
test('pinakes draft without a key names the drafter setting, not the writer', async () => {
  const root = makeUniverse({
    'stories/01_book/chapters/01_one.md': chapter({ num: 1, date: '2026-09-30' }),
  });
  appendConfig(root, 'probabilistic:\n  drafter:\n    apiKeyEnv: PINAKES_TEST_UNSET_DRAFTER_KEY\n');
  try {
    const dir = path.join(root, 'scenes/ch02-key');
    fs.mkdirSync(dir, { recursive: true });
    const scenePath = path.join(dir, 'scene.yaml');
    fs.writeFileSync(
      scenePath,
      'id: key\nstory: 01_book\nchapter: 2\nasOf: "2026-10-01"\npov: Emma\nsetup: Emma enters the bar.\ncharacters:\n  - name: Emma\n',
      'utf-8'
    );
    const composed = await pinakes.runScene({
      universe: root,
      scenePath,
      stages: ['brief', 'moves', 'sample', 'compose'],
      writerClient: fakeClient().client,
      scorer: new pinakes.MockDecisionScorer(),
    });
    assert.equal(composed.ok, true, composed.errors.join('; '));
    const res = run(root, 'draft', scenePath);
    assert.equal(res.status, 1, res.output);
    assert.match(res.output, /No drafter key: set PINAKES_TEST_UNSET_DRAFTER_KEY \(probabilistic\.drafter\.apiKeyEnv\)/);
    assert.doesNotMatch(res.output, /probabilistic\.writer\.apiKeyEnv/);
  } finally {
    cleanup(root);
  }
});
