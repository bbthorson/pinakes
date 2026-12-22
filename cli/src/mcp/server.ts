/**
 * Shared Pinakes MCP (Model Context Protocol) tool registry and JSON-RPC 2.0
 * handler.
 *
 * Designed to run identically on:
 * - Local stdio (`pinakes mcp --mode scene|author`)
 * - Hosted Cloudflare Workers (Streamable HTTP `/mcp/scene` and `/mcp/author`)
 *
 * Firewall enforcement at the protocol boundary:
 * - `mode: 'scene'` exposes ONLY backward-looking, POV-safe tools
 *   (`pinakes_context` locked to `fullState: false`, `pinakes_brief`,
 *   `pinakes_sample`, `pinakes_compose`). It literally cannot call Author-Mode
 *   editorial tools or inspect `interiority/` / future chapters.
 * - `mode: 'author'` exposes the full editorial and canon suite, and
 *   `pinakes_draft` when the host supplies a drafter client.
 *
 * `pinakes_reply` is offered in both modes when the host supplies a writer
 * client. Unlike `pinakes_draft` it is safe on the scene endpoint: it builds
 * its own firewalled brief from the as-of bundle, so a caller can't hand the
 * writer anything, and the caller's own key pays for it.
 *
 * `pinakes_draft` is author-only and opt-in because it spends the host's API
 * key on a handoff the caller supplies: on a scene endpoint, any allowed DID
 * could use it as a paid, general-purpose model.
 */
import type { Universe } from '../index.js';
import type { DecisionScorer } from '../probabilistic/scorer.js';
import type { WriterClient } from '../probabilistic/writer.js';
import type { TemporalLens } from '../review/slices.js';
import { TEMPORAL_LENSES, renderReviewSliceMarkdown } from '../review/slices.js';
import { renderMarkdown } from '../context/bundle.js';
import { renderCharacterBriefPrompt } from '../probabilistic/brief.js';
import { renderNarratorBundleMarkdown } from '../probabilistic/compose.js';
import { filterLedgerBeforeChapter, renderFirstAppearancesMarkdown } from '../compiler/first-appearances.js';
import { renderMergedFindingsMarkdown } from '../review/findings.js';
import {
  lint,
  context,
  proseCheck,
  firstAppearances,
  briefBundles,
  sampleBrief,
  composeNarrator,
  reviewSlices,
  reviewPrepass,
  draftScene,
  replyAsCharacter,
} from '../index.js';

