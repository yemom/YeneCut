import { describe, it, expect } from "vitest";
import { resolveTimelineSelectionContext } from "./context-selection";
import type { ClipInfo } from "./premiere.client";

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

describe("Issue 2.2 — resolveTimelineSelectionContext (no silent Project Bin fallback)", () => {
  it("1. succeeds when selected clip has a valid media path", () => {
    const res = resolveTimelineSelectionContext([makeClip({ name: "Interview.mp4", mediaPath: "D:\\Shoot\\Interview.mp4" })]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.source).toBe("timeline");
      expect(res.mediaPath).toBe("D:\\Shoot\\Interview.mp4");
      expect(res.clip.name).toBe("Interview.mp4");
    }
  });

  it("2. fails clearly when selected clip has no media path (never substitutes bin media)", () => {
    const res = resolveTimelineSelectionContext([makeClip({ name: "ClipA.mp4", mediaPath: "" })]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.mediaPath).toBe("");
      expect(res.error).toContain("does not expose a source media path");
    }
  });

  it("3. fails as ambiguous when multiple timeline clips with different media are selected", () => {
    const res = resolveTimelineSelectionContext([
      makeClip({ name: "ClipA.mp4", mediaPath: "D:\\Media\\ClipA.mp4" }),
      makeClip({ name: "ClipB.mp4", mediaPath: "D:\\Media\\ClipB.mp4" }),
    ]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.mediaPath).toBe("");
      expect(res.error).toContain("different timeline clips are selected");
    }
  });

  it("4. allows linked V+A selection when both share the exact same media path", () => {
    const res = resolveTimelineSelectionContext([
      makeClip({ name: "ClipA.mp4", mediaPath: "D:\\Media\\ClipA.mp4", trackType: "video" }),
      makeClip({ name: "ClipA.mp4", mediaPath: "D:\\Media\\ClipA.mp4", trackType: "audio" }),
    ]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mediaPath).toBe("D:\\Media\\ClipA.mp4");
    }
  });

  it("5. never falls back to project-bin media when no timeline clip is selected", () => {
    const res = resolveTimelineSelectionContext([]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.clip).toBeNull();
      expect(res.mediaPath).toBe("");
      expect(res.error).toContain("No timeline clip selected");
    }
  });

  it("6. preserves selected clip identity even if project bin contains other files", () => {
    const selected = makeClip({ name: "ClipZ.mp4", mediaPath: "D:\\Project\\ClipZ.mp4" });
    const res = resolveTimelineSelectionContext([selected]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mediaPath).toBe("D:\\Project\\ClipZ.mp4");
    }
  });

  it("7. rejects whitespace-only media path as ambiguous/unresolvable", () => {
    const res = resolveTimelineSelectionContext([makeClip({ mediaPath: "   " })]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.mediaPath).toBe("");
    }
  });
});
