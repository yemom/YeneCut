import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCaptionWorkflow } from "./useCaptionWorkflow";
import { SUBTITLE_PRESETS } from "../../../../../packages/typography/src/index";
import { createTranscriptionJob, segmentCaptions } from "../../services/local-engine.client";

vi.mock("../../services/local-engine.client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/local-engine.client")>();
  return { ...actual, createTranscriptionJob: vi.fn(), segmentCaptions: vi.fn() };
});

vi.mock("../../premiere/premiere.client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../premiere/premiere.client")>();
  return { ...actual, importTranscriptToSelectedClip: vi.fn() };
});

describe("useCaptionWorkflow - media target binding", () => {
  beforeEach(() => {
    vi.mocked(createTranscriptionJob).mockReset();
    vi.mocked(segmentCaptions).mockReset();
    vi.mocked(createTranscriptionJob).mockResolvedValue({
      status: "completed",
      job_id: "job-1",
      language: "am",
      segments: [{ start: 0, end: 2, text: "ሰላም", words: [] }],
    });
    vi.mocked(segmentCaptions).mockResolvedValue({
      captions: [{ start: 0, end: 2, text: "ሰላም" }],
    });
  });

  it("clears transcript and captions when the selected media changes", async () => {
    const preset = SUBTITLE_PRESETS.youtube;
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useCaptionWorkflow(path, preset),
      { initialProps: { path: "D:\\Media\\A.mp4" } }
    );

    await act(async () => {
      await result.current.runTranscription();
    });
    expect(result.current.transcript).toHaveLength(1);
    expect(result.current.captions).toHaveLength(1);

    rerender({ path: "D:\\Media\\B.mp4" });

    await waitFor(() => expect(result.current.transcript).toHaveLength(0));
    expect(result.current.captions).toHaveLength(0);
  });

  it("discards a transcription that completes after the selection changed", async () => {
    const preset = SUBTITLE_PRESETS.youtube;
    let resolveTranscription: (value: Awaited<ReturnType<typeof createTranscriptionJob>>) => void = () => {};
    vi.mocked(createTranscriptionJob).mockImplementation(
      () => new Promise((resolve) => {
        resolveTranscription = resolve;
      })
    );

    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useCaptionWorkflow(path, preset),
      { initialProps: { path: "D:\\Media\\A.mp4" } }
    );

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.runTranscription();
    });

    rerender({ path: "D:\\Media\\B.mp4" });
    await act(async () => {
      resolveTranscription({
        status: "completed",
        job_id: "job-1",
        language: "am",
        segments: [{ start: 0, end: 2, text: "stale", words: [] }],
      });
      await pending;
    });

    expect(result.current.transcript).toHaveLength(0);
    expect(result.current.captions).toHaveLength(0);
  });
});
