/**
 * Reads a chapter's `time:` as hours of the day, for co-presence.
 *
 * Only a closed vocabulary is read, whole phrase by whole phrase. Anything
 * else ("Friday morning launch, onward") is `undefined`, and the caller must
 * treat it as any time at all: a guess here would hide a real conflict.
 */
type Hours = readonly [start: number, end: number];

/**
 * Generous on purpose: neighbours overlap, so "late afternoon" against
 * "early evening" still reports. Night and overnight run past midnight, and a
 * chapter's date could be either side of it, so they also take the small hours.
 */
const PARTS: Readonly<Record<string, readonly Hours[]>> = {
  'early morning': [[4, 9]],
  morning: [[5, 12]],
  'mid-morning': [[8, 11]],
  'late morning': [[10, 13]],
  midday: [[11, 14]],
  noon: [[11, 14]],
  'early afternoon': [[12, 15]],
  afternoon: [[12, 18]],
  'mid-afternoon': [[13, 17]],
  'late afternoon': [[15, 19]],
  'early evening': [[17, 20]],
  evening: [[17, 24]],
  'late evening': [[20, 24], [0, 2]],
  night: [[19, 24], [0, 6]],
  'late night': [[21, 24], [0, 6]],
  overnight: [[21, 24], [0, 8]],
};

/** The hours a `time:` value covers, or `undefined` when it can't be read. */
export function hoursOf(time: unknown): Hours[] | undefined {
  if (typeof time !== 'string') return undefined;
  const steps = time
    .toLowerCase()
    .split(/→|->/)
    // A parenthetical is a note on the time ("after closing"), not another time.
    .map((s) => s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim());
  const parts = steps.map((s) => (Object.hasOwn(PARTS, s) ? PARTS[s] : undefined));
  if (parts.some((p) => !p)) return undefined;
  if (parts.length === 1) return [...parts[0]!];
  // A span covers everything from its first step to its last. One that runs
  // past midnight, or backwards, isn't a stretch of a single day.
  const all = parts as (readonly Hours[])[];
  if (all.some((p) => p.length > 1)) return undefined;
  const starts = all.map((p) => p[0][0]);
  if (starts.some((s, i) => i > 0 && s < starts[i - 1])) return undefined;
  return [[starts[0], Math.max(...all.map((p) => p[0][1]))]];
}

/** True only when both times can be read and share no hour. */
export function provablyApart(a: unknown, b: unknown): boolean {
  const ha = hoursOf(a);
  const hb = hoursOf(b);
  if (!ha || !hb) return false;
  return !ha.some(([s1, e1]) => hb.some(([s2, e2]) => s1 < e2 && s2 < e1));
}
