/**
 * YeneCut AI — Premiere Pro UXP API Adapter
 *
 * All interactions with the Adobe Premiere Pro UXP host APIs
 * are centralized and isolated within this adapter.
 *
 * References:
 * - Official Adobe Premiere Pro UXP API: https://developer.adobe.com/premiere-pro/uxp/
 * - Type definitions: @adobe/premierepro
 */

export interface PremiereProjectHandle {
  name: string;
  guid: string;
}

export interface PremiereSequenceHandle {
  name: string;
  guid: string;
}

export interface ClipInfo {
  name: string;
  mediaPath: string | null;
  startInSequence: number;   // seconds on timeline
  endInSequence: number;     // seconds on timeline
  sourceInPoint: number;     // seconds in source media
  sourceOutPoint: number;    // seconds in source media
  trackIndex: number;
  trackType: "video" | "audio";
  speed?: number;            // 1.0 = normal
  isReversed?: boolean;
  isNestedSequence?: boolean;
  isAdjustmentLayer?: boolean;
}

import { getSequenceFrameRate as resolveSequenceTimecode } from "./timebase";

declare const require: (id: string) => any;

function getPremiere(): any | null {
  try {
    return require("premierepro");
  } catch {
    return null;
  }
}

export function isPremiereAvailable(): boolean {
  return getPremiere() !== null;
}

export async function getActiveProject(): Promise<any | null> {
  const ppro = getPremiere();
  if (!ppro) return null;
  try {
    return await ppro.Project.getActiveProject();
  } catch {
    return null;
  }
}

export async function getActiveSequence(project: any): Promise<any | null> {
  if (!project) return null;
  try {
    return await project.getActiveSequence();
  } catch {
    return null;
  }
}

export async function getSequenceFrameRate(sequence: unknown): Promise<string | null> {
  if (!sequence) return null;
  try {
    const info = await resolveSequenceTimecode(sequence);
    // Keep full precision: 30000/1001 fps must not become 29.97 before frame
    // alignment. Display formatting is a UI concern (see formatFrameRate).
    return String(info.frameRate);
  } catch {
    return null;
  }
}

/** Formats a frame rate for display only. Never use the rounded value for math. */
export function formatFrameRate(frameRate: string | number | null | undefined): string {
  const value = typeof frameRate === "string" ? Number(frameRate) : frameRate;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "-";
  return Number(value.toFixed(3)).toString();
}

/**
 * Retrieve user-selected clips from the active timeline sequence.
 * This replaces arbitrary project-bin item retrieval.
 */
