import type { ClipInfo } from "./premiere.client";

export type TimelineSelectionResult =
  | {
      ok: true;
      source: "timeline";
      clip: ClipInfo;
      mediaPath: string;
    }
  | {
      ok: false;
      source: "timeline";
      clip: ClipInfo | null;
      mediaPath: "";
      error: string;
    };

/**
 * Resolves the active timeline selection strictly from the selected TrackItem(s).
 * Never falls back to arbitrary project-bin items when a clip is missing a
 * media path, ProjectItem resolution failed, or multiple clips are ambiguous.
 */
export function resolveTimelineSelectionContext(
  selectedClips: ClipInfo[]
): TimelineSelectionResult {
  if (!selectedClips || selectedClips.length === 0) {
    return {
      ok: false,
      source: "timeline",
      clip: null,
      mediaPath: "",
      error: "No timeline clip selected. Select a clip on the timeline first.",
    };
  }

  if (selectedClips.length > 1) {
    const distinctPaths = new Set(selectedClips.map((c) => c.mediaPath).filter(Boolean));
    if (distinctPaths.size > 1) {
      return {
        ok: false,
        source: "timeline",
        clip: null,
        mediaPath: "",
        error: `${selectedClips.length} different timeline clips are selected. Select a single clip to avoid analyzing the wrong media.`,
      };
    }
  }

  const primary = selectedClips[0];
  const path = (primary.mediaPath || "").trim();
  if (!path) {
    return {
      ok: false,
      source: "timeline",
      clip: primary,
      mediaPath: "",
      error:
        `Selected clip "${primary.name || "unknown"}" does not expose a source media path. ` +
        "Project-bin fallback is disabled to prevent analyzing an unrelated file.",
    };
  }

  return {
    ok: true,
    source: "timeline",
    clip: primary,
    mediaPath: path,
  };
}
