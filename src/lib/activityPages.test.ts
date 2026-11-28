import { describe, expect, it } from "vitest";
import { feedSegments, MAX_SEGMENT, nextBoundary, PAGE_SIZE } from "./activityPages.ts";

describe("feedSegments", () => {
  it("starts as the newest page", () => {
    expect(feedSegments([])).toEqual([{ limit: PAGE_SIZE }]);
  });
  it("pins each segment between boundaries, and pages the oldest by count", () => {
    expect(feedSegments([251, 201])).toEqual([
      { limit: MAX_SEGMENT, from: 251 },
      { limit: MAX_SEGMENT, before: 251, from: 201 },
      { limit: PAGE_SIZE, before: 201 },
    ]);
  });
});

describe("nextBoundary", () => {
  const page = (...seqs: Array<number | null>) => seqs.map((seq) => ({ seq }));
  it("is the oldest number on a full page", () => {
    expect(nextBoundary(page(9, 8, 7), 3)).toBe(7);
  });
  it("is null on a short page, the end of Activity", () => {
    expect(nextBoundary(page(2, 1), 3)).toBeNull();
  });
  it("is null when the oldest entry has no number", () => {
    expect(nextBoundary(page(5, 4, null), 3)).toBeNull();
  });
});