export async function getSelectedClips(): Promise<ClipInfo[]> {
  const ppro = getPremiere();
  const project = await getActiveProject();
  if (!ppro || !project) return [];
  const sequence = await getActiveSequence(project);
  if (!sequence) return [];

  const result: ClipInfo[] = [];
  try {
    const videoTrackCount = await sequence.getVideoTrackCount();
    const audioTrackCount = await sequence.getAudioTrackCount();

    // Query video tracks for selected clips
    for (let i = 0; i < videoTrackCount; i++) {
      const track = await sequence.getVideoTrack(i);
    const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false); // includeEmptyTrackItems=false
      for (const item of items) {
        try {
          if (!(await item.getIsSelected())) continue;
          const startTime = await item.getStartTime();
          const endTime = await item.getEndTime();
          const inPoint = await item.getInPoint();
          const outPoint = await item.getOutPoint();
          let mediaPath: string | null = null;
          let isNestedSequence = false;
          try {
            const projectItem = await item.getProjectItem();
            if (projectItem) {
              mediaPath = await projectItem.getMediaFilePath();
              if (projectItem.getContentType && ppro.Constants?.ContentType) {
                const ct = await projectItem.getContentType();
                if (ct === ppro.Constants.ContentType.SEQUENCE) {
                  isNestedSequence = true;
                }
              }
            }
          } catch {
            // Media path may not be available for synthetic clips
          }

          let speed = 1.0;
          try {
            if (item.getSpeed) speed = await item.getSpeed();
          } catch {
            // Speed defaults to 1.0
          }

          let isReversed = false;
          try {
            if (item.isSpeedReversed) isReversed = (await item.isSpeedReversed()) !== 0;
          } catch {
            // Reversed defaults to false
          }

          let isAdjustmentLayer = false;
          try {
            if (item.isAdjustmentLayer) isAdjustmentLayer = await item.isAdjustmentLayer();
          } catch {
            // Adjustment layer defaults to false
          }

          result.push({
            name: (await item.getName?.()) || "Video Clip",
            mediaPath,
            startInSequence: startTime.seconds,
            endInSequence: endTime.seconds,
            sourceInPoint: inPoint.seconds,
            sourceOutPoint: outPoint.seconds,
            trackIndex: i,
            trackType: "video",
            speed,
            isReversed,
            isNestedSequence,
            isAdjustmentLayer,
          });
        } catch {
          // Ignore inaccessible clip items
        }
      }
    }

    // Query audio tracks for selected clips
    for (let i = 0; i < audioTrackCount; i++) {
      const track = await sequence.getAudioTrack(i);
      const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false); // includeEmptyTrackItems=false
      for (const item of items) {
        try {
          if (!(await item.getIsSelected())) continue;
          const startTime = await item.getStartTime();
          const endTime = await item.getEndTime();
          const inPoint = await item.getInPoint();
          const outPoint = await item.getOutPoint();
          let mediaPath: string | null = null;
          let isNestedSequence = false;
          try {
            const projectItem = await item.getProjectItem();
            if (projectItem) {
              mediaPath = await projectItem.getMediaFilePath();
              if (projectItem.getContentType && ppro.Constants?.ContentType) {
                const ct = await projectItem.getContentType();
                if (ct === ppro.Constants.ContentType.SEQUENCE) {
                  isNestedSequence = true;
                }
              }
            }
          } catch {
            // Media path may not be available
          }

          let speed = 1.0;
          try {
            if (item.getSpeed) speed = await item.getSpeed();
          } catch {
            // Optional API on older/non-retimed items; keep default 1.0
          }

          let isReversed = false;
          try {
            if (item.isSpeedReversed) isReversed = (await item.isSpeedReversed()) !== 0;
          } catch {
            // Optional API; keep default false
          }

          result.push({
            name: (await item.getName?.()) || "Audio Clip",
            mediaPath,
            startInSequence: startTime.seconds,
            endInSequence: endTime.seconds,
            sourceInPoint: inPoint.seconds,
            sourceOutPoint: outPoint.seconds,
            trackIndex: i,
            trackType: "audio",
            speed,
            isReversed,
            isNestedSequence,
            isAdjustmentLayer: false,
          });
        } catch {
          // Ignore inaccessible clip items
        }
      }
    }
  } catch (err) {
    console.warn("[YeneCut] getSelectedClips query failed:", err);
  }

  return result;
}

/**
 * Dedicated Time Mapping:
 * Maps a timestamp in source media coordinates to sequence timeline coordinates.
 */
export function mapSourceToSequenceTime(sourceTime: number, clip: ClipInfo): number | null {
  if (clip.isReversed) return null;
  if (clip.speed !== undefined && Math.abs(clip.speed - 1.0) > 0.001) return null;
  if (clip.isNestedSequence) return null;
  if (sourceTime < clip.sourceInPoint || sourceTime > clip.sourceOutPoint) {
    return null; // Timestamp falls outside this clip's used range
  }
  const offset = sourceTime - clip.sourceInPoint;
  return clip.startInSequence + offset;
}

/**
 * Maps source silence intervals to sequence timeline intervals for a specific clip.
 */
export function mapSilenceIntervalsToSequence(
  intervals: { start: number; end: number }[],
  clip: ClipInfo,
  frameRate: number
): { start: number; end: number }[] {
  assertValidFrameRate(frameRate);
  const mapped: { start: number; end: number }[] = [];
  for (const interval of intervals) {
    const clampedStart = Math.max(interval.start, clip.sourceInPoint);
    const clampedEnd = Math.min(interval.end, clip.sourceOutPoint);
    if (clampedEnd <= clampedStart) continue;

    const seqStart = mapSourceToSequenceTime(clampedStart, clip);
    const seqEnd = mapSourceToSequenceTime(clampedEnd, clip);
    if (seqStart !== null && seqEnd !== null) {
      mapped.push({ start: roundToFrames(seqStart, frameRate), end: roundToFrames(seqEnd, frameRate) });
    }
  }
  return mapped;
}

