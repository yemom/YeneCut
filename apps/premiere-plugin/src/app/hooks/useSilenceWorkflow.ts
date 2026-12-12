import { useCallback, useState } from "react";
import {
  applySilenceCuts,
  clearPreviewMarkers,
  ClipInfo,
  planSilencePreview,
  previewSilenceCutsAsMarkers,
} from "../../premiere/timeline.service";
import {
  defaultSilenceSettings,
  detectSilence,
  SilenceRegion,
  SilenceSettings,
} from "../../services/local-engine.client";

export interface SilencePlanState {
  segments: { seqStart: number; seqEnd: number; sourceStart: number; sourceEnd: number }[];
  removedSeconds: number;
  originalDuration: number;
  newDuration: number;
}

export function useSilenceWorkflow(mediaPath: string, selectedClip: ClipInfo | null, frameRate: string) {
  const [silenceSettings, setSilenceSettings] = useState<SilenceSettings>(defaultSilenceSettings);
  const [includeLinkedMedia, setIncludeLinkedMedia] = useState<boolean>(false);
  const [silenceRegions, setSilenceRegions] = useState<SilenceRegion[]>([]);
  const [silenceDuration, setSilenceDuration] = useState<number>(0);
  const [removable, setRemovable] = useState<number>(0);
  const [silenceBusy, setSilenceBusy] = useState<boolean>(false);
  const [silenceError, setSilenceError] = useState<string>("");
  const [applyBusy, setApplyBusy] = useState<boolean>(false);
  const [confirmingApply, setConfirmingApply] = useState<boolean>(false);
  const [applyMessage, setApplyMessage] = useState<string>("");
  const [silencePlan, setSilencePlan] = useState<SilencePlanState | null>(null);

  const runSilenceAnalysis = useCallback(async () => {
    if (!mediaPath) {
      setSilenceError("No media path. Select a clip on the timeline first.");
      return;
    }
    setSilenceBusy(true);
    setSilenceError("");
    try {
      const result = await detectSilence(mediaPath, silenceSettings, true);
      setSilenceDuration(result.duration);
      setSilenceRegions(result.silence_regions);
      setRemovable(result.estimated_removable_duration);
      const parsedFps = Number(frameRate);
      if (selectedClip) {
        if (!Number.isFinite(parsedFps) || parsedFps <= 0) {
          setSilencePlan(null);
          setSilenceError("Cannot compute timeline preview: active sequence frame rate is unknown.");
        } else {
          const previewPlan = planSilencePreview(
            result.silence_regions,
            selectedClip,
            parsedFps,
            silenceSettings.min_silence_duration
          );
          if (previewPlan.segments.length > 0 || previewPlan.removedSeconds > 0) {
            setSilencePlan({
              segments: previewPlan.segments.map((s) => ({
                seqStart: s.seqStart,
                seqEnd: s.seqEnd,
                sourceStart: s.sourceStart,
                sourceEnd: s.sourceEnd,
              })),
              removedSeconds: previewPlan.removedSeconds,
              originalDuration: previewPlan.originalDuration,
              newDuration: previewPlan.newDuration,
            });
          } else {
            setSilencePlan(null);
          }
        }
      } else {
        setSilencePlan(null);
      }
    } catch (error) {
      setSilenceError(error instanceof Error ? error.message : "Silence analysis failed");
    } finally {
      setSilenceBusy(false);
    }
  }, [frameRate, mediaPath, selectedClip, silenceSettings]);

  const applyCuts = useCallback(async () => {
    if (!selectedClip) {
      setApplyMessage("⚠️ Please select a clip on the timeline first.");
      return;
    }
    if (!confirmingApply) {
      setConfirmingApply(true);
      setApplyMessage(
        "⚠️ Please confirm: This operation will remove detected silence from the selected clip. Click 'Confirm Apply Cuts' to proceed, or choose 'Preview as Markers' first."
      );
      return;
    }
    setConfirmingApply(false);
    setApplyBusy(true);
    setApplyMessage("");
    try {
      const parsedFps = Number(frameRate);
      const result = await applySilenceCuts(
        silenceRegions,
        selectedClip,
        Number.isFinite(parsedFps) && parsedFps > 0 ? parsedFps : undefined,
        silenceSettings.min_silence_duration,
        includeLinkedMedia
      );
      setApplyMessage(result.message);
      if (result.rebuild) {
        setSilencePlan({
          segments: result.rebuild.speechSegments,
          removedSeconds: result.rebuild.silenceRemovedSeconds,
          originalDuration: result.rebuild.originalDuration,
          newDuration: result.rebuild.newDuration,
        });
      }
    } catch (error) {
      setApplyMessage(error instanceof Error ? error.message : "Failed to apply cuts");
    } finally {
      setApplyBusy(false);
    }
  }, [confirmingApply, frameRate, includeLinkedMedia, selectedClip, silenceRegions, silenceSettings.min_silence_duration]);

  const previewCuts = useCallback(async () => {
    if (!selectedClip) {
      setApplyMessage("⚠️ Please select a clip on the timeline first.");
      return;
    }
    const parsedFps = Number(frameRate);
    const success = await previewSilenceCutsAsMarkers(
      silenceRegions,
      selectedClip,
      Number.isFinite(parsedFps) && parsedFps > 0 ? parsedFps : undefined,
      silenceSettings.min_silence_duration,
      includeLinkedMedia
    );
    setApplyMessage(
      success
        ? "✅ Preview markers added to the sequence. They mark where speech segments will go. Your media clips are NOT modified. Click 'Clear Markers' to remove them anytime."
        : "⚠️ Could not add preview markers. Ensure a clip is selected and the sequence is accessible."
    );
  }, [frameRate, includeLinkedMedia, selectedClip, silenceRegions, silenceSettings.min_silence_duration]);

  const clearMarkers = useCallback(async () => {
    const success = await clearPreviewMarkers();
    setApplyMessage(success ? "✅ Preview markers cleared." : "⚠️ Could not clear markers.");
  }, []);

  const cancelConfirmApply = useCallback(() => {
    setConfirmingApply(false);
    setApplyMessage("");
  }, []);

  return {
    silenceSettings,
    setSilenceSettings,
    includeLinkedMedia,
    setIncludeLinkedMedia,
    silenceRegions,
    silenceDuration,
    removable,
    silenceBusy,
    silenceError,
    applyBusy,
    confirmingApply,
    applyMessage,
    silencePlan,
    runSilenceAnalysis,
    applyCuts,
    previewCuts,
    clearMarkers,
    cancelConfirmApply,
  };
}