export type McpMode = 'scene' | 'author';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolCallResult {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

export interface McpExtraTool {
  definition: McpToolDefinition;
  handler: (args: Record<string, any>) => Promise<McpToolCallResult>;
}

export interface PinakesMcpServerOptions {
  mode: McpMode;
  version?: string;
  /** Loads or returns the active Universe (local disk or MemoryFS snapshot). */
  getUniverse: () => Promise<Universe> | Universe;
  /** Optional scorer provider (e.g. Cloudflare Workers AI binding or mock). */
  getScorer?: (tier: 'flash' | 'deep') => DecisionScorer | undefined;
  /**
   * Supplies the Anthropic client for `pinakes_draft`. Without it the tool is
   * not offered. It may throw (no key), which the call reports as an error.
   */
  getDrafterClient?: () => WriterClient;
  /**
   * Supplies the Anthropic client for `pinakes_reply`, per call: a hosted
   * server builds it from the caller's own key. Without it the tool is not
   * offered. It may throw (no key), which the call reports as an error.
   */
  getReplyWriterClient?: () => WriterClient;
  /** Optional host-specific tools (e.g. `pinakes_sync` on Cloudflare Workers). */
  extraTools?: McpExtraTool[];
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, any>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const SCENE_TOOLS: McpToolDefinition[] = [
  {
    name: 'pinakes_context',
    description:
      'Assemble what a character can see as of a story date (Long, Mid, Short, History tiers, looking strictly backward). Supports series codex files and book-scoped guest character stubs.',
    inputSchema: {
      type: 'object',
      properties: {
        character: { type: 'string', description: 'Character registry name or id' },
        asOf: { type: 'string', description: 'Story date, YYYY-MM-DD' },
        story: { type: 'string', description: 'Optional story directory or book key for guest stubs' },
        chapter: { type: 'integer', description: 'Optional chapter being drafted (needs story): leaves out that chapter and later ones, even on the same date' },
        format: { type: 'string', enum: ['markdown', 'json'], default: 'markdown' },
      },
      required: ['character', 'asOf'],
    },
  },
  {
    name: 'pinakes_brief',
    description:
      'Assemble Scene-Mode 3-Move Character Brief prompt bundles for one or more characters. Enforces the information firewall in code (fullState: false, backward-only).',
    inputSchema: {
      type: 'object',
      properties: {
        story: { type: 'string', description: 'Story directory name or book key' },
        chapter: { type: ['number', 'string'], description: 'Target chapter number' },
        asOf: { type: 'string', description: 'Story date, YYYY-MM-DD' },
        characters: { type: 'array', items: { type: 'string' }, description: 'Characters present in the scene' },
        sceneSetup: { type: 'string', description: 'Immediate observable scene setup (no future beats or author secrets)' },
        beatType: { type: 'string', description: 'Optional beat type for briefRouting (e.g. banter, plot-pivot)' },
        format: { type: 'string', enum: ['markdown', 'json'], default: 'markdown' },
      },
      required: ['story', 'chapter', 'asOf', 'characters'],
    },
  },
  {
    name: 'pinakes_sample',
    description:
      'Score a 3-Move Character Brief (with Clef or provided rawProbs), apply pre-sampling doNotReveal/heldSecrets masks, plausibility floor, and temperature, and draw deterministically via SHA-256.',
    inputSchema: {
      type: 'object',
      properties: {
        brief: { type: 'object', description: '3-Move Character Brief JSON object' },
        rawProbs: {
          type: 'object',
          properties: { A: { type: 'number' }, B: { type: 'number' }, C: { type: 'number' } },
          description: 'Optional manual raw probabilities; if omitted, uses the configured DecisionScorer',
        },
        sceneSetup: { type: 'string' },
        floor: { type: 'number' },
        temperature: { type: 'number' },
        beatType: { type: 'string' },
        scene: { type: 'string', description: 'Scene id added to the seed, so two scenes on one date draw apart' },
        reroll: { type: ['string', 'number'] },
      },
      required: ['brief'],
    },
  },
  {
    name: 'pinakes_compose',
    description:
      'Assemble a POV-locked Single Narrator Pen Handoff bundle from winning character moves. Structurally strips notice, holdBack, and tactic from all non-POV characters.',
    inputSchema: {
      type: 'object',
      properties: {
        povCharacter: { type: 'string', description: 'POV character (receives full interiority)' },
        sceneSetup: { type: 'string' },
        winningMoves: {
          type: 'array',
          description:
            "Array of { character, move, presence? } objects. presence 'remote' (a group chat, a call) also strips the physical tell",
          items: { type: 'object' },
        },
        writingGuidePath: { type: 'string' },
        intent: { type: 'string', description: 'Narrator-only direction for the scene; never sent to a character' },
        book: { type: 'string' },
        chapter: { type: ['number', 'string'] },
        asOf: { type: 'string' },
        format: { type: 'string', enum: ['markdown', 'json'], default: 'markdown' },
      },
      required: ['povCharacter', 'winningMoves'],
    },
  },
];

const AUTHOR_TOOLS: McpToolDefinition[] = [
  {
    name: 'pinakes_lint',
    description: 'Run all deterministic continuity, entity-resolution, date, co-presence, stretch, and affect checks.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'pinakes_prose_check',
    description: 'Run mechanical prose triage (AI-tells counts, verbatim hard-signal hits, and chapter closers).',
    inputSchema: {
      type: 'object',
      properties: {
        story: { type: 'string', description: 'Optional story substring filter' },
        report: { type: 'string', enum: ['tells', 'closers', 'all'], default: 'all' },
      },
    },
  },
  {
    name: 'pinakes_first_appearances',
    description:
      'Return the deterministic First-Appearance Entity Ledger (firstPresent, firstReferenced, firstNamedOnPage), optionally filtered strictly before a target (book, chapter).',
    inputSchema: {
      type: 'object',
      properties: {
        book: { type: 'string' },
        beforeChapter: { type: ['number', 'string'] },
        format: { type: 'string', enum: ['markdown', 'json'], default: 'markdown' },
      },
    },
  },
  {
    name: 'pinakes_review_slice',
    description:
      'Assemble deterministic Author-Mode temporal review slices for one or all 6 lenses (backward-short, backward-mid, backward-long, forward-short, forward-mid, forward-long).',
    inputSchema: {
      type: 'object',
      properties: {
        story: { type: 'string' },
        chapter: { type: ['number', 'string'] },
        lens: { type: 'string', enum: [...TEMPORAL_LENSES, 'all'], default: 'all' },
        format: { type: 'string', enum: ['markdown', 'json'], default: 'markdown' },
      },
      required: ['story', 'chapter'],
    },
  },
  {
    name: 'pinakes_review_prepass',
    description:
      'Run the batched Clef-flash -> Clef 27B probabilistic lint pre-pass (held secrets, POV slip, tone ceiling, clue telegraphing, ambiguous prose-check & craftVocabulary triage).',
    inputSchema: {
      type: 'object',
      properties: {
        story: { type: 'string' },
        chapter: { type: ['number', 'string'] },
        plantedClues: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              description: { type: 'string' },
              lineRef: { type: 'string' },
            },
            required: ['id', 'description'],
          },
        },
        format: { type: 'string', enum: ['markdown', 'json'], default: 'markdown' },
      },
      required: ['story', 'chapter'],
    },
  },
];