/**
 * Round a timestamp (in seconds) to the nearest frame boundary.
 *
 * Requires an authoritative frame rate. There is deliberately NO fallback:
 * silently assuming 25 fps would misalign cuts on 23.976/29.97/59.94 material.
 */
function roundToFrames(seconds: number, fps: number): number {
  assertValidFrameRate(fps);
  return Math.round(seconds * fps) / fps;
}

function assertValidFrameRate(fps: number): void {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(
      `Invalid sequence frame rate (${String(fps)}). Cannot align timeline positions without an authoritative frame rate.`
    );
  }
}

/**
 * Align seconds to the nearest Premiere frame boundary using the
 * real FrameRate object returned by sequence.getSettings().getVideoFrameRate().
 *
 * Throws when the host TickTime API or the frame rate is unavailable. There is
 * no millisecond fallback: a wrong alignment silently corrupts edit positions.
 *
 * @param ppro        - The premierepro module object
 * @param seconds     - Timestamp in seconds
 * @param frameRate   - FrameRate from sequence.getSettings().getVideoFrameRate()
 */
export function alignToFrame(ppro: any, seconds: number, frameRate: any): number {
  if (!ppro || typeof ppro.TickTime?.createWithSeconds !== "function") {
    throw new Error("Cannot align to frame: Premiere TickTime API is unavailable.");
  }
  if (!frameRate) {
    throw new Error("Cannot align to frame: sequence frame rate is unavailable.");
  }
  const tick = ppro.TickTime.createWithSeconds(seconds);
  const aligned = tick.alignToNearestFrame(frameRate);
  if (!aligned || typeof aligned.seconds !== "number" || !Number.isFinite(aligned.seconds)) {
    throw new Error("Cannot align to frame: TickTime.alignToNearestFrame returned no valid time.");
  }
  return aligned.seconds;
}

/**
 * Retrieve primary selected clip project item for transcript attachment.
 */
