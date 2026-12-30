/**
 * Reads a chapter's `time:` as hours of the day, for co-presence.
 *
 * Only a closed vocabulary is read, whole phrase by whole phrase. Anything
 * else ("Friday morning launch, onward") is `undefined`, and the caller must
 * treat it as any time at all: a guess here would hide a real conflict.
 */
type Hours = readonly [start: number, end: number];
/** The hours a `time:` value covers, or `undefined` when it can't be read. */
export declare function hoursOf(time: unknown): Hours[] | undefined;
/** True only when both times can be read and share no hour. */
export declare function provablyApart(a: unknown, b: unknown): boolean;
export {};
