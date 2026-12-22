export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface Env {
  AI: AiBinding;
  SNAPSHOTS: R2Bucket;
  AUTH_KV: KVNamespace;

  // Vars
  GITHUB_REPO?: string;
  GITHUB_REF?: string;
  /** Comma-separated DIDs allowed on both endpoints, Author and Scene. */
  PINAKES_AUTHOR_DIDS?: string;
  /** Comma-separated DIDs allowed on /mcp/scene only (a bot). */
  PINAKES_SCENE_DIDS?: string;
  /** Replaced by the two above. If set, every call is refused (auth.ts). */
  PINAKES_ALLOWED_DIDS?: string;
  /** This deployment's DID, the `aud` tokens must name. Defaults to did:web of the host. */
  PINAKES_SERVICE_DID?: string;
  MAX_DAILY_CLEF_CALLS?: string;
  /** Daily Clef cap per caller DID, under the global one. Unset or 0: none. */
  MAX_DAILY_CLEF_CALLS_PER_DID?: string;

  // Secrets (`wrangler secret put`)
  /** Reads the universe repo, for sync and the webhook. Needed for a private repo. */
  GITHUB_TOKEN?: string;
  GITHUB_WEBHOOK_SECRET?: string;
}

export interface AuthSession {
  /** The caller's DID, verified. */
  subject: string;
}

export interface RepoSnapshot {
  repo: string;
  ref: string;
  sha: string;
  syncedAt: string;
  files: Record<string, string>;
}
