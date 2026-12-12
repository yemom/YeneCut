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
  verifyRebuildResult,
  planSilencePreview,
  normalizeSilenceIntervals,
  RebuildPlan,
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

describe("Phase 2 — short-silence accounting (computeRebuildSegments + totalSilenceRemoved)", () => {
  it("Case A: Clip 0-60s, short silence 20-22s, min 5s -> preserved, 0s removed, 60s new duration, no overlap", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const silences = [{ start: 20, end: 22 }];
    const minSilence = 5;

    const segments = computeRebuildSegments(clip, silences, minSilence);
    const removed = totalSilenceRemoved(clip, silences, minSilence);
    const newDuration = segments.reduce((sum, s) => sum + (s.seqEnd - s.seqStart), 0);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 22, sourceStart: 0, sourceEnd: 22 });
    expect(segments[1]).toMatchObject({ seqStart: 22, seqEnd: 60, sourceStart: 22, sourceEnd: 60 });
    expect(removed).toBeCloseTo(0, 5);
    expect(newDuration).toBeCloseTo(60, 5);
    expect(segments[1].seqStart).toBeGreaterThanOrEqual(segments[0].seqEnd - 1e-6);
  });

  it("Case B: Clip 0-60s, long silence 20-25s, min 5s -> cut, 5s removed, 55s new duration", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const silences = [{ start: 20, end: 25 }];
    const minSilence = 5;

    const segments = computeRebuildSegments(clip, silences, minSilence);
    const removed = totalSilenceRemoved(clip, silences, minSilence);
    const newDuration = segments.reduce((sum, s) => sum + (s.seqEnd - s.seqStart), 0);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 20, sourceStart: 0, sourceEnd: 20 });
    expect(segments[1]).toMatchObject({ seqStart: 20, seqEnd: 55, sourceStart: 25, sourceEnd: 60 });
    expect(removed).toBeCloseTo(5, 5);
    expect(newDuration).toBeCloseTo(55, 5);
  });

  it("Case C: Short silence 20-22s and long silence 30-40s, min 5s -> 0-22, 22-30, 30-50, 10s removed, 50s new duration", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const silences = [{ start: 20, end: 22 }, { start: 30, end: 40 }];
    const minSilence = 5;

    const segments = computeRebuildSegments(clip, silences, minSilence);
    const removed = totalSilenceRemoved(clip, silences, minSilence);
    const newDuration = segments.reduce((sum, s) => sum + (s.seqEnd - s.seqStart), 0);

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 22, sourceStart: 0, sourceEnd: 22 });
    expect(segments[1]).toMatchObject({ seqStart: 22, seqEnd: 30, sourceStart: 22, sourceEnd: 30 });
    expect(segments[2]).toMatchObject({ seqStart: 30, seqEnd: 50, sourceStart: 40, sourceEnd: 60 });
    expect(removed).toBeCloseTo(10, 5);
    expect(newDuration).toBeCloseTo(50, 5);
  });

  it("Case D: Multiple short silences -> preserve all, 0s removed, ordered, contiguous, non-overlapping", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const silences = [
      { start: 10, end: 12 },
      { start: 25, end: 28 },
      { start: 45, end: 46.5 },
    ];
    const minSilence = 5;

    const segments = computeRebuildSegments(clip, silences, minSilence);
    const removed = totalSilenceRemoved(clip, silences, minSilence);
    const newDuration = segments.reduce((sum, s) => sum + (s.seqEnd - s.seqStart), 0);

    expect(removed).toBeCloseTo(0, 5);
    expect(newDuration).toBeCloseTo(60, 5);
    expect(segments).toHaveLength(4);
    expect(segments[0].seqStart).toBeCloseTo(0, 5);
    expect(segments[segments.length - 1].seqEnd).toBeCloseTo(60, 5);
    for (let i = 1; i < segments.length; i++) {
      expect(segments[i].seqStart).toBeCloseTo(segments[i - 1].seqEnd, 5);
      expect(segments[i].seqStart).toBeGreaterThanOrEqual(segments[i - 1].seqEnd - 1e-6);
    }
  });

  it("Case E: Boundary case — silence exactly equal to minSilenceDuration is cuttable consistently", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const minSilence = 5;
    const silences = [{ start: 10, end: 15 }]; // exactly 5s

    const speech = computeSpeechSegments(0, 60, silences, minSilence);
    const segments = computeRebuildSegments(clip, silences, minSilence);
    const removed = totalSilenceRemoved(clip, silences, minSilence);

    expect(speech).toHaveLength(2);
    expect(speech[0]).toMatchObject({ seqStart: 0, seqEnd: 10 });
    expect(speech[1]).toMatchObject({ seqStart: 15, seqEnd: 60 });
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 10 });
    expect(segments[1]).toMatchObject({ seqStart: 10, seqEnd: 55 });
    expect(removed).toBeCloseTo(5, 5);
  });
});

