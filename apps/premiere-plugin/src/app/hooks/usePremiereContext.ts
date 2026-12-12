import { useCallback, useState } from "react";
import { getPremiereCompatibility, PremiereCapabilities } from "../../premiere/compatibility.service";
import { resolveTimelineSelectionContext } from "../../premiere/context-selection";
import {
  getActiveProject,
  getActiveSequence,
  getSelectedClips,
  getSequenceFrameRate,
  isPremiereAvailable,
  resolveProjectBinSelection,
} from "../../premiere/premiere.client";
import { ClipInfo } from "../../premiere/timeline.service";

export function usePremiereContext() {
  const [compat, setCompat] = useState<PremiereCapabilities | null>(null);
  const [projectName, setProjectName] = useState<string>("No project");
  const [sequenceName, setSequenceName] = useState<string>("No sequence");
  const [frameRate, setFrameRate] = useState<string>("-");
  const [mediaPath, setMediaPath] = useState<string>("");
  const [selectedClip, setSelectedClip] = useState<ClipInfo | null>(null);
  const [selectionWarning, setSelectionWarning] = useState<string>("");

  const refreshCompatibility = useCallback(async () => {
    try {
      setCompat(await getPremiereCompatibility());
    } catch {
      setCompat(null);
    }
  }, []);

  /**
   * Manual media-path edits must invalidate the timeline target: otherwise
   * silence analyzed from file B could be mapped onto the still-selected
   * timeline clip A using A's source in/out range.
   */
  const updateMediaPath = useCallback((path: string) => {
    setMediaPath(path);
    setSelectedClip((clip) => (clip && clip.mediaPath !== path ? null : clip));
  }, []);

  const refreshContext = useCallback(async () => {
    if (!isPremiereAvailable()) {
      setProjectName("Premiere API unavailable");
      setSelectionWarning(
        "⚠️ The Adobe Premiere Pro UXP API is not available. Open YeneCut AI from inside Premiere Pro (Window > UXP Plugins)."
      );
      return;
    }
    const project = await getActiveProject();
    if (project) {
      setProjectName(project.name || "Active project");
      const sequence = await getActiveSequence(project);
      if (sequence) {
        setSequenceName(sequence.name || "Active sequence");
        setFrameRate((await getSequenceFrameRate(sequence)) || "-");
      } else {
        setSequenceName("No active sequence");
        setFrameRate("-");
        setSelectedClip(null);
        setMediaPath("");
      }
      const selectedClips = await getSelectedClips();
      const selection = resolveTimelineSelectionContext(selectedClips);
      if (selection.ok) {
        setSelectedClip(selection.clip);
        setMediaPath(selection.mediaPath);
        setSelectionWarning(
          selectedClips.length > 1
            ? `⚠️ ${selectedClips.length} linked/matching clips selected; targeting "${selection.clip.name}".`
            : ""
        );
      } else {
        setSelectedClip(selection.clip);
        setMediaPath("");
        setSelectionWarning(selectedClips.length > 0 ? `⚠️ ${selection.error}` : "");
      }
    } else {
      setProjectName("No active project");
      setSequenceName("No sequence");
      setFrameRate("-");
      setSelectedClip(null);
      setMediaPath("");
    }
  }, []);

  const selectFromProjectBin = useCallback(async () => {
    const project = await getActiveProject();
    if (!project) {
      setSelectionWarning("⚠️ Open a Premiere Pro project before selecting Project Bin media.");
      return;
    }
    const selection = await resolveProjectBinSelection(project);
    if (!selection.ok) {
      setSelectionWarning(`⚠️ ${selection.reason}`);
      return;
    }
    setSelectedClip(null);
    setMediaPath(selection.mediaPath);
    setSelectionWarning(
      `ℹ️ Using explicitly selected Project Bin media: ${selection.name || selection.mediaPath}`
    );
  }, []);

  return {
    compat,
    projectName,
    sequenceName,
    frameRate,
    mediaPath,
    setMediaPath: updateMediaPath,
    selectedClip,
    selectionWarning,
    refreshContext,
    selectFromProjectBin,
    refreshCompatibility,
  };
}
