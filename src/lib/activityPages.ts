// How the Host's Activity log pages through api.activity.feed by entry number (seq). Pure, so
// it's tested.
//
// The log is split into segments at fixed boundaries. Each "Load older" adds a boundary at the
// oldest number shown. The newest segment is bounded below by the first boundary rather than
// by a count, so entries arriving while older pages are open never push one out and leave a gap.

/** How many entries each "Load older" adds. */
export const PAGE_SIZE = 50;
/** api.activity.feed's most per query; the cap for a segment between two boundaries. */
export const MAX_SEGMENT = 200;

export type SegmentArgs = { limit: number; before?: number; from?: number };

/**
 * The feed query for each segment, newest first. `boundaries` are descending: each is the
 * lowest number the segment above it holds, and the first number the one below it doesn't.
 */
export function feedSegments(boundaries: ReadonlyArray<number>): SegmentArgs[] {
  const segments: SegmentArgs[] = [];
  for (let i = 0; i <= boundaries.length; i++) {
    const before = i === 0 ? undefined : boundaries[i - 1];
    const from = boundaries[i];
    segments.push({
      limit: from === undefined ? PAGE_SIZE : MAX_SEGMENT,
      ...(before === undefined ? {} : { before }),
      ...(from === undefined ? {} : { from }),
    });
  }
  return segments;
}

/**
 * The boundary for "Load older": the oldest number in the last segment, or null when there's
 * nothing older (the segment came back short) or it can't be paged (unnumbered entries).
 */
export function nextBoundary(last: ReadonlyArray<{ seq: number | null }>, limit: number): number | null {
  if (last.length < limit) return null;
  return last[last.length - 1]!.seq;
}