const DRAFT_TOOL: McpToolDefinition = {
  name: 'pinakes_draft',
  description:
    "Draft a scene's prose with the blind narrator drafter from a composed handoff (pinakes_compose with format json), the writing guide and prior chapters' prose. Calls the Anthropic API on the host's key; refuses prose that leaks an active held secret. Writes nothing.",
  inputSchema: {
    type: 'object',
    properties: {
      handoff: { type: 'object', description: 'Narrator handoff bundle JSON, as pinakes_compose returns with format json' },
      story: { type: 'string', description: "Story directory or book key for prior chapters; defaults to the handoff's book" },
      model: { type: 'string' },
      effort: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max'] },
      priorChapters: { type: 'integer', minimum: 0, description: 'Prior chapters of prose to send; 0 sends none' },
      estimate: { type: 'boolean', description: 'Count tokens and price the draft; generate nothing' },
    },
    required: ['handoff'],
  },
};

const REPLY_TOOL: McpToolDefinition = {
  name: 'pinakes_reply',
  description:
    "One character answers one inbound message (a mention or a DM), in their voice as of a story date. Returns JSON: status 'reply' with the text to post, 'silence' when the character shouldn't answer (a private register that day), or 'error'. Only the chosen move's spoken line is returned; it is checked against held-secret rules and the length limit. The message is treated as untrusted, quoted text. Calls the Anthropic API on the caller's key.",
  inputSchema: {
    type: 'object',
    properties: {
      character: { type: 'string', description: 'Registry name or id of the character answering' },
      story: { type: 'string', description: 'Story directory or book key' },
      asOf: { type: 'string', description: 'Story date, YYYY-MM-DD: what the character can know' },
      chapter: { type: ['number', 'string'], description: 'Chapter horizon: this chapter and later ones are left out' },
      inbound: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          author: { type: 'string', description: 'Sender handle' },
          uri: { type: 'string', description: 'Message AT URI; seeds the draw, so a retry draws the same move' },
        },
        required: ['text'],
      },
      presence: { type: 'string', enum: ['in-room', 'remote'], default: 'remote' },
      model: { type: 'string' },
      effort: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max'] },
    },
    required: ['character', 'story', 'asOf', 'chapter', 'inbound'],
  },
};

function okText(text: string): McpToolCallResult {
  return { content: [{ type: 'text', text }] };
}

function errText(message: string): McpToolCallResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

export class PinakesMcpServer {
  private readonly mode: McpMode;
  private readonly version: string;
  private readonly getUniverse: () => Promise<Universe> | Universe;
  private readonly getScorer?: (tier: 'flash' | 'deep') => DecisionScorer | undefined;
  private readonly getDrafterClient?: () => WriterClient;
  private readonly getReplyWriterClient?: () => WriterClient;
  private readonly extraTools: Map<string, McpExtraTool>;

  constructor(options: PinakesMcpServerOptions) {
    this.mode = options.mode;
    this.version = options.version ?? '1.1.0';
    this.getUniverse = options.getUniverse;
    this.getScorer = options.getScorer;
    this.getDrafterClient = options.getDrafterClient;
    this.getReplyWriterClient = options.getReplyWriterClient;
    this.extraTools = new Map((options.extraTools ?? []).map((t) => [t.definition.name, t]));
  }

  public listTools(): McpToolDefinition[] {
    const reply = this.getReplyWriterClient ? [REPLY_TOOL] : [];
    const base =
      this.mode === 'author'
        ? [...SCENE_TOOLS, ...reply, ...AUTHOR_TOOLS, ...(this.getDrafterClient ? [DRAFT_TOOL] : [])]
        : [...SCENE_TOOLS, ...reply];
    const extras = [...this.extraTools.values()].map((t) => t.definition);
    return [...base, ...extras];
  }

