/**
 * Scene files: the schema, what running one records (the manifest), and the
 * text each character's brief and scorer get. No I/O beyond reading the scene
 * file itself; the stages that write live in scene-stages/.
 */
import crypto from 'node:crypto';
import path from 'path';
import YAML from 'yaml';
import { z } from 'zod';
import { nodeFS, writableNodeFS } from '../fs.js';
export const LockedMoveSchema = z.object({
    tactic: z.string().min(1),
    notice: z.string().default(''),
    say: z.string().min(1),
    holdBack: z.string().default(''),
    physicalTell: z.string().default(''),
});
/**
 * A scene file: everything one scene's brief, moves, sample and compose
 * stages need, in one place. Its outputs are written next to it (or into
 * `sceneFs` when running in memory).
 */
export const SceneSpecSchema = z
    .object({
    /** Goes into every character's seed, so two scenes on one date draw apart. */
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'lowercase letters, digits and hyphens'),
    /** Story directory, matched as `pinakes brief --story` matches it. */
    story: z.string(),
    book: z.string().optional(),
    chapter: z.union([z.number().int().positive(), z.string()]),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'),
    pov: z.string(),
    beatType: z.string().optional(),
    /** Scene setup text. Give this or `setupFile`. */
    setup: z.string().optional(),
    /** Scene setup file, relative to the scene file. */
    setupFile: z.string().optional(),
    /**
     * Where the scene should land, for the narrator only: it goes into the
     * handoff and never into a brief, the writer's request or the scorer.
     * Give this or `intentFile`.
     */
    intent: z.string().optional(),
    /** Intent file, relative to the scene file. */
    intentFile: z.string().optional(),
    reroll: z.union([z.string(), z.number()]).optional(),
    scorer: z.enum(['clef', 'clef-flash', 'llm', 'mock']).optional(),
    floor: z.number().min(0).max(1).optional(),
    temperature: z.number().positive().optional(),
    writingGuide: z.string().optional(),
    writingGuideMode: z.enum(['embed', 'path']).optional(),
    characters: z
        .array(z.object({
        name: z.string(),
        presence: z.enum(['in-room', 'remote']).default('in-room'),
        /**
         * What this character alone knows going into the scene: a reveal
         * they bring, a fact the others don't have. It goes into their own
         * brief and their own scorer, never anyone else's brief and never
         * the handoff (their moves carry whatever they say of it).
         */
        knows: z.string().optional(),
        /**
         * Optional pre-decided move (e.g. a player's recorded reply or fixed
         * author beat). Skips brief/writer/scorer while still running
         * held-secret checks and exposing only the observable surface to
         * reactive `after:` characters and the narrator.
         */
        lockedMove: LockedMoveSchema.optional(),
        /** This character's own reroll token, over the scene's: a new draw for them and no one else. */
        reroll: z.union([z.string(), z.number()]).optional(),
        /**
         * Optional list of other characters in this scene whose winning
         * observable move (`say`, plus `physicalTell` if in-room) this
         * character hears/sees before acting. Runs in topological waves.
         */
        after: z.array(z.string()).optional(),
        /** This character's own writer model and effort, over the scene's. */
        writer: z
            .object({
            model: z.string().optional(),
            effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
        })
            .optional(),
    }))
        .min(1),
    writer: z
        .object({
        model: z.string().optional(),
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
    })
        .optional(),
    drafter: z
        .object({
        model: z.string().optional(),
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
        priorChapters: z.number().int().min(0).optional(),
        format: z.enum(['prose', 'script']).optional(),
        speakers: z
            .array(z.object({
            id: z.string().min(1),
            name: z.string().min(1),
        }))
            .optional(),
    })
        .optional(),
})
    .superRefine((v, ctx) => {
    if (!v.setup && !v.setupFile) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give `setup` or `setupFile`.' });
    }
    if (v.intent && v.intentFile) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give `intent` or `intentFile`, not both.' });
    }
    if (v.setup && v.setupFile) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give `setup` or `setupFile`, not both.' });
    }
    const names = v.characters.map((c) => c.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A character is listed twice.' });
    }
    if (!names.includes(v.pov.trim().toLowerCase())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `POV character '${v.pov}' is not in \`characters\`.` });
    }
    // Validate `after` dependencies: known cast members, no self-reference, acyclic.
    const deps = new Map();
    for (const c of v.characters) {
        const me = c.name.trim().toLowerCase();
        const list = (c.after ?? []).map((a) => a.trim().toLowerCase());
        for (const target of list) {
            if (target === me) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${c.name} cannot list itself in \`after\`.` });
            }
            else if (!names.includes(target)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${c.name} lists unknown character '${target}' in \`after\`.` });
            }
        }
        deps.set(me, list);
    }
    const state = new Map();
    const hasCycle = (node) => {
        if (state.get(node) === 'visiting')
            return true;
        if (state.get(node) === 'done')
            return false;
        state.set(node, 'visiting');
        for (const d of deps.get(node) ?? []) {
            if (names.includes(d) && hasCycle(d))
                return true;
        }
        state.set(node, 'done');
        return false;
    };
    if (names.some((n) => hasCycle(n))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Cyclic `after` dependency among characters.' });
    }
});
export const SCENE_STAGES = ['brief', 'moves', 'sample', 'compose', 'draft'];
/** Heads a character's `knows`, in their brief and their scorer's setup. */
export const KNOWS_HEADING = 'Only you know this going in; nobody else in the scene does until you say it:';
/** Added to a remote character's setup, so their moves aim at what they'd send. */
export const REMOTE_SETUP_NOTE = 'You are not in the room. You take part only through what you send (messages, a call) and when you send it; nobody there can see you.';
/** Heads the observable moves of earlier characters when a cast entry uses `after:`. */
export const AFTER_HEADING = 'Already happened in this scene (only what you could observe):';
export const sha = (text) => crypto.createHash('sha256').update(text, 'utf-8').digest('hex');
/** File-name slug for a character. */
export function characterSlug(name) {
    return name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}
