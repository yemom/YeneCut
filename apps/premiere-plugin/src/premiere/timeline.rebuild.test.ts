/**
 * YeneCut AI — Timeline Rebuild Engine Tests
 *
 * Tests the pure rebuild planning pipeline used by applySilenceCuts:
 * - computeRebuildSegments: silence regions are collapsed out contiguously.
 * - The Phase 3 acceptance case: video clip 0–60s with silence 15–20s and
 *   35–40s must produce speech segments [0,15], [15,30], [30,50].
 * - totalSilenceRemoved: durations of silence inside the clip span.
 */

import { describe, it, expect } from "vitest";
import {
  computeRebuildSegments,
  computeSpeechSegments,
  totalSilenceRemoved,
  ClipInfo,
} from "./timeline.service";

function makeClip(overrides: Partial<ClipInfo> = {}): ClipInfo {
  return {
    name: "Clip.mp4",
    mediaPath: "C:\\Media\\clip.mp4",
    startInSequence: 0,
    endInSequence: 60,
    sourceInPoint: 0,
    sourceOutPoint: 60,
    trackIndex: 0,
    trackType: "video",
    ...overrides,
  };
}

describe("computeRebuildSegments — Phase 3 acceptance case", () => {
  it("removes 15–20s and 35–40s silences from a 0–60s clip, contiguously", () => {
    const clip = makeClip();
    const segments = computeRebuildSegments(clip, [
      { start: 15, end: 20 },
      { start: 35, end: 40 },
    ]);

    // Expected layout: [0,15], [15,30], [30,50] — silence collapsed out.
    expect(segments.length).toBe(3);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 15, sourceStart: 0, sourceEnd: 15 });
    expect(segments[1]).toMatchObject({ seqStart: 15, seqEnd: 30, sourceStart: 20, sourceEnd: 35 });
    expect(segments[2]).toMatchObject({ seqStart: 30, seqEnd: 50, sourceStart: 40, sourceEnd: 60 });
  });

  it("produces a contiguous, non-overlapping layout (newEnd == next newStart)", () => {
    const clip = makeClip();
    const segments = computeRebuildSegments(clip, [
      { start: 15, end: 20 },
      { start: 35, end: 40 },
    ]);
    expect(segments.length).toBeGreaterThan(0);
    for (let i = 1; i < segments.length; i++) {
      expect(segments[i].seqStart).toBeCloseTo(segments[i - 1].seqEnd, 5);
    }
    expect(segments[0].seqStart).toBeCloseTo(clip.startInSequence, 5);
    expect(segments[segments.length - 1].seqEnd).toBeCloseTo(clip.endInSequence - 10, 5); // 10s removed
  });

  it("removes trailing silence so the rebuilt clip ends earlier", () => {
    const clip = makeClip();
    const segments = computeRebuildSegments(clip, [{ start: 50, end: 60 }]);
    expect(segments.length).toBe(1);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 50, sourceStart: 0, sourceEnd: 50 });
  });

  it("removes leading silence: first speech moves to the clip start", () => {
    const clip = makeClip();
    const segments = computeRebuildSegments(clip, [{ start: 0, end: 10 }]);
    expect(segments.length).toBe(1);
    expect(segments[0].seqStart).toBeCloseTo(0, 5);
    expect(segments[0].seqEnd).toBeCloseTo(50, 5);
    expect(segments[0].sourceStart).toBeCloseTo(10, 5);
  });

  it("returns empty when silence covers the entire clip", () => {
    const clip = makeClip();
    const segments = computeRebuildSegments(clip, [{ start: 0, end: 60 }]);
    expect(segments).toEqual([]);
  });

  it("ignores silence that falls entirely outside the clip span", () => {
    const clip = makeClip();
    const segments = computeRebuildSegments(clip, [{ start: -10, end: -5 }, { start: 70, end: 80 }]);
    expect(segments.length).toBe(1);
    expect(segments[0].seqStart).toBeCloseTo(0, 5);
    expect(segments[0].seqEnd).toBeCloseTo(60, 5);
  });

  it("handles a clip with a non-zero source in point", () => {
    const clip = makeClip({ sourceInPoint: 100, sourceOutPoint: 160 });
    const segments = computeRebuildSegments(clip, [{ start: 5, end: 15 }]);
    // Speech [0,5] and [15,60]; the 10s gap collapses out.
    expect(segments.length).toBe(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 5, sourceStart: 100, sourceEnd: 105 });
    expect(segments[1]).toMatchObject({ seqStart: 5, seqEnd: 50, sourceStart: 115, sourceEnd: 160 });
  });

  it("respects clip start offset: silence relative to the clip, not the media", () => {
    const clip = makeClip({ startInSequence: 120, endInSequence: 180, sourceInPoint: 10, sourceOutPoint: 70 });
    // Silence at sequence 130–135 (5s into the clip)
    const segments = computeRebuildSegments(clip, [{ start: 130, end: 135 }]);
    expect(segments.length).toBe(2);
    expect(segments[0]).toMatchObject({ seqStart: 120, seqEnd: 130, sourceStart: 10, sourceEnd: 20 });
    expect(segments[1]).toMatchObject({ seqStart: 130, seqEnd: 175, sourceStart: 25, sourceEnd: 70 });
  });
});

