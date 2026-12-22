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
export type McpMode = 'scene' | 'author';
export interface McpToolDefinition {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}
export interface McpToolCallResult {
    content: {
        type: 'text';
        text: string;
    }[];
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
    error?: {
        code: number;
        message: string;
        data?: unknown;
    };
}
export declare class PinakesMcpServer {
    private readonly mode;
    private readonly version;
    private readonly getUniverse;
    private readonly getScorer?;
    private readonly getDrafterClient?;
    private readonly getReplyWriterClient?;
    private readonly extraTools;
    constructor(options: PinakesMcpServerOptions);
    listTools(): McpToolDefinition[];
    callTool(name: string, args?: Record<string, any>): Promise<McpToolCallResult>;
    /**
     * Handles one MCP JSON-RPC 2.0 message. Returns `null` for notifications
     * (messages without an `id`), or a JSON-RPC response object.
     */
    handleJsonRpc(msg: JsonRpcRequest): Promise<JsonRpcResponse | null>;
}