/** Validates an already-parsed scene spec object and computes its spec/intent hashes. */
export function parseSceneSpec(raw, opts = {}) {
    const label = opts.label ?? 'inline scene';
    const parsed = SceneSpecSchema.safeParse(raw);
    if (!parsed.success) {
        const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'scene'}: ${i.message}`).join('; ');
        throw new Error(`Invalid scene file ${label}: ${why}`);
    }
    const spec = parsed.data;
    if (spec.setupFile && !opts.readRelative) {
        throw new Error(`Invalid scene file ${label}: \`setupFile\` cannot be resolved for an inline scene. Provide \`setup\` instead.`);
    }
    if (spec.intentFile && !opts.readRelative) {
        throw new Error(`Invalid scene file ${label}: \`intentFile\` cannot be resolved for an inline scene. Provide \`intent\` instead.`);
    }
    const setup = spec.setupFile ? opts.readRelative(spec.setupFile) : (spec.setup ?? '');
    const intent = spec.intentFile ? opts.readRelative(spec.intentFile) : (spec.intent ?? '');
    // `specHash` excludes narrator-only `intent` / `intentFile` so refining
    // intent after `sample` does not invalidate earlier stages in the manifest.
    const { intent: _i, intentFile: _if, ...characterFacingSpec } = spec;
    const specHash = sha(JSON.stringify(characterFacingSpec) + '\n---\n' + setup);
    const intentHash = sha(intent);
    return { spec, setup, intent, specHash, intentHash };
}
export function loadSceneSpec(scenePath, ufs = nodeFS) {
    const raw = ufs.readFile(scenePath);
    const isNode = ufs === nodeFS || ufs === writableNodeFS;
    const dir = isNode ? path.dirname(scenePath) : path.posix.dirname(scenePath.replace(/\\/g, '/'));
    const readRelative = (rel) => ufs.readFile(isNode ? path.resolve(dir, rel) : path.posix.resolve(dir, rel.replace(/\\/g, '/')));
    return parseSceneSpec(YAML.parse(raw), { label: scenePath, readRelative });
}
function knowsBlock(knows) {
    return knows?.trim() ? `${KNOWS_HEADING}\n${knows.trim()}` : '';
}
export function afterBlock(observed) {
    if (!observed.length)
        return '';
    const lines = observed.map((o) => o.presence === 'remote' || !o.physicalTell.trim()
        ? `- ${o.character} (remote): "${o.say}"`
        : `- ${o.character}: "${o.say}" (Physical tell: ${o.physicalTell})`);
    return `${AFTER_HEADING}\n${lines.join('\n')}`;
}
/** Partitions characters into topological waves respecting `after:` dependencies. */
export function computeWaves(characters) {
    const waves = [];
    const placed = new Set();
    let remaining = [...characters];
    while (remaining.length) {
        const wave = remaining.filter((c) => (c.after ?? []).every((dep) => placed.has(dep.trim().toLowerCase())));
        if (!wave.length)
            break;
        waves.push(wave);
        for (const c of wave)
            placed.add(c.name.trim().toLowerCase());
        remaining = remaining.filter((c) => !placed.has(c.name.trim().toLowerCase()));
    }
    return waves;
}
/** The setup one character's brief gets: the shared setup, then what's theirs. */
export function setupFor(setup, presence, knows, afterText) {
    const own = [presence === 'remote' ? REMOTE_SETUP_NOTE : '', afterText ?? '', knowsBlock(knows)].filter(Boolean);
    return own.length ? `${setup.trim()}\n\n${own.join('\n\n')}\n` : setup;
}
/**
 * The setup one character's scorer gets. Unchanged without `knows` or `after`,
 * so draws for scenes without them reproduce; with them, the scorer sees what
 * the character knows and has observed so far.
 */
export function scorerSetupFor(setup, knows, afterText) {
    const own = [afterText ?? '', knowsBlock(knows)].filter(Boolean);
    return own.length ? `${setup.trim()}\n\n${own.join('\n\n')}\n` : setup;
}