describe("computeSpeechSegments — premature tail release", () => {
  it("delays the tail through a silence region shorter than minSilenceDuration", () => {
    // Short "silence" [20, 22] (2s). With minSilenceDuration 5, the tail of
    // the first segment is delayed past the region end (22) rather than
    // reported as ending at region start (20).
    const segments = computeSpeechSegments(0, 60, [{ start: 20, end: 22 }], 5);
    expect(segments.length).toBe(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 22 });
    expect(segments[1]).toMatchObject({ seqStart: 22, seqEnd: 60 });
  });

  it("cuts the tail at the region start for regions at or above minSilenceDuration", () => {
    const segments = computeSpeechSegments(0, 60, [{ start: 20, end: 25 }], 5);
    expect(segments.length).toBe(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 20 });
    expect(segments[1]).toMatchObject({ seqStart: 25, seqEnd: 60 });
  });

  it("ends tails at the start of cutting regions, never inside the region", () => {
    // Region [10,15] is at min (5) → cut at 10. Region [15,30] is long → cut
    // begins after it. The reported tail must end at or before 10 (region 1
    // start) and at/after 30 for the second.
    const segments = computeSpeechSegments(0, 60, [{ start: 10, end: 15 }, { start: 15, end: 30 }], 5);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 10 });
    expect(segments[1]).toMatchObject({ seqStart: 30, seqEnd: 60 });
  });

  it("delays a short region as speech when a later long region cuts after it", () => {
    // Short region [20,22] (delay), long region [30,40] (cut at 30): the
    // plan holds the tail at 22 so the reported plan never cuts into the
    // short region, then cuts at the start of the long one.
    const segments = computeSpeechSegments(0, 60, [{ start: 20, end: 22 }, { start: 30, end: 40 }], 5);
    expect(segments.length).toBe(3);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 22 });
    expect(segments[1]).toMatchObject({ seqStart: 22, seqEnd: 30 });
    expect(segments[2]).toMatchObject({ seqStart: 40, seqEnd: 60 });
  });

  it("delays a short leading region so the clip starts at clipStart", () => {
    // Leading region [0, 2] shorter than min 5: no cut at the clip start.
    const segments = computeSpeechSegments(0, 60, [{ start: 0, end: 2 }], 5);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 2 });
    expect(segments[1]).toMatchObject({ seqStart: 2, seqEnd: 60 });
  });

  it("defaults to no delay (backward-compatible behavior)", () => {
    const segments = computeSpeechSegments(0, 60, [{ start: 20, end: 22 }]);
    expect(segments.length).toBe(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 20 });
    expect(segments[1]).toMatchObject({ seqStart: 22, seqEnd: 60 });
  });
});

describe("totalSilenceRemoved", () => {
  it("sums silence durations inside the clip span", () => {
    const clip = makeClip();
    expect(totalSilenceRemoved(clip, [{ start: 15, end: 20 }, { start: 35, end: 40 }])).toBeCloseTo(10, 5);
  });

  it("clamps silence to the clip span", () => {
    const clip = makeClip();
    expect(totalSilenceRemoved(clip, [{ start: -10, end: 5 }, { start: 55, end: 200 }])).toBeCloseTo(10, 5);
  });

  it("is zero when there is no silence", () => {
    expect(totalSilenceRemoved(makeClip(), [])).toBeCloseTo(0, 5);
  });
});