describe("Phase 1 — verifyRebuildResult multi-segment & multi-track verification", () => {
  const mockPpro = { Constants: { TrackItemType: { CLIP: 1 } } };

  function makeMockTrackItem(
    clipId: string,
    start: number,
    end: number,
    sourceStart: number = start,
    sourceEnd: number = end,
    omitSourcePoints: boolean = false
  ) {
    const base: Record<string, unknown> = {
      getProjectItem: async () => ({ getId: async () => clipId }),
      getStartTime: async () => ({ seconds: start }),
      getEndTime: async () => ({ seconds: end }),
    };
    if (!omitSourcePoints) {
      base.getInPoint = async () => ({ seconds: sourceStart });
      base.getOutPoint = async () => ({ seconds: sourceEnd });
    }
    return base;
  }

  function makeMockSequence(
    videoTracks: Record<number, ReturnType<typeof makeMockTrackItem>[]>,
    audioTracks: Record<number, ReturnType<typeof makeMockTrackItem>[]> = {}
  ) {
    return {
      getVideoTrack: async (idx: number) =>
        videoTracks[idx] ? { getTrackItems: () => videoTracks[idx] } : null,
      getAudioTrack: async (idx: number) =>
        audioTracks[idx] ? { getTrackItems: () => audioTracks[idx] } : null,
    };
  }

  function makePlan(overrides: Partial<RebuildPlan> = {}): RebuildPlan {
    return {
      sequenceId: "seq-1",
      primaryItem: {
        item: {},
        clipId: "clip-1",
        trackType: "video",
        trackIndex: 0,
        startInSequence: 0,
        endInSequence: 60,
        sourceInPoint: 0,
        sourceOutPoint: 60,
      },
      linkedItems: [],
      linkConfidence: "ambiguous",
      rebuildSegments: [
        { seqStart: 0, seqEnd: 15, sourceStart: 0, sourceEnd: 15 },
        { seqStart: 15, seqEnd: 30, sourceStart: 20, sourceEnd: 35 },
        { seqStart: 30, seqEnd: 50, sourceStart: 40, sourceEnd: 60 },
      ],
      rebuildTargets: [
        { clipId: "clip-1", trackType: "video", trackIndex: 0, segmentIndex: 0, expectedStart: 0, expectedEnd: 15, sourceStart: 0, sourceEnd: 15 },
        { clipId: "clip-1", trackType: "video", trackIndex: 0, segmentIndex: 1, expectedStart: 15, expectedEnd: 30, sourceStart: 20, sourceEnd: 35 },
        { clipId: "clip-1", trackType: "video", trackIndex: 0, segmentIndex: 2, expectedStart: 30, expectedEnd: 50, sourceStart: 40, sourceEnd: 60 },
      ],
      totalRemovedSeconds: 10,
      noChangeNeeded: false,
      removesAll: false,
      originalDuration: 60,
      newDuration: 50,
      frameRate: 25,
      ticksPerFrame: 10160640000,
      timecodeInfo: { frameRate: 25, ticksPerFrame: 10160640000 },
      createdAt: Date.now(),
      ...overrides,
    };
  }

  it("verifies three successfully inserted segments", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15, 30, 20, 35),
        makeMockTrackItem("clip-1", 30, 50, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(true);
    expect(res.matchedCount).toBe(3);
    expect(res.expectedCount).toBe(3);
    expect(res.missingCount).toBe(0);
    expect(res.duplicateCount).toBe(0);
    expect(res.unexpectedCount).toBe(0);
    expect(res.wrongSourceCount).toBe(0);
  });

  it("fails verification when timeline positions are correct but source in/out points are incorrect", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15, 30, 10, 25), // wrong source range (expected 20-35)
        makeMockTrackItem("clip-1", 30, 50, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.wrongSourceCount).toBe(1);
    expect(res.detail).toContain("Incorrect source range for segment #1");
  });

  it("fails verification when host API does not expose TrackItem source in/out points", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15, true),
        makeMockTrackItem("clip-1", 15, 30, 20, 35, true),
        makeMockTrackItem("clip-1", 30, 50, 40, 60, true),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.wrongSourceCount).toBe(3);
    expect(res.detail).toContain("Source in/out unavailable");
  });

  it("fails verification when inserted item uses the wrong ProjectItem", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("wrong-clip", 15, 30, 20, 35),
        makeMockTrackItem("clip-1", 30, 50, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.missingCount).toBe(1);
  });

  it("fails verification when one segment is missing", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15, 30, 20, 35),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.matchedCount).toBe(2);
    expect(res.missingCount).toBe(1);
    expect(res.detail).toContain("Missing segment #2");
  });

  it("fails verification when one segment has an incorrect start time", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15.5, 30, 20, 35),
        makeMockTrackItem("clip-1", 30, 50, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.missingCount).toBe(1);
    expect(res.unexpectedCount).toBe(1);
    expect(res.detail).toContain("Missing segment #1");
  });

  it("fails verification when one segment has an incorrect end time", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15, 30, 20, 35),
        makeMockTrackItem("clip-1", 30, 52, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.missingCount).toBe(1);
    expect(res.unexpectedCount).toBe(1);
    expect(res.detail).toContain("Missing segment #2");
  });

  it("fails verification when a segment is duplicated", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15, 30, 20, 35),
        makeMockTrackItem("clip-1", 30, 50, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan());
    expect(res.verified).toBe(false);
    expect(res.duplicateCount).toBe(1);
    expect(res.detail).toContain("Duplicate segment #0");
  });

  it("verifies multiple target tracks independently (video + linked audio)", async () => {
    const plan = makePlan({
      linkedItems: [
        {
          item: {},
          clipId: "clip-1",
          trackType: "audio",
          trackIndex: 0,
          startInSequence: 0,
          endInSequence: 60,
          sourceInPoint: 0,
          sourceOutPoint: 60,
        },
      ],
      linkConfidence: "verified",
      rebuildTargets: [
        { clipId: "clip-1", trackType: "video", trackIndex: 0, segmentIndex: 0, expectedStart: 0, expectedEnd: 15, sourceStart: 0, sourceEnd: 15 },
        { clipId: "clip-1", trackType: "video", trackIndex: 0, segmentIndex: 1, expectedStart: 15, expectedEnd: 30, sourceStart: 20, sourceEnd: 35 },
        { clipId: "clip-1", trackType: "video", trackIndex: 0, segmentIndex: 2, expectedStart: 30, expectedEnd: 50, sourceStart: 40, sourceEnd: 60 },
        { clipId: "clip-1", trackType: "audio", trackIndex: 0, segmentIndex: 0, expectedStart: 0, expectedEnd: 15, sourceStart: 0, sourceEnd: 15 },
        { clipId: "clip-1", trackType: "audio", trackIndex: 0, segmentIndex: 1, expectedStart: 15, expectedEnd: 30, sourceStart: 20, sourceEnd: 35 },
        { clipId: "clip-1", trackType: "audio", trackIndex: 0, segmentIndex: 2, expectedStart: 30, expectedEnd: 50, sourceStart: 40, sourceEnd: 60 },
      ],
    });

    const seqOk = makeMockSequence(
      {
        0: [
          makeMockTrackItem("clip-1", 0, 15, 0, 15),
          makeMockTrackItem("clip-1", 15, 30, 20, 35),
          makeMockTrackItem("clip-1", 30, 50, 40, 60),
        ],
      },
      {
        0: [
          makeMockTrackItem("clip-1", 0, 15, 0, 15),
          makeMockTrackItem("clip-1", 15, 30, 20, 35),
          makeMockTrackItem("clip-1", 30, 50, 40, 60),
        ],
      }
    );
    const okRes = await verifyRebuildResult(seqOk, mockPpro, plan);
    expect(okRes.verified).toBe(true);
    expect(okRes.matchedCount).toBe(6);

    // Partial success (video ok, audio missing one segment) MUST fail
    const seqPartial = makeMockSequence(
      {
        0: [
          makeMockTrackItem("clip-1", 0, 15, 0, 15),
          makeMockTrackItem("clip-1", 15, 30, 20, 35),
          makeMockTrackItem("clip-1", 30, 50, 40, 60),
        ],
      },
      {
        0: [
          makeMockTrackItem("clip-1", 0, 15, 0, 15),
          makeMockTrackItem("clip-1", 15, 30, 20, 35),
        ],
      }
    );
    const partialRes = await verifyRebuildResult(seqPartial, mockPpro, plan);
    expect(partialRes.verified).toBe(false);
    expect(partialRes.matchedCount).toBe(5);
    expect(partialRes.missingCount).toBe(1);
  });

  it("fails verification with an invalid plan frame rate instead of guessing a tolerance", async () => {
    const seq = makeMockSequence({
      0: [
        makeMockTrackItem("clip-1", 0, 15, 0, 15),
        makeMockTrackItem("clip-1", 15, 30, 20, 35),
        makeMockTrackItem("clip-1", 30, 50, 40, 60),
      ],
    });
    const res = await verifyRebuildResult(seq, mockPpro, makePlan({ frameRate: 0 }));
    expect(res.verified).toBe(false);
    expect(res.detail).toContain("invalid frame rate");
  });

  it("handles entire-clip removal (verified when absent, fails if clip still present)", async () => {
    const removalPlan = makePlan({
      rebuildSegments: [],
      rebuildTargets: [],
      totalRemovedSeconds: 60,
      removesAll: true,
      newDuration: 0,
    });

    const emptySeq = makeMockSequence({ 0: [] });
    const removedRes = await verifyRebuildResult(emptySeq, mockPpro, removalPlan);
    expect(removedRes.verified).toBe(true);

    const leftoverSeq = makeMockSequence({ 0: [makeMockTrackItem("clip-1", 0, 60)] });
    const failedRes = await verifyRebuildResult(leftoverSeq, mockPpro, removalPlan);
    expect(failedRes.verified).toBe(false);
    expect(failedRes.unexpectedCount).toBe(1);
  });
});