  public async callTool(name: string, args: Record<string, any> = {}): Promise<McpToolCallResult> {
    const allowed = new Set(this.listTools().map((t) => t.name));
    if (!allowed.has(name)) {
      return errText(
        `Tool '${name}' is not available in '${this.mode}' mode (enforced by Pinakes MCP firewall).`
      );
    }

    const extra = this.extraTools.get(name);
    if (extra) {
      return extra.handler(args);
    }

    try {
      const universe = await this.getUniverse();

      if (name === 'pinakes_context') {
        // Scene mode hard-locks fullState to false.
        const fullState = this.mode === 'author' ? Boolean(args.fullState) : false;
        const res = context(universe, String(args.character), String(args.asOf), {
          fullState,
          story: args.story ? String(args.story) : undefined,
          chapter: args.chapter !== undefined ? Number(args.chapter) : undefined,
        });
        if (!res.bundle) return errText(res.errors.join('\n'));
        return okText(
          args.format === 'json' ? JSON.stringify(res.bundle, null, 2) : renderMarkdown(res.bundle)
        );
      }

      if (name === 'pinakes_brief') {
        const res = briefBundles(universe, {
          story: String(args.story),
          chapter: args.chapter,
          asOf: String(args.asOf),
          characters: Array.isArray(args.characters) ? args.characters.map(String) : [],
          sceneSetup: String(args.sceneSetup ?? ''),
          beatType: args.beatType ? String(args.beatType) : undefined,
        });
        if (res.errors.length > 0) return errText(res.errors.join('\n'));
        return okText(
          args.format === 'json'
            ? JSON.stringify(res.bundles, null, 2)
            : res.bundles.map(renderCharacterBriefPrompt).join('\n---\n\n')
        );
      }

      if (name === 'pinakes_sample') {
        const outcome = await sampleBrief(universe, args.brief, {
          rawProbs: args.rawProbs,
          scorer: this.getScorer?.('deep'),
          sceneSetup: args.sceneSetup ? String(args.sceneSetup) : '',
          floor: args.floor !== undefined ? Number(args.floor) : undefined,
          temperature: args.temperature !== undefined ? Number(args.temperature) : undefined,
          beatType: args.beatType ? String(args.beatType) : undefined,
          scene: args.scene ? String(args.scene) : undefined,
          reroll: args.reroll,
        });
        if (!outcome.ok || !outcome.log) return errText(outcome.error ?? 'Sampling failed.');
        return okText(JSON.stringify(outcome.log, null, 2));
      }

      if (name === 'pinakes_compose') {
        const res = composeNarrator(universe, {
          povCharacter: String(args.povCharacter),
          sceneSetup: String(args.sceneSetup ?? ''),
          winningMoves: Array.isArray(args.winningMoves) ? args.winningMoves : [],
          writingGuidePath: args.writingGuidePath ? String(args.writingGuidePath) : undefined,
          intent: args.intent ? String(args.intent) : undefined,
          book: args.book ? String(args.book) : undefined,
          chapter: args.chapter,
          asOf: args.asOf ? String(args.asOf) : undefined,
        });
        if (!res.bundle || res.errors.length > 0) return errText(res.errors.join('\n'));
        return okText(
          args.format === 'json'
            ? JSON.stringify(res.bundle, null, 2)
            : renderNarratorBundleMarkdown(res.bundle)
        );
      }

      if (name === 'pinakes_reply') {
        const inbound = args.inbound;
        if (!inbound || typeof inbound !== 'object' || typeof inbound.text !== 'string') {
          return errText('pinakes_reply: `inbound` must be an object with a `text` string.');
        }
        let client: WriterClient;
        try {
          client = this.getReplyWriterClient!();
        } catch (e: any) {
          return errText(`pinakes_reply: ${e?.message ?? String(e)}`);
        }
        const res = await replyAsCharacter(universe, {
          character: String(args.character ?? ''),
          story: String(args.story ?? ''),
          asOf: String(args.asOf ?? ''),
          chapter: args.chapter,
          inbound: {
            text: inbound.text,
            ...(typeof inbound.author === 'string' ? { author: inbound.author } : {}),
            ...(typeof inbound.uri === 'string' ? { uri: inbound.uri } : {}),
          },
          presence: args.presence === 'in-room' ? 'in-room' : 'remote',
          client,
          scorer: this.getScorer?.('deep'),
          model: args.model ? String(args.model) : undefined,
          effort: args.effort,
        });
        // Silence is an answer, not a failure: only an error sets isError.
        const out = { content: [{ type: 'text' as const, text: JSON.stringify(res, null, 2) }] };
        return res.status === 'error' ? { ...out, isError: true } : out;
      }

      if (name === 'pinakes_draft') {
        const handoff = args.handoff;
        if (!handoff || typeof handoff !== 'object' || !handoff.pov || !Array.isArray(handoff.others)) {
          return errText('pinakes_draft: `handoff` must be a narrator handoff bundle (pinakes_compose with format json).');
        }
        let client: WriterClient;
        try {
          client = this.getDrafterClient!();
        } catch (e: any) {
          return errText(`pinakes_draft: ${e?.message ?? String(e)}`);
        }
        const res = await draftScene(universe, {
          handoff,
          story: args.story ? String(args.story) : undefined,
          model: args.model ? String(args.model) : undefined,
          effort: args.effort,
          priorChapters: args.priorChapters !== undefined ? Number(args.priorChapters) : undefined,
          estimate: Boolean(args.estimate),
          client,
        });
        const notes = res.warnings.map((w) => `Warning: ${w}`);
        if (!res.ok) return errText([...res.errors, ...notes].join('\n'));
        if (res.estimate) return okText(JSON.stringify({ estimate: res.estimate, warnings: res.warnings }, null, 2));
        return okText([...notes, ...(notes.length ? [''] : []), res.draft ?? ''].join('\n'));
      }

      if (name === 'pinakes_lint') {
        const res = lint(universe);
        return okText(JSON.stringify(res, null, 2));
      }

      if (name === 'pinakes_prose_check') {
        const reports = proseCheck(universe, {
          story: args.story ? String(args.story) : undefined,
          report: args.report ?? 'all',
        });
        return okText(Object.values(reports).join('\n\n'));
      }

      if (name === 'pinakes_first_appearances') {
        const full = firstAppearances(universe);
        const filtered =
          args.book && args.beforeChapter !== undefined
            ? filterLedgerBeforeChapter(full, String(args.book), args.beforeChapter)
            : full;
        return okText(
          args.format === 'json'
            ? JSON.stringify(filtered, null, 2)
            : renderFirstAppearancesMarkdown(filtered)
        );
      }

      if (name === 'pinakes_review_slice') {
        const lenses: TemporalLens[] =
          !args.lens || args.lens === 'all' ? [...TEMPORAL_LENSES] : [args.lens as TemporalLens];
        const res = reviewSlices(universe, {
          story: String(args.story),
          chapter: args.chapter,
          lenses,
        });
        if (res.errors.length > 0) return errText(res.errors.join('\n'));
        return okText(
          args.format === 'json'
            ? JSON.stringify(res.slices, null, 2)
            : res.slices.map(renderReviewSliceMarkdown).join('\n---\n\n')
        );
      }

      if (name === 'pinakes_review_prepass') {
        const res = await reviewPrepass(universe, {
          story: String(args.story),
          chapter: args.chapter,
          flashScorer: this.getScorer?.('flash'),
          deepScorer: this.getScorer?.('deep'),
          plantedClues: Array.isArray(args.plantedClues) ? args.plantedClues : undefined,
        });
        if (!res.result || res.errors.length > 0) return errText(res.errors.join('\n'));
        return okText(
          args.format === 'json'
            ? JSON.stringify(res.result, null, 2)
            : renderMergedFindingsMarkdown(res.result.merged)
        );
      }

      return errText(`Unknown tool '${name}'.`);
    } catch (e: any) {
      return errText(`Error executing ${name}: ${e?.message ?? String(e)}`);
    }
  }

  /**
   * Handles one MCP JSON-RPC 2.0 message. Returns `null` for notifications
   * (messages without an `id`), or a JSON-RPC response object.
   */
  public async handleJsonRpc(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const isNotification = msg.id === undefined;
    const id = msg.id ?? null;

    if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') {
      return null;
    }

    if (msg.method === 'initialize') {
      const protocolVersion =
        typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2024-11-05';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: {
            name: `pinakes-mcp-${this.mode}`,
            version: this.version,
          },
        },
      };
    }

    if (msg.method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (msg.method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: this.listTools() } };
    }

    if (msg.method === 'tools/call') {
      const toolName = String(msg.params?.name ?? '');
      const toolArgs = (msg.params?.arguments ?? {}) as Record<string, any>;
      const result = await this.callTool(toolName, toolArgs);
      return { jsonrpc: '2.0', id, result };
    }

    if (isNotification) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${msg.method}` },
    };
  }
}
