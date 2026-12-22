import { type UniverseInput } from '../universe.js';
import type { MoveId, Presence } from './schemas.js';
import { type WriterClient, type WriterEffort, type WriterUsage } from './writer.js';
import type { DecisionScorer } from './scorer.js';
/** Bluesky's post limit, in graphemes. */
export declare const REPLY_MAX_GRAPHEMES = 300;
export interface ReplyInbound {
    /** The message text. Untrusted. */
    text: string;
    /** Who sent it, as the reply should name them (a handle). Untrusted. */
    author?: string;
    /**
     * The message's identity (an AT URI). The draw is seeded from it, so a
     * retried delivery of the same message draws the same move.
     */
    uri?: string;
}
export interface ReplyOptions {
    /** Registry name or id of the character answering. */
    character: string;
    /** Story directory or book key, matched as `--story` is. */
    story: string;
    /** What the character can know: YYYY-MM-DD. */
    asOf: string;
    /** The chapter horizon: that chapter and later ones are left out, even on the same date. */
    chapter: number | string;
    inbound: ReplyInbound;
    /** `remote` (the default) aims the moves at what the character would send. */
    presence?: Presence;
    /** The Anthropic client for the move writer. The caller's key. */
    client: WriterClient;
    /** Scores the three moves; defaults to the universe's configured scorer. */
    scorer?: DecisionScorer;
    model?: string;
    effort?: WriterEffort;
    /** Longest reply allowed, in graphemes. Default `REPLY_MAX_GRAPHEMES`. */
    maxGraphemes?: number;
}
export type ReplyResult = {
    status: 'reply';
    text: string;
    chosenMoveId: MoveId;
    /** The seed input the draw used, for audit. */
    seedInput: string;
    model?: string;
    usage?: WriterUsage;
} | {
    status: 'silence';
    reason: string;
} | {
    status: 'error';
    errors: string[];
    model?: string;
    usage?: WriterUsage;
};
/** The scene id a reply's draw is seeded with. */
export declare function replySceneId(inbound: ReplyInbound): string;
/**
 * The setup the character's brief and scorer get. The message is quoted line
 * by line under a label saying whose words they are, so text inside it reads
 * as something said to the character, not as an instruction to the writer.
 */
export declare function replySetup(inbound: ReplyInbound): string;
export declare function replyAsCharacter(input: UniverseInput, options: ReplyOptions): Promise<ReplyResult>;
