/**
 * YeneCut AI — Timeline Transaction & Freshness Verification Tests
 *
 * Tests:
 * 1. Stale plan rejection if active sequence ID changes.
 * 2. Stale plan rejection if target clip was moved or trimmed on the timeline.
 * 3. Stale plan rejection if linked audio/video partner drifted.
 * 4. Stale plan rejection if track is missing or invalid.
 * 5. Successful plan freshness validation when timeline state is pristine.
 * 6. Single transaction execution safety (executeTransaction).
 */

import { describe, it, expect, vi } from "vitest";
import {
  verifyPlanFreshness,
  applySilenceCuts,
  EditPlan,
  PremiereTimelineHostAdapter,
  ClipInfo,
} from "./timeline.service";

describe("Timeline Freshness & Transaction Safety", () => {
  const mockConstants = {
    TrackItemType: { CLIP: 1 },
  };

  function createMockTrackItem(
    clipId: string,
    startSec: number,
    endSec: number,
    inPointSec: number,
    outPointSec: number
  ) {
    return {
      getProjectItem: () => ({ getId: () => clipId }),
      getStartTime: vi.fn().mockResolvedValue({ seconds: startSec }),
      getEndTime: vi.fn().mockResolvedValue({ seconds: endSec }),
      getInPoint: vi.fn().mockResolvedValue({ seconds: inPointSec }),
      getOutPoint: vi.fn().mockResolvedValue({ seconds: outPointSec }),
    };
  }

  const basePlan: EditPlan = {
    sequenceId: "seq-001",
    primaryItem: {
      item: {},
      clipId: "clip-intro",
      trackIndex: 0,
      trackType: "video",
      startInSequence: 10.0,
      endInSequence: 40.0,
      sourceInPoint: 0.0,
      sourceOutPoint: 30.0,
    },
    linkedItems: [],
    linkConfidence: "ambiguous",
    silenceRegions: [{ seqStart: 15.0, seqEnd: 20.0 }],
    frameRate: 25,
    ticksPerFrame: 10160640000,
    operationCount: 1,
    createdAt: Date.now(),
  };

  it("rejects plan if active sequence ID has changed", async () => {
    const mockSeq = {
      getId: () => "seq-002", // Different sequence!
    };
    const ppro = { Constants: mockConstants };

    const result = await verifyPlanFreshness(mockSeq, ppro, basePlan);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("Active sequence has changed");
  });

  it("rejects plan if target track is missing", async () => {
    const mockSeq = {
      getId: () => "seq-001",
      getVideoTrack: vi.fn().mockResolvedValue(null),
    };
    const ppro = { Constants: mockConstants };

    const result = await verifyPlanFreshness(mockSeq, ppro, basePlan);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("Target track video[0] is missing");
  });

  it("rejects plan if target clip was moved on the timeline after analysis", async () => {
    // Clip now starts at 15.0s instead of 10.0s
    const movedItem = createMockTrackItem("clip-intro", 15.0, 45.0, 0.0, 30.0);
    const mockTrack = {
      getTrackItems: () => [movedItem],
    };
    const mockSeq = {
      getId: () => "seq-001",
      getVideoTrack: vi.fn().mockResolvedValue(mockTrack),
    };
    const ppro = { Constants: mockConstants };

    const result = await verifyPlanFreshness(mockSeq, ppro, basePlan);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("Target clip was moved, trimmed, deleted, or replaced");
  });

  it("rejects plan if target clip was trimmed in source in/out after analysis", async () => {
    // Source inPoint trimmed to 5.0s instead of 0.0s
    const trimmedItem = createMockTrackItem("clip-intro", 10.0, 40.0, 5.0, 35.0);
    const mockTrack = {
      getTrackItems: () => [trimmedItem],
    };
    const mockSeq = {
      getId: () => "seq-001",
      getVideoTrack: vi.fn().mockResolvedValue(mockTrack),
    };
    const ppro = { Constants: mockConstants };

    const result = await verifyPlanFreshness(mockSeq, ppro, basePlan);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("Target clip was moved, trimmed, deleted, or replaced");
  });

  it("rejects plan if the sequence frame rate changed since analysis", async () => {
    const matchingItem = createMockTrackItem("clip-intro", 10.0, 40.0, 0.0, 30.0);
    const mockSeq = {
      getId: () => "seq-001",
      getTimebase: async () => "8475667200", // 29.97 fps, but the plan was built at 25
      getVideoTrack: vi.fn().mockResolvedValue({ getTrackItems: () => [matchingItem] }),
    };

    const result = await verifyPlanFreshness(mockSeq, { Constants: mockConstants }, basePlan);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("frame rate changed");
  });

  it("accepts a plan when timeline state and frame rate are unchanged", async () => {
    const matchingItem = createMockTrackItem("clip-intro", 10.0, 40.0, 0.0, 30.0);
    const mockSeq = {
      getId: () => "seq-001",
      getTimebase: async () => "10160640000", // 25 fps, same as the plan
      getVideoTrack: vi.fn().mockResolvedValue({ getTrackItems: () => [matchingItem] }),
    };

    const result = await verifyPlanFreshness(mockSeq, { Constants: mockConstants }, basePlan);
    expect(result.fresh).toBe(true);
  });

  it("rejects plan if linked audio partner drifted or was deleted", async () => {
    const validVideoItem = createMockTrackItem("clip-intro", 10.0, 40.0, 0.0, 30.0);
    // Linked audio clip drifted by 1.0s
    const driftedAudioItem = createMockTrackItem("clip-audio-1", 11.0, 41.0, 0.0, 30.0);

    const videoTrack = { getTrackItems: () => [validVideoItem] };
    const audioTrack = { getTrackItems: () => [driftedAudioItem] };

    const mockSeq = {
      getId: () => "seq-001",
      getVideoTrack: vi.fn().mockResolvedValue(videoTrack),
      getAudioTrack: vi.fn().mockResolvedValue(audioTrack),
    };
    const ppro = { Constants: mockConstants };

    const planWithLinked: EditPlan = {
      ...basePlan,
      linkConfidence: "verified",
      linkedItems: [
        {
          item: {},
          clipId: "clip-audio-1",
          trackIndex: 0,
          trackType: "audio",
          startInSequence: 10.0,
          endInSequence: 40.0,
          sourceInPoint: 0.0,
          sourceOutPoint: 30.0,
        },
      ],
    };

    const result = await verifyPlanFreshness(mockSeq, ppro, planWithLinked);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("Linked audio/video clip was moved or modified");
  });

  it("approves plan freshness when clip and linked audio match timeline state", async () => {
    const validVideoItem = createMockTrackItem("clip-intro", 10.0, 40.0, 0.0, 30.0);
    const validAudioItem = createMockTrackItem("clip-audio-1", 10.0, 40.0, 0.0, 30.0);

    const videoTrack = { getTrackItems: () => [validVideoItem] };
    const audioTrack = { getTrackItems: () => [validAudioItem] };

    const mockSeq = {
      getId: () => "seq-001",
      getVideoTrack: vi.fn().mockResolvedValue(videoTrack),
      getAudioTrack: vi.fn().mockResolvedValue(audioTrack),
    };
    const ppro = { Constants: mockConstants };

    const planWithLinked: EditPlan = {
      ...basePlan,
      linkConfidence: "verified",
      linkedItems: [
        {
          item: {},
          clipId: "clip-audio-1",
          trackIndex: 0,
          trackType: "audio",
          startInSequence: 10.0,
          endInSequence: 40.0,
          sourceInPoint: 0.0,
          sourceOutPoint: 30.0,
        },
      ],
    };

    const result = await verifyPlanFreshness(mockSeq, ppro, planWithLinked);
    expect(result.fresh).toBe(true);
    expect(result.reason).toBeUndefined();
  });

  it("handles exception during freshness check safely and reports reason", async () => {
    const errorTrack = {
      getTrackItems: () => {
        throw new Error("Track access denied or locked");
      },
    };
    const mockSeq = {
      getId: () => "seq-001",
      getVideoTrack: vi.fn().mockResolvedValue(errorTrack),
    };
    const ppro = { Constants: mockConstants };

    const result = await verifyPlanFreshness(mockSeq, ppro, basePlan);
    expect(result.fresh).toBe(false);
    expect(result.reason).toContain("Track access denied or locked");
  });

  describe("applySilenceCuts production orchestration via PremiereTimelineHostAdapter", () => {
    function buildHostHarness(options?: {
      executeTransactionResult?: boolean;
      throwInLock?: string;
      skipTimelineMutation?: boolean;
    }) {
      let insideLock = false;
      const recordedCalls: { fn: string; insideLock: boolean; args?: any[] }[] = [];
      const transactionNames: string[] = [];
      const registeredActions: any[] = [];
      let currentTrackItems: any[] = [];

      const origInPoint = { seconds: 0, ticks: "0" };
      const origOutPoint = { seconds: 60, ticks: "15240960000000" };

      const mockProjectItem = {
        getId: async () => "clip-main",
        getInPoint: async () => origInPoint,
        getOutPoint: async () => origOutPoint,
        createSetInPointAction: (tick: any) => {
          recordedCalls.push({ fn: "createSetInPointAction", insideLock, args: [tick] });
          return { type: "setInPoint", tick };
        },
        createSetOutPointAction: (tick: any) => {
          recordedCalls.push({ fn: "createSetOutPointAction", insideLock, args: [tick] });
          return { type: "setOutPoint", tick };
        },
        createSetInOutPointsAction: (inPt: any, outPt: any) => {
          recordedCalls.push({ fn: "createSetInOutPointsAction", insideLock, args: [inPt, outPt] });
          return { type: "setInOutPoints", inPt, outPt };
        },
      };

      const initialItem = {
        getProjectItem: async () => mockProjectItem,
        getStartTime: async () => ({ seconds: 0 }),
        getEndTime: async () => ({ seconds: 60 }),
        getInPoint: async () => ({ seconds: 0 }),
        getOutPoint: async () => ({ seconds: 60 }),
      };
      currentTrackItems = [initialItem];

      const makeTimelineItem = (start: number, end: number, sourceStart: number = start, sourceEnd: number = end) => ({
        getProjectItem: async () => mockProjectItem,
        getStartTime: async () => ({ seconds: start }),
        getEndTime: async () => ({ seconds: end }),
        getInPoint: async () => ({ seconds: sourceStart }),
        getOutPoint: async () => ({ seconds: sourceEnd }),
      });

      const videoTrack = {
        getTrackItems: () => currentTrackItems,
      };

      const mockSequence = {
        getId: () => "seq-1",
        getTimebase: async () => "10160640000", // 25 fps
        getVideoTrack: async (idx: number) => (idx === 0 ? videoTrack : null),
        getAudioTrack: async () => null,
      };

      const mockEditor = {
        createRemoveItemsAction: (sel: any, ripple: boolean, mediaType: any) => {
          recordedCalls.push({ fn: "createRemoveItemsAction", insideLock, args: [sel, ripple, mediaType] });
          return { type: "removeItems", ripple, mediaType };
        },
        createOverwriteItemAction: (projItem: any, seqTick: any, vIdx: number, aIdx: number) => {
          recordedCalls.push({ fn: "createOverwriteItemAction", insideLock, args: [projItem, seqTick, vIdx, aIdx] });
          return { type: "overwriteItem", seqTick, vIdx, aIdx };
        },
      };

      const mockProject = {
        lockedAccess: (cb: () => void) => {
          if (options?.throwInLock) {
            throw new Error(options.throwInLock);
          }
          insideLock = true;
          try {
            cb();
          } finally {
            insideLock = false;
          }
        },
        executeTransaction: (cb: (group: any) => void, name: string) => {
          transactionNames.push(name);
          const group = {
            addAction: (act: any) => registeredActions.push(act),
          };
          cb(group);
          if (options?.executeTransactionResult === false) {
            return false;
          }
          if (!options?.skipTimelineMutation) {
            // Simulate Premiere applying the 3 overwrite segments [0,15], [15,30], [30,50]
            currentTrackItems = [
              makeTimelineItem(0, 15, 0, 15),
              makeTimelineItem(15, 30, 20, 35),
              makeTimelineItem(30, 50, 40, 60),
            ];
          }
          return true;
        },
      };

      const mockPpro = {
        Constants: {
          TrackItemType: { CLIP: 1 },
          MediaType: { VIDEO: "video", AUDIO: "audio" },
        },
        FrameRate: {
          createWithValue: (fps: number) => ({ value: fps }),
        },
        TickTime: {
          createWithTicks: (ticks: string) => ({ ticks }),
          createWithFrameAndFrameRate: (frameIndex: number, frameRate: any) => ({
            frameIndex,
            frameRate,
          }),
        },
        SequenceEditor: {
          getEditor: () => mockEditor,
        },
        TrackItemSelection: {
          createEmptySelection: (cb: (sel: any) => void) => {
            const sel = { addItem: () => true };
            cb(sel);
            return true;
          },
        },
      };

      const adapter: PremiereTimelineHostAdapter = {
        getPremiere: () => mockPpro,
        getActiveProject: async () => mockProject,
        getActiveSequence: async () => mockSequence,
      };

      const targetClip: ClipInfo = {
        name: "Clip.mp4",
        mediaPath: "C:\\Media\\clip.mp4",
        startInSequence: 0,
        endInSequence: 60,
        sourceInPoint: 0,
        sourceOutPoint: 60,
        trackIndex: 0,
        trackType: "video",
      };

      return { adapter, targetClip, recordedCalls, transactionNames, registeredActions };
    }

    it("registers removal, all 3 speech-segment insertions, and in/out restoration inside lockedAccess and a single named transaction", async () => {
      const harness = buildHostHarness();
      const silences = [
        { start: 15, end: 20 },
        { start: 35, end: 40 },
      ];

      const result = await applySilenceCuts(silences, harness.targetClip, 25, 0, false, harness.adapter);

      expect(result.success).toBe(true);
      expect(result.verified).toBe(true);
      expect(result.cutsApplied).toBe(3);

      // Single named transaction
      expect(harness.transactionNames).toEqual(["YeneCut: Remove Silence"]);

      // Every action factory ran inside project.lockedAccess()
      expect(harness.recordedCalls.length).toBeGreaterThan(0);
      expect(harness.recordedCalls.every((c) => c.insideLock)).toBe(true);

      // Verify exact action counts: 1 remove + 3*(setIn + setOut + overwrite) + 1 restore = 11
      const byFn = (name: string) => harness.recordedCalls.filter((c) => c.fn === name);
      expect(byFn("createRemoveItemsAction")).toHaveLength(1);
      expect(byFn("createSetInPointAction")).toHaveLength(3);
      expect(byFn("createSetOutPointAction")).toHaveLength(3);
      expect(byFn("createOverwriteItemAction")).toHaveLength(3);
      expect(byFn("createSetInOutPointsAction")).toHaveLength(1);
      expect(harness.registeredActions).toHaveLength(11);

      // Rational frame rates must carry the exact integer ticks-per-frame.
      for (const call of byFn("createOverwriteItemAction")) {
        const seqTick = call.args?.[1];
        expect(seqTick?.frameRate?.ticksPerFrame).toBe(10160640000);
      }
    });

    it("surfaces executeTransaction refusal accurately without reporting false success", async () => {
      const harness = buildHostHarness({ executeTransactionResult: false });
      const result = await applySilenceCuts(
        [{ start: 15, end: 20 }],
        harness.targetClip,
        25,
        0,
        false,
        harness.adapter
      );

      expect(result.success).toBe(false);
      expect(result.cutsApplied).toBe(0);
      expect(result.message).toContain("Premiere did not execute the rebuild transaction");
    });

    it("surfaces lockedAccess failure accurately without reporting false success", async () => {
      const harness = buildHostHarness({ throwInLock: "Project lock unavailable" });
      const result = await applySilenceCuts(
        [{ start: 15, end: 20 }],
        harness.targetClip,
        25,
        0,
        false,
        harness.adapter
      );

      expect(result.success).toBe(false);
      expect(result.cutsApplied).toBe(0);
      expect(result.message).toContain("Premiere lock failed: Project lock unavailable");
    });

    it("reports verified=false when timeline items do not match expected segments after transaction", async () => {
      const harness = buildHostHarness({ skipTimelineMutation: true });
      const result = await applySilenceCuts(
        [{ start: 15, end: 20 }, { start: 35, end: 40 }],
        harness.targetClip,
        25,
        0,
        false,
        harness.adapter
      );

      expect(result.success).toBe(true);
      expect(result.verified).toBe(false);
      expect(result.verification?.missingCount).toBe(3);
      expect(result.message).toContain("Timeline verification incomplete");
    });

    it("refuses to apply cuts when sequence frame rate cannot be determined (no silent 25 fps fallback)", async () => {
      const harness = buildHostHarness();
      const badAdapter: PremiereTimelineHostAdapter = {
        ...harness.adapter,
        getActiveSequence: async () => ({ getId: () => "seq-no-fps" }),
      };

      const result = await applySilenceCuts(
        [{ start: 15, end: 20 }],
        harness.targetClip,
        undefined,
        0,
        false,
        badAdapter
      );

      expect(result.success).toBe(false);
      expect(result.cutsApplied).toBe(0);
      expect(result.message).toContain("unable to determine sequence frame rate");
      expect(harness.recordedCalls).toHaveLength(0);
    });
  });
});