export async function getClipProjectItem(project: any, includeSequence = true): Promise<any | null> {
  const ppro = getPremiere();
  if (!ppro || !project) return null;
  try {
    const rootItem = await project.getRootItem();
    const items = await rootItem.getItems();
    const queue = [...items];
    while (queue.length) {
      const item = queue.shift();
      const clip = ppro.ClipProjectItem.cast(item);
      if (clip) {
        const accept = includeSequence || (await clip.getContentType()) === ppro.Constants.ContentType.MEDIA;
        if (accept) return clip;
      }
      const folder = ppro.FolderItem.cast(item);
      if (folder) {
        queue.push(...(await folder.getItems()));
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function getSelectedProjectItem(
  project: any,
  includeSequence = true,
  pproOverride?: any
): Promise<any | null> {
  const ppro = pproOverride ?? getPremiere();
  if (!ppro || !project) return null;
  try {
    const sequence = await getActiveSequence(project);
    if (sequence) {
      const videoTrackCount = await sequence.getVideoTrackCount();
      const audioTrackCount = await sequence.getAudioTrackCount();
      for (let i = 0; i < videoTrackCount; i++) {
        const track = await sequence.getVideoTrack(i);
        const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
        for (const item of items) {
          try {
            if (!(await item.getIsSelected())) continue;
            const projectItem = await item.getProjectItem();
            if (!projectItem) continue;
            const accept = includeSequence || (await projectItem.getContentType()) === ppro.Constants.ContentType.MEDIA;
            if (accept) return projectItem;
          } catch {
            // Ignore inaccessible selected items
          }
        }
      }
      for (let i = 0; i < audioTrackCount; i++) {
        const track = await sequence.getAudioTrack(i);
        const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
        for (const item of items) {
          try {
            if (!(await item.getIsSelected())) continue;
            const projectItem = await item.getProjectItem();
            if (!projectItem) continue;
            const accept = includeSequence || (await projectItem.getContentType()) === ppro.Constants.ContentType.MEDIA;
            if (accept) return projectItem;
          } catch {
            // Ignore inaccessible selected items
          }
        }
      }
    }
  } catch {
    // Selection could not be read; do NOT substitute an arbitrary bin item.
  }
  // Deliberately no project-bin fallback: attaching a transcript to the first
  // bin item when the user selected a timeline clip would target the wrong media.
  // Project-bin workflows must go through the explicit getClipProjectItem path.
  return null;
}

/**
 * Imports transcript segments into Premiere's native Transcript system.
 */
export async function importTranscriptToSelectedClip(transcriptJson: string): Promise<boolean> {
  const ppro = getPremiere();
  const project = await getActiveProject();
  if (!ppro || !project) return false;
  const clip = await getSelectedProjectItem(project, true);
  if (!clip) return false;

  try {
    let success = false;
    project.lockedAccess(() => {
      success = project.executeTransaction((compoundAction: any) => {
        const action = ppro.Transcript.createImportTextSegmentsAction(
          ppro.Transcript.importFromJSON(transcriptJson),
          clip
        );
        compoundAction.addAction(action);
      }, "YeneCut import transcript");
    });
    return success;
  } catch (error) {
    console.error("[YeneCut] Transcript import failed:", error);
    return false;
  }
}

export interface ProjectBinSelectionResult {
  ok: boolean;
  mediaPath: string;
  name: string;
  reason: string;
}

/**
 * Resolves media for the EXPLICIT Project Bin workflow.
 *
 * Prefers the user's actual Project panel selection
 * (`ProjectItemSelection.getSelection(project)`). If nothing is selected it
 * only auto-picks when the bin contains exactly one media item. Multiple
 * candidates are refused rather than silently choosing the first one.
 *
 * `pproOverride` exists for unit tests; production callers omit it.
 */
export async function resolveProjectBinSelection(
  project: any,
  pproOverride?: any
): Promise<ProjectBinSelectionResult> {
  const ppro = pproOverride ?? getPremiere();
  if (!ppro || !project) {
    return { ok: false, mediaPath: "", name: "", reason: "Premiere Pro project is not available." };
  }

  try {
    const collectMedia = async (items: any[]): Promise<{ path: string; name: string }[]> => {
      const media: { path: string; name: string }[] = [];
      for (const item of items || []) {
        const clip = ppro.ClipProjectItem.cast(item);
        if (!clip) continue;
        if ((await clip.getContentType()) !== ppro.Constants.ContentType.MEDIA) continue;
        const path = await clip.getMediaFilePath();
        if (!path) continue;
        let name = "";
        try {
          name = (await clip.getName()) || "";
        } catch {
          // Name is optional; the path is the identity used downstream.
        }
        media.push({ path, name });
      }
      return media;
    };

    if (ppro.ProjectItemSelection?.getSelection) {
      const selection = await ppro.ProjectItemSelection.getSelection(project);
      const selectedMedia = await collectMedia(await selection.getItems());
      if (selectedMedia.length > 1) {
        return {
          ok: false,
          mediaPath: "",
          name: "",
          reason: `${selectedMedia.length} media items are selected in the Project panel. Select exactly one.`,
        };
      }
      if (selectedMedia.length === 1) {
        return { ok: true, mediaPath: selectedMedia[0].path, name: selectedMedia[0].name, reason: "" };
      }
    }

    const rootItem = await project.getRootItem();
    const binMedia = await collectMedia(await rootItem.getItems());
    if (binMedia.length === 1) {
      return { ok: true, mediaPath: binMedia[0].path, name: binMedia[0].name, reason: "" };
    }
    if (binMedia.length === 0) {
      return { ok: false, mediaPath: "", name: "", reason: "No media items found in the Project Bin." };
    }
    return {
      ok: false,
      mediaPath: "",
      name: "",
      reason: `The Project Bin contains ${binMedia.length} media items. Select exactly one in the Project panel first.`,
    };
  } catch (err) {
    return {
      ok: false,
      mediaPath: "",
      name: "",
      reason: `Could not read Project panel selection: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Convenience wrapper: media path for the explicit Project Bin workflow, or null. */
export async function getMediaFilePath(project: any): Promise<string | null> {
  const result = await resolveProjectBinSelection(project);
  return result.ok ? result.mediaPath : null;
}