describe("Issue 2.4 & 2.5 — planSilencePreview & overlapping/invalid interval normalization", () => {
  it("maps source-domain silence to sequence coordinates when clip starts at 120s with sourceInPoint 10s", () => {
    const clip = makeClip({
      startInSequence: 120,
      endInSequence: 180,
      sourceInPoint: 10,
      sourceOutPoint: 70,
    });
    // Source silence 20-25s => sequence 130-135s
    const plan = planSilencePreview([{ start: 20, end: 25 }], clip, 25, 2);
    expect(plan.sequenceRegions).toEqual([{ start: 130, end: 135 }]);
    expect(plan.removedSeconds).toBeCloseTo(5, 5);
    expect(plan.originalDuration).toBeCloseTo(60, 5);
    expect(plan.newDuration).toBeCloseTo(55, 5);
    expect(plan.segments).toHaveLength(2);
    expect(plan.segments[0]).toMatchObject({ seqStart: 120, seqEnd: 130, sourceStart: 10, sourceEnd: 20 });
    expect(plan.segments[1]).toMatchObject({ seqStart: 130, seqEnd: 175, sourceStart: 25, sourceEnd: 70 });
  });

  it("rejects invalid frame rates in planSilencePreview without falling back to 25 fps", () => {
    const clip = makeClip();
    expect(() => planSilencePreview([{ start: 10, end: 15 }], clip, 0, 0)).toThrow(/Invalid sequence frame rate/);
    expect(() => planSilencePreview([{ start: 10, end: 15 }], clip, NaN, 0)).toThrow(/Invalid sequence frame rate/);
  });

  it("normalizes overlapping, nested, duplicate, negative, out-of-bounds, zero-length, and non-finite intervals", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const dirtySilences = [
      { start: -5, end: -1 },        // out of bounds
      { start: 10, end: 10 },        // zero-length
      { start: NaN, end: 20 },       // non-finite
      { start: 15, end: 20 },
      { start: 18, end: 25 },        // overlaps 15-20 -> merged 15-25 (10s)
      { start: 19, end: 22 },        // nested inside 15-25
      { start: 15, end: 20 },        // duplicate
      { start: 55, end: 80 },        // beyond clip end -> clamped 55-60 (5s)
    ];

    const normalized = normalizeSilenceIntervals(0, 60, dirtySilences);
    expect(normalized).toEqual([
      { start: 15, end: 25 },
      { start: 55, end: 60 },
    ]);

    const segments = computeRebuildSegments(clip, dirtySilences, 2);
    const removed = totalSilenceRemoved(clip, dirtySilences, 2);
    expect(removed).toBeCloseTo(15, 5); // 10s + 5s, never double-counted
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 15, sourceStart: 0, sourceEnd: 15 });
    expect(segments[1]).toMatchObject({ seqStart: 15, seqEnd: 45, sourceStart: 25, sourceEnd: 55 });
  });

  it("merges short interval overlapping a longer interval into one cuttable silence", () => {
    const clip = makeClip({ startInSequence: 0, endInSequence: 60, sourceInPoint: 0, sourceOutPoint: 60 });
    const silences = [
      { start: 18, end: 20 }, // 2s short
      { start: 19, end: 25 }, // 6s long, overlaps -> merged 18-25 (7s >= min 5s)
    ];
    const segments = computeRebuildSegments(clip, silences, 5);
    const removed = totalSilenceRemoved(clip, silences, 5);
    expect(removed).toBeCloseTo(7, 5);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ seqStart: 0, seqEnd: 18 });
    expect(segments[1]).toMatchObject({ seqStart: 18, seqEnd: 53 });
  });
});
