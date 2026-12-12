import { useCallback, useEffect, useRef, useState } from "react";
import { SubtitlePreset } from "../../../../../packages/typography/src/index";
import { importTranscriptToSelectedClip } from "../../premiere/premiere.client";
import {
  createPremiereTranscript,
  createTranscriptionJob,
  exportCaptions,
  segmentCaptions,
  TranscriptSegment,
} from "../../services/local-engine.client";
import { getUxpFileSystem, saveTextWithUxp } from "../../services/file-export";

function ASSStyle(preset: SubtitlePreset): Record<string, unknown> {
  const s = preset.style;
  return {
    font_name: s.fontFamily,
    font_size: s.fontSize,
    primary_color: s.primaryColor,
    outline_color: s.outlineColor,
    outline_width: s.outlineWidth,
    shadow_distance: s.shadowDistance,
    alignment: s.alignment,
  };
}

export function useCaptionWorkflow(mediaPath: string, activePreset: SubtitlePreset) {
  const [language, setLanguage] = useState<string>("am");
  const [modelSize, setModelSize] = useState<string>("small");
  const [transcript, setTranscript] = useState<TranscriptSegment[]>([]);
  const [captions, setCaptions] = useState<{ start: number; end: number; text: string }[]>([]);
  const [captionBusy, setCaptionBusy] = useState<boolean>(false);
  const [captionError, setCaptionError] = useState<string>("");
  const [captionMessage, setCaptionMessage] = useState<string>("");
  const [wordTimestampsEnabled, setWordTimestampsEnabled] = useState<boolean>(true);
  // Monotonic id so an older segmentation response cannot overwrite newer text.
  const segmentationRequestId = useRef(0);
  // Tracks the media the current transcript belongs to; async results for a
  // previous selection are discarded instead of being attached to a new clip.
  const activeMediaPath = useRef(mediaPath);

  /* eslint-disable react-hooks/set-state-in-effect -- deliberately clearing
     derived state when the source media changes; otherwise captions from the
     previous clip could be inserted into the newly selected one. */
  useEffect(() => {
    activeMediaPath.current = mediaPath;
    segmentationRequestId.current += 1;
    setTranscript([]);
    setCaptions([]);
    setCaptionError("");
    setCaptionMessage("");
  }, [mediaPath]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const runTranscription = useCallback(async () => {
    if (!mediaPath) {
      setCaptionError("⚠️ Please select a media clip first.");
      return;
    }
    setCaptionBusy(true);
    setCaptionError("");
    setCaptionMessage("");
    const requestedMedia = mediaPath;
    try {
      const result = await createTranscriptionJob({
        source_path: mediaPath,
        language,
        model_size: modelSize,
        word_timestamps: wordTimestampsEnabled,
        sync: true,
      });
      if (activeMediaPath.current !== requestedMedia) return;
      setTranscript(result.segments);
      const segmented = await segmentCaptions({
        segments: result.segments,
        max_chars_per_line: activePreset.maxCharsPerLine,
        max_lines: activePreset.maxLines,
        min_duration: activePreset.minDuration,
        max_duration: activePreset.maxDuration,
        reading_speed_cps: activePreset.readingSpeedCps,
      });
      if (activeMediaPath.current !== requestedMedia) return;
      setCaptions(segmented.captions);
      setCaptionMessage("✅ Transcription complete. Review the transcript below and edit it.");
    } catch (error) {
      if (activeMediaPath.current !== requestedMedia) return;
      setCaptionError(
        error instanceof Error
          ? error.message
          : "Transcription failed. Check that the AI engine is running (see Settings tab), then try again."
      );
    } finally {
      setCaptionBusy(false);
    }
  }, [activePreset, language, mediaPath, modelSize, wordTimestampsEnabled]);

  const updateTranscriptText = useCallback(
    async (index: number, newText: string) => {
      const requestId = ++segmentationRequestId.current;
      const nextTranscript = [...transcript];
      nextTranscript[index] = { ...nextTranscript[index], text: newText };
      setTranscript(nextTranscript);
      try {
        const segmented = await segmentCaptions({
          segments: nextTranscript,
          max_chars_per_line: activePreset.maxCharsPerLine,
          max_lines: activePreset.maxLines,
          min_duration: activePreset.minDuration,
          max_duration: activePreset.maxDuration,
          reading_speed_cps: activePreset.readingSpeedCps,
        });
        // Drop stale responses from earlier keystrokes.
        if (requestId === segmentationRequestId.current) {
          setCaptions(segmented.captions);
        }
      } catch {
        if (requestId !== segmentationRequestId.current) return;
        setCaptions((prev) =>
          prev.map((c) =>
            c.start >= nextTranscript[index].start && c.end <= nextTranscript[index].end
              ? { ...c, text: newText }
              : c
          )
        );
      }
    },
    [activePreset, transcript]
  );

  const insertIntoPremiere = useCallback(async () => {
    setCaptionBusy(true);
    setCaptionError("");
    setCaptionMessage("");
    const requestedMedia = mediaPath;
    try {
      const transcriptResult = await createPremiereTranscript({
        captions: captions.map((c) => ({ start: c.start, end: c.end, text: c.text })),
        language,
      });
      if (activeMediaPath.current !== requestedMedia) {
        setCaptionMessage("ℹ️ Clip selection changed while preparing the transcript; nothing was inserted.");
        return;
      }
      const success = await importTranscriptToSelectedClip(transcriptResult.json);
      setCaptionMessage(
        success
          ? "✅ Transcript inserted into the selected Premiere clip."
          : "ℹ️ No timeline clip is selected, or native transcript insertion isn't available on this host. Select a clip on the timeline, or use 'Export SRT' and import it into the Premiere Text panel."
      );
    } catch (error) {
      setCaptionError(
        error instanceof Error
          ? error.message
          : "Premiere transcript insertion failed. Select an audio clip on the timeline first."
      );
    } finally {
      setCaptionBusy(false);
    }
  }, [captions, language, mediaPath]);

  const exportSubtitle = useCallback(
    async (format: "srt" | "vtt" | "ass") => {
      if (captions.length === 0) {
        setCaptionError("⚠️ No captions to export yet. Transcribe first.");
        return;
      }
      try {
        const result = await exportCaptions({
          captions,
          format,
          style: format === "ass" ? ASSStyle(activePreset) : undefined,
        });
        const suggestedName = `yenecut-captions.${format}`;
        const uxpFileSystem = getUxpFileSystem();
        if (uxpFileSystem) {
          const saved = await saveTextWithUxp(result.content, suggestedName, uxpFileSystem);
          setCaptionMessage(
            saved
              ? `✅ Exported ${captions.length} captions as ${format.toUpperCase()}.`
              : "ℹ️ Export cancelled."
          );
          return;
        }

        // Non-UXP fallback (browser dev session or tests).
        const blob = new Blob([result.content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = suggestedName;
        anchor.click();
        URL.revokeObjectURL(url);
        setCaptionMessage(`✅ Exported ${captions.length} captions as ${format.toUpperCase()}.`);
      } catch (error) {
        setCaptionError(error instanceof Error ? error.message : "Export failed");
      }
    },
    [activePreset, captions]
  );

  return {
    language,
    setLanguage,
    modelSize,
    setModelSize,
    transcript,
    captions,
    captionBusy,
    captionError,
    captionMessage,
    wordTimestampsEnabled,
    setWordTimestampsEnabled,
    runTranscription,
    updateTranscriptText,
    insertIntoPremiere,
    exportSubtitle,
  };
}
