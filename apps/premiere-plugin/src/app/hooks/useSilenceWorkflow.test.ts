import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSilenceWorkflow } from "./useSilenceWorkflow";
import { applySilenceCuts, ClipInfo } from "../../premiere/timeline.service";
import { detectSilence } from "../../services/local-engine.client";

vi.mock("../../services/local-engine.client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/local-engine.client")>();
  return { ...actual, detectSilence: vi.fn() };
});

vi.mock("../../premiere/timeline.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../premiere/timeline.service")>();
  return { ...actual, applySilenceCuts: vi.fn() };
});

function makeClip(overrides: Partial<ClipInfo> = {}): ClipInfo {
  return {
    name: "ClipA.mp4",
    mediaPath: "D:\\Media\\ClipA.mp4",
    startInSequence: 0,
    endInSequence: 30,
    sourceInPoint: 0,
    sourceOutPoint: 30,
    trackIndex: 0,
    trackType: "video",
    ...overrides,
  };
}

describe("useSilenceWorkflow - analysis target binding", () => {
  beforeEach(() => {
    vi.mocked(detectSilence).mockReset();
    vi.mocked(applySilenceCuts).mockReset();
    vi.mocked(detectSilence).mockResolvedValue({
      status: "completed",
      duration: 30,
      silence_regions: [{ start: 5, end: 8, duration: 3, confidence: 0.9 }],
      estimated_removable_duration: 3,
    });
    vi.mocked(applySilenceCuts).mockResolvedValue({
      success: true,
      message: "applied",
      cutsApplied: 1,
      noOp: false,
    });
  });

  it("invalidates results and refuses to apply when the selected clip changes", async () => {
    const clipA = makeClip();
    const clipB = makeClip({
      name: "ClipB.mp4",
      mediaPath: "D:\\Media\\ClipB.mp4",
      startInSequence: 100,
      endInSequence: 130,
      sourceInPoint: 40,
      sourceOutPoint: 70,
    });

    const { result, rerender } = renderHook(
      ({ clip }: { clip: ClipInfo }) => useSilenceWorkflow(clip.mediaPath ?? "", clip, "25"),
      { initialProps: { clip: clipA } }
    );

    await act(async () => {
      await result.current.runSilenceAnalysis();
    });
    expect(result.current.silenceRegions).toHaveLength(1);

    rerender({ clip: clipB });

    await waitFor(() => expect(result.current.silenceRegions).toHaveLength(0));

    await act(async () => {
      await result.current.applyCuts();
    });

    expect(applySilenceCuts).not.toHaveBeenCalled();
    expect(result.current.applyMessage).toContain("Re-analyze");
  });

  it("still applies for the unchanged target after explicit confirmation", async () => {
    const clip = makeClip();
    const { result } = renderHook(() => useSilenceWorkflow(clip.mediaPath ?? "", clip, "25"));

    await act(async () => {
      await result.current.runSilenceAnalysis();
    });

    await act(async () => {
      await result.current.applyCuts(); // first click: ask for confirmation
    });
    expect(result.current.confirmingApply).toBe(true);
    expect(applySilenceCuts).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.applyCuts(); // confirmed
    });
    expect(applySilenceCuts).toHaveBeenCalledTimes(1);
    expect(result.current.applyMessage).toBe("applied");
  });
});
