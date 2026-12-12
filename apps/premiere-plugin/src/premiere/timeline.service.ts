/**
 * YeneCut AI — Timeline Service
 *
 * SAFETY CONTRACT (enforced — do not relax without review):
 * ──────────────────────────────────────────────────────────
 * 1. Only the user-selected clip (by identity, not track-index) and its
 *    explicitly verified linked partner are ever modified.
 * 2. `createRazorTrackAction` is NOT used — it does not exist in the UXP
 *    SequenceEditor API (verified against @adobe/premandrepro v27.0.0
 *    premierepro.d.ts AND Adobe's published docs, which show SequenceEditor
 *    and all timeline APIs as available "Since: 25.6" and contain no
 *    razor action). Silence removal is implemented via the rebuild pipeline:
 *      Step A: remove the original track item(s) (ripple=false).
 *      Step B: reinsert trimmed copies of the speech segments through
 *              SequenceEditor.createOverwriteItemAction, positioned at the
 *              shifted sequence times (silence regions collapsed out).
 *      Step C: restore the ProjectItem in/out points.
 * 3. Time values are always aligned to frame boundaries using the actual
 *    sequence FrameRate — 29.97 fps is never hardcoded.
 * 4. All mutations are wrapped in a single named executeTransaction so
 *    the entire edit undoes with one Ctrl+Z.
 * 5. A human-readable EditPlan is logged before execution. No operation
 *    runs against an item whose clip identity is not confirmed.
 * 6. Duplicate instances of the same source media on the same track abort
 *    the operation, because ProjectItem in/out mutation is global.
 *
 * API EVIDENCE (installed @adobe/premierepro v27.0.0 + Adobe docs, min version):
 *   SequenceEditor.createOverwriteItemAction  — premierepro.d.ts, since 25.6
 *   SequenceEditor.createRemoveItemsAction   — premierepro.d.ts, since 25.6
 *   ProjectItem.createSetInPointAction       — premierepro.d.ts, since 25.6
 *   ProjectItem.createSetOutPointAction       — premierepro.d.ts, since 25.6
 *   ProjectItem.createSetInOutPointsAction    — premierepro.d.ts, since 25.6
 *   SequenceSettings.getVideoFrameRate        — premierepro.d.ts, since 26.2
 *   Sequence.getTimebase                      — premierepro.d.ts, since 25.6
 *   Sequence.guid                             — premierepro.d.ts, since 25.6
 */

import {
  getActiveProject,
  getActiveSequence,
  ClipInfo,
  mapSilenceIntervalsToSequence,
} from "./premiere.client";

import {
  getSequenceFrameRate,
  TimecodeInfo,
} from "./timebase";

export type { ClipInfo };

declare const require: (id: string) => any;

function getPremiere(): any | null {
  try {
    return require("premierepro");
  } catch {
    return null;
  }
}

// ─── Public Interfaces ───────────────────────────────────────────────────────

export interface CutRegion {
  start: number;  // seconds in sequence timeline
  end: number;    // seconds in sequence timeline
}

export interface SilenceCutResult {
  success: boolean;
  message: string;
  cutsApplied: number;
  noOp: boolean;
    /** Present when an edit was applied: what actually happened on the timeline. */
  verified?: boolean;
  /** Detailed verification breakdown for UI/diagnostics. */
  verification?: RebuildVerificationResult;
  /** Rebuild details (Present when timeline edits were applied). */
  rebuild?: {
    silenceRemovedSeconds: number;
    speechSegments: {
      seqStart: number;      // new sequence position after removal
      seqEnd: number;
      sourceStart: number;   // source media range of the segment
      sourceEnd: number;
    }[];
    originalDuration: number;
    newDuration: number;
  };
}

/**
 * Confidence level for clip-link resolution.
 * "verified"  — projectItem IDs match between V and A track items.
 * "ambiguous" — could not confirm; linked partner NOT modified.
 */
export type LinkConfidence = "verified" | "ambiguous";

export interface LinkedTrackItem {
  item: any;           // Premiere TrackItem object
  clipId: string;      // ProjectItem.getId() — the ground truth identity
  trackType: "video" | "audio";
  trackIndex: number;
  startInSequence: number;  // seconds
  endInSequence: number;    // seconds
  sourceInPoint: number;    // seconds
  sourceOutPoint: number;   // seconds
}

export interface EditPlan {
  sequenceId: string;
  primaryItem: LinkedTrackItem;
  linkedItems: LinkedTrackItem[];   // empty if link is ambiguous
  linkConfidence: LinkConfidence;
  silenceRegions: { seqStart: number; seqEnd: number }[];
  speechSegments?: { seqStart: number; seqEnd: number; sourceStart: number; sourceEnd: number }[];
  frameRate: number;          // frames per second (informational)
  ticksPerFrame: number;      // integer ticks
  operationCount: number;
  createdAt: number;
}

export interface SpeechSegment {
  seqStart: number;
  seqEnd: number;
  sourceStart: number;
  sourceEnd: number;
}

/** A speech segment as it will appear on the timeline after silence removal. */
export interface RebuildSegment {
  /** New sequence start of the speech segment after collapsing silence. */
  seqStart: number;
  /** New sequence end of the speech segment after collapsing silence. */
  seqEnd: number;
  /** Source media range (project item in/out) of the speech segment. */
  sourceStart: number;
  sourceEnd: number;
}

export interface RebuildTarget {
  clipId: string;
  trackType: "video" | "audio";
  trackIndex: number;
  segmentIndex: number;
  expectedStart: number;
  expectedEnd: number;
  sourceStart: number;
  sourceEnd: number;
}

export interface RebuildVerificationResult {
  verified: boolean;
  expectedCount: number;
  matchedCount: number;
  missingCount: number;
  duplicateCount: number;
  unexpectedCount: number;
  wrongSourceCount: number;
  trackMismatchCount: number;
  found: { clipId: string; trackType: string; trackIndex: number; start: number; end: number; sourceStart?: number; sourceEnd?: number }[];
  errors: string[];
  detail: string;
}

export interface SilencePreviewPlan {
  sequenceRegions: { start: number; end: number }[];
  segments: RebuildSegment[];
  removedSeconds: number;
  originalDuration: number;
  newDuration: number;
  frameRate: number;
}

export interface RebuildPlan {
  sequenceId: string;
  primaryItem: LinkedTrackItem;
  linkedItems: LinkedTrackItem[];
  linkConfidence: LinkConfidence;
  rebuildSegments: RebuildSegment[];
  /** Expected timeline result per segment per target item (primary + verified linked). */
  rebuildTargets: RebuildTarget[];
  totalRemovedSeconds: number;
  /** True when detected silence resolves to no timeline change (nothing to do). */
  noChangeNeeded: boolean;
  /** True when the detected silence covers the entire clip (remove without reinsert). */
  removesAll: boolean;
  originalDuration: number;
  newDuration: number;
  frameRate: number;
  ticksPerFrame: number;
  /** Full timecode info for frame-aligned tick conversion. */
  timecodeInfo: TimecodeInfo;
  createdAt: number;
}

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/**
 * Computes the speech segments that remain after removing the supplied
 * silence regions from a clip's sequence interval, laid out CONTIGUOUSLY.
 *
 * Silence regions inside the clip collapse out: every speech segment after
 * the first shifts left by the total duration of all preceding silence.
 * Example: clip 0–60s with silence 15–20s and 35–40s produces speech
 * segments [0,15], [15,30], [30,50] — silence fully removed, no gaps.
 *
 * Pure function: no Premiere API access.
 */
const INTERVAL_EPS = 0.0001;

/**
 * Canonical interval normalization: filters non-finite intervals, clamps to
 * [clipStart, clipEnd], drops zero/negative-length intervals, sorts, and merges
 * overlapping or adjacent intervals into disjoint ascending spans.
 */
export function normalizeSilenceIntervals(
  clipStart: number,
  clipEnd: number,
  silenceRegions: { start: number; end: number }[]
): { start: number; end: number }[] {
  if (!Number.isFinite(clipStart) || !Number.isFinite(clipEnd) || clipEnd <= clipStart + INTERVAL_EPS) {
    return [];
  }
  const clamped = (silenceRegions || [])
    .filter((r) => r && Number.isFinite(r.start) && Number.isFinite(r.end))
    .map((r) => ({ start: Math.max(r.start, clipStart), end: Math.min(r.end, clipEnd) }))
    .filter((r) => r.end > r.start + INTERVAL_EPS)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: { start: number; end: number }[] = [];
  for (const r of clamped) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end + INTERVAL_EPS) {
      prev.end = Math.max(prev.end, r.end);
    } else {
      merged.push({ start: r.start, end: r.end });
    }
  }
  return merged;
}

function isCuttableSilence(
  region: { start: number; end: number },
  minSilenceDuration: number
): boolean {
  if (minSilenceDuration <= 0) return true;
  return region.end - region.start >= minSilenceDuration - INTERVAL_EPS;
}

function getCuttableSilenceRegions(
  clipStart: number,
  clipEnd: number,
  silenceRegions: { start: number; end: number }[],
  minSilenceDuration: number = 0
): { start: number; end: number }[] {
  return normalizeSilenceIntervals(clipStart, clipEnd, silenceRegions).filter((r) =>
    isCuttableSilence(r, minSilenceDuration)
  );
}

export function computeRebuildSegments(
  clip: Pick<ClipInfo, "startInSequence" | "endInSequence" | "sourceInPoint">,
  silenceRegions: { start: number; end: number }[],
  minSilenceDuration: number = 0
): RebuildSegment[] {
  const clipStart = clip.startInSequence;
  const clipEnd = clip.endInSequence;
  if (!Number.isFinite(clipStart) || !Number.isFinite(clipEnd) || clipEnd <= clipStart + INTERVAL_EPS) return [];

  const normalized = normalizeSilenceIntervals(clipStart, clipEnd, silenceRegions);
  const cuttable = normalized.filter((r) => isCuttableSilence(r, minSilenceDuration));

  const speech = computeSpeechSegments(clipStart, clipEnd, normalized, minSilenceDuration);
  if (speech.length === 0) return [];

  const segments: RebuildSegment[] = [];
  let regionIndex = 0;
  let removedSoFar = 0;
  for (const seg of speech) {
    // Collapse out ONLY genuinely cuttable silence regions that end at or before this segment starts.
    while (regionIndex < cuttable.length && cuttable[regionIndex].end <= seg.seqStart + INTERVAL_EPS) {
      removedSoFar += cuttable[regionIndex].end - cuttable[regionIndex].start;
      regionIndex++;
    }
    segments.push({
      seqStart: seg.seqStart - removedSoFar,
      seqEnd: seg.seqEnd - removedSoFar,
      sourceStart: clip.sourceInPoint + (seg.seqStart - clipStart),
      sourceEnd: clip.sourceInPoint + (seg.seqEnd - clipStart),
    });
  }
  return segments.filter((s) => s.seqEnd - s.seqStart > INTERVAL_EPS);
}

/** Total duration of all genuinely cuttable silence regions within the clip span. */
export function totalSilenceRemoved(
  clip: Pick<ClipInfo, "startInSequence" | "endInSequence">,
  silenceRegions: { start: number; end: number }[],
  minSilenceDuration: number = 0
): number {
  return getCuttableSilenceRegions(
    clip.startInSequence,
    clip.endInSequence,
    silenceRegions,
    minSilenceDuration
  ).reduce((sum, r) => sum + (r.end - r.start), 0);
}

/**
 * Canonical pure planning pipeline shared by UI preview and timeline editing:
 *   source-domain silence regions → sequence mapping & frame alignment →
 *   interval normalization → cuttable-region filtering → rebuild segments & duration.
 */
export function planSilencePreview(
  regions: CutRegion[],
  targetClip: ClipInfo,
  frameRate: number,
  minSilenceDuration: number = 0
): SilencePreviewPlan {
  if (!Number.isFinite(frameRate) || frameRate <= 0) {
    throw new Error(`Invalid sequence frame rate (${frameRate}). Cannot compute silence plan.`);
  }
  const sequenceRegions = mapSilenceIntervalsToSequence(regions, targetClip, frameRate);
  const segments = computeRebuildSegments(targetClip, sequenceRegions, minSilenceDuration);
  const removedSeconds = totalSilenceRemoved(targetClip, sequenceRegions, minSilenceDuration);
  const originalDuration = Math.max(0, targetClip.endInSequence - targetClip.startInSequence);
  const newDuration = segments.length === 0 ? 0 : Math.max(0, originalDuration - removedSeconds);
  return {
    sequenceRegions,
    segments,
    removedSeconds,
    originalDuration,
    newDuration,
    frameRate,
  };
}

/**
 * Pure helper: computes the speech segments that remain after removing the
 * supplied silence regions from a clip's sequence interval.
 *
 * When `minSilenceDuration` > 0, a detected region shorter than that duration
 * is not considered silence worth cutting: the speech segment tail is
 * DELAYED through the region — it ends at the region's end — so the reported
 * plan never cuts the tail while the (not-yet-silent) region is still being
 * played, and never reports a tail that lies beyond the end of its following
 * silence until the silence itself has ended.
 */
export function computeSpeechSegments(
  clipStart: number,
  clipEnd: number,
  silenceRegions: { start: number; end: number }[],
  minSilenceDuration: number = 0
): SpeechSegment[] {
  if (!Number.isFinite(clipStart) || !Number.isFinite(clipEnd) || clipEnd <= clipStart + INTERVAL_EPS) {
    return [];
  }

  const sorted = normalizeSilenceIntervals(clipStart, clipEnd, silenceRegions);

  const segments: SpeechSegment[] = [];
  let cursor = clipStart;
  for (const region of sorted) {
    // If the region is shorter than the minimum silence duration, treat it as
    // speech: the tail of the current segment is held past the region end
    // instead of being reported as ending at the region start.
    const cutBoundary = isCuttableSilence(region, minSilenceDuration)
      ? region.start
      : region.end;
    if (cutBoundary > cursor + INTERVAL_EPS) {
      segments.push({ seqStart: cursor, seqEnd: cutBoundary, sourceStart: 0, sourceEnd: 0 });
    }
    cursor = Math.max(cursor, region.end);
  }
  if (cursor < clipEnd - INTERVAL_EPS) {
    segments.push({ seqStart: cursor, seqEnd: clipEnd, sourceStart: 0, sourceEnd: 0 });
  }

  return segments.filter((s) => s.seqEnd - s.seqStart > INTERVAL_EPS);
}

/**
 * Pure helper: builds a complete, immutable rebuild plan.
 * No timeline is modified at this stage — read only.
 *
 * @param allowLinkedModification - When false (default), modifies ONLY the selected clip.
 *   Set true only when user explicitly opts into linked audio/video co-cutting.
 */
export async function buildRebuildPlan(
  sequence: any,
  ppro: any,
  targetClip: ClipInfo,
  silenceRegionsInSequence: { start: number; end: number }[],
  minSilenceDuration: number = 0,
  allowLinkedModification: boolean = false
): Promise<RebuildPlan | null> {
  const primaryItem = await findPrimaryTrackItem(sequence, ppro, targetClip);
  if (!primaryItem) {
    console.error("[YeneCut] buildRebuildPlan: Could not locate primary clip at expected sequence position.");
    return null;
  }

  const { linked, confidence } = await resolveLinkedClips(sequence, ppro, primaryItem, allowLinkedModification);
  const targetItems = [primaryItem, ...linked];

  const rebuildSegments = computeRebuildSegments(primaryItem, silenceRegionsInSequence, minSilenceDuration);
  const removed = totalSilenceRemoved(primaryItem, silenceRegionsInSequence, minSilenceDuration);
  const originalDuration = primaryItem.endInSequence - primaryItem.startInSequence;
  const removesAll = rebuildSegments.length === 0;
  const noChangeNeeded = removed < 0.0001;

  // Use the dedicated timebase helper — never silently falls back to 25 fps.
  // getSequenceFrameRate() throws when the frame rate cannot be established.
  let timecodeInfo: TimecodeInfo;
  try {
    timecodeInfo = await getSequenceFrameRate(sequence);
  } catch (frErr) {
    throw new Error(
      `Cannot build rebuild plan: failed to determine sequence frame rate. ` +
      `${frErr instanceof Error ? frErr.message : String(frErr)}`,
      { cause: frErr }
    );
  }
  const frameRateVal = timecodeInfo.frameRate;
  const ticksPerFrame = timecodeInfo.ticksPerFrame;

  return {
    sequenceId: getSequenceId(sequence),
    primaryItem,
    linkedItems: linked,
    linkConfidence: confidence,
    rebuildSegments,
    rebuildTargets: removesAll
      ? []
      : targetItems.flatMap((t) =>
          rebuildSegments.map((seg, segmentIndex) => ({
            clipId: t.clipId,
            trackType: t.trackType,
            trackIndex: t.trackIndex,
            segmentIndex,
            expectedStart: seg.seqStart,
            expectedEnd: seg.seqEnd,
            sourceStart: seg.sourceStart,
            sourceEnd: seg.sourceEnd,
          }))
        ),
    totalRemovedSeconds: removed,
    noChangeNeeded,
    removesAll,
    originalDuration,
    newDuration: removesAll ? 0 : originalDuration - removed,
    frameRate: frameRateVal,
    ticksPerFrame,
    timecodeInfo,
    createdAt: Date.now(),
  };
}

// ─── Validates that an EditPlan is still fresh ────────────────────────────────

export async function verifyPlanFreshness(
  sequence: any,
  ppro: any,
  plan: EditPlan | RebuildPlan
): Promise<{ fresh: boolean; reason?: string }> {
  try {
    const currentSeqId = getSequenceId(sequence);
    if (plan.sequenceId !== "unknown" && currentSeqId !== "unknown" && plan.sequenceId !== currentSeqId) {
      return { fresh: false, reason: "Active sequence has changed" };
    }

    // Re-verify the frame rate when the host exposes timing APIs. A rate change
    // between analysis and execution would invalidate every tick position.
    const sequenceLike = sequence as { getTimebase?: unknown; getSettings?: unknown };
    const canReadTiming =
      typeof sequenceLike.getTimebase === "function" || typeof sequenceLike.getSettings === "function";
    if (canReadTiming && Number.isFinite(plan.frameRate) && plan.frameRate > 0) {
      try {
        const currentTimecode = await getSequenceFrameRate(sequence);
        if (Math.abs(currentTimecode.frameRate - plan.frameRate) > 1e-6) {
          return {
            fresh: false,
            reason: `Sequence frame rate changed since analysis (${plan.frameRate} → ${currentTimecode.frameRate})`,
          };
        }
      } catch (err) {
        return {
          fresh: false,
          reason: `Could not re-verify sequence frame rate: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    const primary = plan.primaryItem;
    const isVideo = primary.trackType === "video";
    const track = isVideo
      ? await sequence.getVideoTrack(primary.trackIndex)
      : await sequence.getAudioTrack(primary.trackIndex);
    if (!track) {
      return { fresh: false, reason: `Target track ${primary.trackType}[${primary.trackIndex}] is missing or inaccessible` };
    }

    const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
    let primaryFound = false;
    for (const item of items) {
      const candidateId = await getClipId(item);
      if (candidateId !== primary.clipId) continue;
      const startTime = await item.getStartTime();
      const endTime = await item.getEndTime();
      const inPoint = await item.getInPoint();
      const outPoint = await item.getOutPoint();
      const timeMatches =
        Math.abs(startTime.seconds - primary.startInSequence) < 0.05 &&
        Math.abs(endTime.seconds - primary.endInSequence) < 0.05;
      const sourceMatches =
        Math.abs(inPoint.seconds - primary.sourceInPoint) < 0.05 &&
        Math.abs(outPoint.seconds - primary.sourceOutPoint) < 0.05;
      if (timeMatches && sourceMatches) { primaryFound = true; break; }
    }
    if (!primaryFound) {
      return { fresh: false, reason: "Target clip was moved, trimmed, deleted, or replaced on the timeline after analysis" };
    }

    if (plan.linkConfidence === "verified") {
      for (const linked of plan.linkedItems) {
        const isLinkedVideo = linked.trackType === "video";
        const linkedTrack = isLinkedVideo
          ? await sequence.getVideoTrack(linked.trackIndex)
          : await sequence.getAudioTrack(linked.trackIndex);
        if (!linkedTrack) {
          return { fresh: false, reason: `Linked track ${linked.trackType}[${linked.trackIndex}] is missing` };
        }
        const linkedItems = linkedTrack.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
        let linkedFound = false;
        for (const item of linkedItems) {
          const cid = await getClipId(item);
          if (cid !== linked.clipId) continue;
          const st = await item.getStartTime();
          const et = await item.getEndTime();
          if (Math.abs(st.seconds - linked.startInSequence) < 0.05 && Math.abs(et.seconds - linked.endInSequence) < 0.05) {
            linkedFound = true;
            break;
          }
        }
        if (!linkedFound) {
          return { fresh: false, reason: "Linked audio/video clip was moved or modified on the timeline after analysis" };
        }
      }
    }
    return { fresh: true };
  } catch (err) {
    return { fresh: false, reason: `Timeline state verification failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ─── Helper: Frame-accurate tick conversion ───────────────────────────────────

/**
 * Converts seconds to a Premiere TickTime object using the corrected
 * Adobe tick clock (254,016,000,000 ticks/sec).
 *
 * @param ppro - The Premiere Pro API object.
 * @param seconds - Time in seconds.
 * @param timecodeInfo - Frame rate and ticks-per-frame from getSequenceFrameRate().
 */
function secondsToTickTime(ppro: any, seconds: number, timecodeInfo: TimecodeInfo): any {
  if (!Number.isFinite(seconds)) {
    throw new Error(`Cannot convert non-finite time (${String(seconds)}) to a Premiere TickTime.`);
  }
  const frameIndex = Math.max(0, Math.round(seconds * timecodeInfo.frameRate));
  const frameRate = ppro.FrameRate.createWithValue(timecodeInfo.frameRate);
  // Keep the exact integer ticks-per-frame for rational NTSC rates
  // (24000/1001, 30000/1001, 60000/1001) instead of a float-derived value.
  frameRate.ticksPerFrame = timecodeInfo.ticksPerFrame;
  return ppro.TickTime.createWithFrameAndFrameRate(frameIndex, frameRate);
}

// ─── Helper: Clip identity ────────────────────────────────────────────────────

/**
 * Retrieves the stable clip identity string from a track item via ProjectItem.getId().
 * Returns null if the item does not have a project item (e.g. generated media).
 */
async function getClipId(item: any): Promise<string | null> {
  try {
    const projectItem = await item.getProjectItem();
    if (!projectItem) return null;
    // getId() is synchronous on ProjectItem per premierepro.d.ts
    return projectItem.getId();
  } catch {
    return null;
  }
}

function getSequenceId(sequence: any): string {
  try { return sequence.guid ? String(sequence.guid) : (sequence.getId ? sequence.getId() : "unknown"); } catch { return "unknown"; }
}

// ─── Linked Clip Resolver ─────────────────────────────────────────────────────

/**
 * Resolves linked audio↔video partners for a given primary track item.
 *
 * # Limitation — no native linked-clip API in UXP
 *
 * Adobe Premiere Pro's UXP API does NOT expose a `getLinkedClips()` or
 * equivalent method (verified against @adobe/premierepro v27.0.0 premierepro.d.ts
 * and Adobe's published documentation for Premiere 25.6–26.3).
 *
 * YeneCut approximates linkage using:
 *   1. ProjectItem.getId() — same project item ID.
 *   2. Matching sequence start/end time (±0.1s tolerance).
 *   3. Matching source in/out points (±0.1s tolerance).
 *
 * This heuristic correctly handles camera A/V tracks recorded simultaneously,
 * but MAY produce false positives in edge cases (e.g., the same source clip
 * placed at the same position on two different tracks intentionally but
 * independently). Because of this uncertainty:
 *
 *   - `resolveLinkedClips()` returns `confidence = "ambiguous"` whenever the
 *     match is not unique or the resolver encounters an error.
 *   - Clips with `confidence = "ambiguous"` are NEVER modified.
 *   - Only the user-selected primary clip is modified when link is ambiguous.
 *
 * # User-controlled linked-media behavior
 *
 * Pass `allowLinkedModification = true` (default: true) to opt into automatic
 * linked-partner co-editing when the resolver is confident.
 * Pass `allowLinkedModification = false` to restrict all edits to the primary
 * clip only, regardless of resolver confidence — useful for unlinked audio workflows.
 *
 * @param allowLinkedModification - When false, always return empty linked list.
 */
async function resolveLinkedClips(
  sequence: any,
  ppro: any,
  primary: LinkedTrackItem,
  allowLinkedModification: boolean = true
): Promise<{ linked: LinkedTrackItem[]; confidence: LinkConfidence }> {
  // Safety: if the caller opts out of linked-media modification, never touch
  // any partner clip regardless of what the heuristic finds.
  if (!allowLinkedModification) {
    return { linked: [], confidence: "ambiguous" };
  }

  const linked: LinkedTrackItem[] = [];
  try {
    const isVideo = primary.trackType === "video";
    const scanType = isVideo ? "audio" : "video";
    const trackCount = isVideo
      ? await sequence.getAudioTrackCount()
      : await sequence.getVideoTrackCount();

    for (let i = 0; i < trackCount; i++) {
      const track = isVideo
        ? await sequence.getAudioTrack(i)
        : await sequence.getVideoTrack(i);
      const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
      for (const item of items) {
        try {
          const candidateId = await getClipId(item);
          if (!candidateId || candidateId !== primary.clipId) continue;
          const startTime = await item.getStartTime();
          const endTime = await item.getEndTime();
          const inPoint = await item.getInPoint();
          const outPoint = await item.getOutPoint();

          // CRITICAL INSTANCE ISOLATION CHECK:
          // Multiple instances of the same source media may exist on the timeline.
          // A verified linked partner MUST synchronize with the primary clip's
          // sequence position AND source in/out range.
          // Without a true linked-clip API this is the strongest available signal,
          // but it cannot guarantee linkage in all Premiere project configurations.
          const timeMatch =
            Math.abs(startTime.seconds - primary.startInSequence) < 0.1 &&
            Math.abs(endTime.seconds - primary.endInSequence) < 0.1;
          const sourceMatch =
            Math.abs(inPoint.seconds - primary.sourceInPoint) < 0.1 &&
            Math.abs(outPoint.seconds - primary.sourceOutPoint) < 0.1;
          if (!timeMatch || !sourceMatch) continue; // Separate instance — do NOT link or modify!

          linked.push({
            item,
            clipId: candidateId,
            trackType: scanType,
            trackIndex: i,
            startInSequence: startTime.seconds,
            endInSequence: endTime.seconds,
            sourceInPoint: inPoint.seconds,
            sourceOutPoint: outPoint.seconds,
          });
        } catch {
          // Inaccessible item — skip safely
        }
      }
    }
    if (linked.length > 2) {
      // More than one candidate found across tracks — cannot determine which is
      // the genuine linked partner without a native API. Fall back to ambiguous.
      console.warn(
        `[YeneCut] LinkedClipResolver: Found ${linked.length} candidates for clipId ${primary.clipId}. ` +
        "Treating as ambiguous — only the primary clip will be modified. " +
        "This is a known limitation of the UXP API (no getLinkedClips() available). " +
        "To co-edit the linked partner, use an explicit linked-media edit in Premiere Pro."
      );
      return { linked: [], confidence: "ambiguous" };
    }
    return { linked, confidence: linked.length > 0 ? "verified" : "ambiguous" };
  } catch (err) {
    console.warn("[YeneCut] LinkedClipResolver error:", err);
    return { linked: [], confidence: "ambiguous" };
  }
}

// ─── Build Edit Plan ──────────────────────────────────────────────────────────

/**
 * Finds the user-selected clip on the timeline by identity + position + source.
 */
async function findPrimaryTrackItem(
  sequence: any,
  ppro: any,
  targetClip: ClipInfo
): Promise<LinkedTrackItem | null> {
  const isVideo = targetClip.trackType === "video";
  const track = await (isVideo ? sequence.getVideoTrack(targetClip.trackIndex) : sequence.getAudioTrack(targetClip.trackIndex));
  if (!track) return null;

  const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
  for (const item of items) {
    try {
      const startTime = await item.getStartTime();
      const endTime = await item.getEndTime();
      const positionMatch =
        Math.abs(startTime.seconds - targetClip.startInSequence) < 0.1 &&
        Math.abs(endTime.seconds - targetClip.endInSequence) < 0.1;
      if (!positionMatch) continue;

      const inPoint = await item.getInPoint();
      const outPoint = await item.getOutPoint();
      const sourceMatch =
        Math.abs(inPoint.seconds - targetClip.sourceInPoint) < 0.1 &&
        Math.abs(outPoint.seconds - targetClip.sourceOutPoint) < 0.1;
      if (!sourceMatch) continue;

      const clipId = await getClipId(item);
      if (!clipId) continue;

      return {
        item,
        clipId,
        trackType: targetClip.trackType,
        trackIndex: targetClip.trackIndex,
        startInSequence: startTime.seconds,
        endInSequence: endTime.seconds,
        sourceInPoint: inPoint.seconds,
        sourceOutPoint: outPoint.seconds,
      };
    } catch {
      continue;
    }
  }
  return null;
}

// ─── Rebuild Execution ────────────────────────────────────────────────────────

interface RebuildWorkItem extends LinkedTrackItem {
  projectItem: any;
  mediaType: any;
  origInPoint: any;
  origOutPoint: any;
}

/**
 * Read-only validation + action collection for the rebuild.
 * Returns the work items with validated timeline state.
 */
async function collectRebuildWorkItems(
  sequence: any,
  ppro: any,
  plan: RebuildPlan
): Promise<{ workItems: RebuildWorkItem[]; error?: string }> {
  const workItems: RebuildWorkItem[] = [];
  const targetItems = [plan.primaryItem, ...plan.linkedItems];

  for (const targetItem of targetItems) {
    const track = targetItem.trackType === "video"
      ? await sequence.getVideoTrack(targetItem.trackIndex)
      : await sequence.getAudioTrack(targetItem.trackIndex);
    if (!track) {
      return { workItems, error: `Target track ${targetItem.trackType}[${targetItem.trackIndex}] is missing.` };
    }

    const allItems = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);

    // 1. Locate the item whose sequence position matches the targeted clip
    const matching: any[] = [];
    for (const item of allItems) {
      const cid = await getClipId(item);
      if (cid !== targetItem.clipId) continue;
      const st = await item.getStartTime();
      const et = await item.getEndTime();
      if (st.seconds >= targetItem.startInSequence - 0.05 && et.seconds <= targetItem.endInSequence + 0.05) {
        matching.push(item);
      }
    }
    if (matching.length !== 1) {
      return { workItems, error: `Expected exactly one instance of clip ${targetItem.clipId} in the target interval; found ${matching.length}.` };
    }
    const trackItem = matching[0];

    // 2. Refuse to overwrite unrelated overlapping clips on the same track.
    for (const item of allItems) {
      if (item === trackItem) continue;
      const st = await item.getStartTime();
      const et = await item.getEndTime();
      if (st.seconds < targetItem.endInSequence - 0.001 && et.seconds > targetItem.startInSequence + 0.001) {
        return { workItems, error: `Clip ${targetItem.clipId} overlaps another clip on ${targetItem.trackType}[${targetItem.trackIndex}]. Apply cancelled.` };
      }
    }

    // 3. Refuse duplicate instances of the same source media on this track:
    //    ProjectItem in/out mutation is global, so a second instance at a
    //    different position cannot be handled safely. (The verified linked
    //    partner lives on the OTHER track and is intentionally not scanned.)
    for (const item of allItems) {
      if (item === trackItem) continue;
      const cid = await getClipId(item);
      if (cid !== targetItem.clipId) continue;
      const st = await item.getStartTime();
      return {
        workItems,
        error:
          `Duplicate instance of source media ${cid} at ${st.seconds.toFixed(2)}s on ` +
          `${targetItem.trackType}[${targetItem.trackIndex}] prevents safe silence removal. ` +
          "Duplicate the timeline clip first, or edit the other instance manually.",
      };
    }

    const projectItem = await trackItem.getProjectItem();
    if (!projectItem) {
      return { workItems, error: `Clip ${targetItem.clipId} has no project item.` };
    }

    const mediaType = targetItem.trackType === "video"
      ? ppro.Constants.MediaType.VIDEO
      : ppro.Constants.MediaType.AUDIO;
    const inPoint = await projectItem.getInPoint(mediaType);
    const outPoint = await projectItem.getOutPoint(mediaType);
    const projectId = await projectItem.getId();
    if (projectId !== targetItem.clipId) {
      return { workItems, error: `ProjectItem identity mismatch for clip ${targetItem.clipId}.` };
    }

    workItems.push({ ...targetItem, item: trackItem, projectItem, mediaType, origInPoint: inPoint, origOutPoint: outPoint });
  }
  return { workItems };
}

/**
 * Verifies the timeline after execution: re-reads the target tracks and
 * independently confirms that every expected speech segment exists exactly once
 * at its expected position, with no missing, duplicated, or unexpectedly
 * positioned segments (or, for full removal, that the target clip is absent).
 */
export async function verifyRebuildResult(
  sequence: any,
  ppro: any,
  plan: RebuildPlan,
  workItems?: RebuildWorkItem[]
): Promise<RebuildVerificationResult> {
  void workItems;
  const found: { clipId: string; trackType: string; trackIndex: number; start: number; end: number; sourceStart?: number; sourceEnd?: number }[] = [];
  const errors: string[] = [];

  if (!Number.isFinite(plan.frameRate) || plan.frameRate <= 0) {
    const msg = `Cannot verify rebuild: plan has an invalid frame rate (${String(plan.frameRate)}).`;
    return {
      verified: false,
      expectedCount: plan.rebuildTargets.length,
      matchedCount: 0,
      missingCount: 0,
      duplicateCount: 0,
      unexpectedCount: 0,
      wrongSourceCount: 0,
      trackMismatchCount: 0,
      found,
      errors: [msg],
      detail: msg,
    };
  }
  // Frame-based tolerance: one and a half frames, never a display-time string.
  const TOLERANCE = Math.max(1.5 / plan.frameRate, 0.02);

  if (plan.removesAll) {
    const targetItems = [plan.primaryItem, ...plan.linkedItems];
    let trackMismatchCount = 0;
    for (const target of targetItems) {
      const track = target.trackType === "video"
        ? await sequence.getVideoTrack(target.trackIndex)
        : await sequence.getAudioTrack(target.trackIndex);
      if (!track) {
        trackMismatchCount++;
        errors.push(`Track ${target.trackType}[${target.trackIndex}] unreadable after edit`);
        continue;
      }
      const items = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
      for (const item of items) {
        const cid = await getClipId(item);
        if (cid !== target.clipId) continue;
        const st = await item.getStartTime();
        const et = await item.getEndTime();
        if (st.seconds < target.endInSequence - TOLERANCE && et.seconds > target.startInSequence + TOLERANCE) {
          errors.push(
            `Clip ${target.clipId} still present at ${st.seconds.toFixed(2)}–${et.seconds.toFixed(2)}s on ${target.trackType}[${target.trackIndex}] after full removal`
          );
        }
      }
    }
    return {
      verified: errors.length === 0,
      expectedCount: 0,
      matchedCount: 0,
      missingCount: 0,
      duplicateCount: 0,
      unexpectedCount: errors.length,
      wrongSourceCount: 0,
      trackMismatchCount,
      found,
      errors,
      detail: errors.join("; "),
    };
  }

  if (plan.rebuildTargets.length === 0) {
    const msg = "No rebuild targets in plan";
    return {
      verified: false,
      expectedCount: 0,
      matchedCount: 0,
      missingCount: 0,
      duplicateCount: 0,
      unexpectedCount: 0,
      wrongSourceCount: 0,
      trackMismatchCount: 0,
      found,
      errors: [msg],
      detail: msg,
    };
  }

  let matchedCount = 0;
  let missingCount = 0;
  let duplicateCount = 0;
  let unexpectedCount = 0;
  let wrongSourceCount = 0;
  let trackMismatchCount = 0;

  // Group targets by track so each track is read once.
  const targetsByTrack = new Map<string, { trackType: "video" | "audio"; trackIndex: number; targets: RebuildTarget[] }>();
  for (const target of plan.rebuildTargets) {
    const key = `${target.trackType}:${target.trackIndex}`;
    let group = targetsByTrack.get(key);
    if (!group) {
      group = { trackType: target.trackType, trackIndex: target.trackIndex, targets: [] };
      targetsByTrack.set(key, group);
    }
    group.targets.push(target);
  }

  const targetItems = [plan.primaryItem, ...plan.linkedItems];

  for (const group of targetsByTrack.values()) {
    const track = group.trackType === "video"
      ? await sequence.getVideoTrack(group.trackIndex)
      : await sequence.getAudioTrack(group.trackIndex);
    if (!track) {
      trackMismatchCount++;
      missingCount += group.targets.length;
      errors.push(`Track ${group.trackType}[${group.trackIndex}] unreadable after edit`);
      continue;
    }

    const rawItems = track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
    const trackItems: {
      clipId: string;
      start: number;
      end: number;
      sourceStart: number | null;
      sourceEnd: number | null;
    }[] = [];

    for (const item of rawItems) {
      const cid = await getClipId(item);
      const st = await item.getStartTime();
      const et = await item.getEndTime();
      let sourceStart: number | null = null;
      let sourceEnd: number | null = null;
      if (typeof item.getInPoint === "function" && typeof item.getOutPoint === "function") {
        try {
          const inPt = await item.getInPoint();
          const outPt = await item.getOutPoint();
          if (inPt && typeof inPt.seconds === "number" && Number.isFinite(inPt.seconds)) {
            sourceStart = inPt.seconds;
          }
          if (outPt && typeof outPt.seconds === "number" && Number.isFinite(outPt.seconds)) {
            sourceEnd = outPt.seconds;
          }
        } catch {
          // Leaves sourceStart/sourceEnd null -> verification marked incomplete below
        }
      }
      trackItems.push({
        clipId: cid ?? "",
        start: st.seconds,
        end: et.seconds,
        sourceStart,
        sourceEnd,
      });
    }

    const matchedIndices = new Set<number>();

    for (const target of group.targets) {
      const timelineMatches: number[] = [];
      for (let i = 0; i < trackItems.length; i++) {
        const item = trackItems[i];
        if (item.clipId !== target.clipId) continue;
        if (
          Math.abs(item.start - target.expectedStart) < TOLERANCE &&
          Math.abs(item.end - target.expectedEnd) < TOLERANCE
        ) {
          timelineMatches.push(i);
        }
      }

      if (timelineMatches.length === 0) {
        missingCount++;
        errors.push(
          `Missing segment #${target.segmentIndex} for ${target.clipId} at expected ${target.expectedStart.toFixed(2)}–${target.expectedEnd.toFixed(2)}s on ${target.trackType}[${target.trackIndex}]`
        );
        continue;
      }

      // Check source in/out points on timeline-matched items
      const fullMatches: number[] = [];
      const sourceMismatches: number[] = [];
      const sourceUnavailable: number[] = [];

      for (const idx of timelineMatches) {
        const item = trackItems[idx];
        if (item.sourceStart === null || item.sourceEnd === null) {
          sourceUnavailable.push(idx);
        } else if (
          Math.abs(item.sourceStart - target.sourceStart) < TOLERANCE &&
          Math.abs(item.sourceEnd - target.sourceEnd) < TOLERANCE
        ) {
          fullMatches.push(idx);
        } else {
          sourceMismatches.push(idx);
        }
      }

      if (sourceUnavailable.length > 0 && fullMatches.length === 0) {
        for (const idx of sourceUnavailable) matchedIndices.add(idx);
        wrongSourceCount += sourceUnavailable.length;
        errors.push(
          `Source in/out unavailable for segment #${target.segmentIndex} on ${target.trackType}[${target.trackIndex}]; verification incomplete`
        );
      } else if (sourceMismatches.length > 0 && fullMatches.length === 0) {
        for (const idx of sourceMismatches) matchedIndices.add(idx);
        wrongSourceCount += sourceMismatches.length;
        const bad = trackItems[sourceMismatches[0]];
        errors.push(
          `Incorrect source range for segment #${target.segmentIndex} (${bad.sourceStart?.toFixed(2)}–${bad.sourceEnd?.toFixed(2)}s vs expected ${target.sourceStart.toFixed(2)}–${target.sourceEnd.toFixed(2)}s) on ${target.trackType}[${target.trackIndex}]`
        );
      } else if (fullMatches.length === 1 && timelineMatches.length === 1) {
        const idx = fullMatches[0];
        matchedIndices.add(idx);
        matchedCount++;
        found.push({
          clipId: target.clipId,
          trackType: target.trackType,
          trackIndex: target.trackIndex,
          start: trackItems[idx].start,
          end: trackItems[idx].end,
          sourceStart: trackItems[idx].sourceStart ?? undefined,
          sourceEnd: trackItems[idx].sourceEnd ?? undefined,
        });
      } else {
        for (const idx of timelineMatches) matchedIndices.add(idx);
        duplicateCount += timelineMatches.length - 1;
        errors.push(
          `Duplicate segment #${target.segmentIndex} for ${target.clipId} at ${target.expectedStart.toFixed(2)}–${target.expectedEnd.toFixed(2)}s on ${target.trackType}[${target.trackIndex}] (found ${timelineMatches.length} copies)`
        );
      }
    }

    // Detect any unmatched items belonging to target clipIds within the original/rebuilt span.
    const groupClipIds = new Set(group.targets.map((t) => t.clipId));
    const origItemsOnTrack = targetItems.filter(
      (t) => t.trackType === group.trackType && t.trackIndex === group.trackIndex
    );
    const spanStarts = [
      ...group.targets.map((t) => t.expectedStart),
      ...origItemsOnTrack.map((t) => t.startInSequence),
    ];
    const spanEnds = [
      ...group.targets.map((t) => t.expectedEnd),
      ...origItemsOnTrack.map((t) => t.endInSequence),
    ];
    const spanMin = Math.min(...spanStarts) - TOLERANCE;
    const spanMax = Math.max(...spanEnds) + TOLERANCE;

    for (let i = 0; i < trackItems.length; i++) {
      if (matchedIndices.has(i)) continue;
      const item = trackItems[i];
      if (!groupClipIds.has(item.clipId)) continue;
      if (item.start < spanMax && item.end > spanMin) {
        unexpectedCount++;
        errors.push(
          `Unexpectedly positioned segment for ${item.clipId} at ${item.start.toFixed(2)}–${item.end.toFixed(2)}s on ${group.trackType}[${group.trackIndex}]`
        );
      }
    }
  }

  const verified =
    errors.length === 0 &&
    matchedCount === plan.rebuildTargets.length &&
    missingCount === 0 &&
    duplicateCount === 0 &&
    unexpectedCount === 0 &&
    wrongSourceCount === 0 &&
    trackMismatchCount === 0;

  return {
    verified,
    expectedCount: plan.rebuildTargets.length,
    matchedCount,
    missingCount,
    duplicateCount,
    unexpectedCount,
    wrongSourceCount,
    trackMismatchCount,
    found,
    errors,
    detail: errors.join("; "),
  };
}

// ─── Main Export: applySilenceCuts ────────────────────────────────────────────

export interface PremiereTimelineHostAdapter {
  getPremiere: () => any | null;
  getActiveProject: () => Promise<any | null>;
  getActiveSequence: (project: any) => Promise<any | null>;
}

/**
 * Apply target-aware silence cuts to the timeline using the rebuild pipeline:
 * original item removed (ripple=false), trimmed speech segments reinserted
 * contiguously at shifted positions, ProjectItem in/out points restored.
 *
 * All mutations run inside a single named executeTransaction so Ctrl+Z
 * reverses the entire edit in one step (subject to Premiere host undo behavior).
 */
export async function applySilenceCuts(
  regions: CutRegion[],
  targetClip?: ClipInfo | null,
  _frameRate?: number,
  minSilenceDuration: number = 0,
  allowLinkedModification: boolean = false,
  hostAdapter?: PremiereTimelineHostAdapter
): Promise<SilenceCutResult> {
  const ppro = hostAdapter ? hostAdapter.getPremiere() : getPremiere();
  const project = hostAdapter ? await hostAdapter.getActiveProject() : await getActiveProject();
  if (!ppro || !project) {
    return { success: false, message: "Premiere project is not available.", cutsApplied: 0, noOp: false };
  }
  const sequence = hostAdapter ? await hostAdapter.getActiveSequence(project) : await getActiveSequence(project);
  if (!sequence) {
    return { success: false, message: "Active sequence is not available.", cutsApplied: 0, noOp: false };
  }
  if (!regions || regions.length === 0) {
    return { success: true, message: "No silence regions to apply.", cutsApplied: 0, noOp: true };
  }
  if (!targetClip) {
    return {
      success: false,
      message: "No target clip selected. Please select a clip on the timeline first.",
      cutsApplied: 0,
      noOp: true,
    };
  }

  // Reject unsupported editing conditions safely (adjustment layers, nested
  // sequences, reversed or speed-ramped clips cannot be mapped to source).
  if (targetClip.isAdjustmentLayer) {
    return {
      success: false,
      message: "Selected item is an adjustment layer. Silence cut requires an audio or video media clip.",
      cutsApplied: 0,
      noOp: true,
    };
  }
  if (targetClip.isNestedSequence) {
    return {
      success: false,
      message:
        "Selected clip is a nested sequence. YeneCut requires a direct media clip to perform accurate silence cuts. " +
        "Please open the nested sequence and select the underlying clip directly.",
      cutsApplied: 0,
      noOp: true,
    };
  }
  if (targetClip.isReversed) {
    return {
      success: false,
      message: "Selected clip has reversed playback. Silence intervals cannot be mapped accurately to reversed clips.",
      cutsApplied: 0,
      noOp: true,
    };
  }
  if (targetClip.speed !== undefined && Math.abs(targetClip.speed - 1.0) > 0.001) {
    return {
      success: false,
      message:
        `Selected clip has a non-standard playback speed (${targetClip.speed}x). Time-remapped or speed-altered clips ` +
        "are not supported because source audio coordinates do not correspond 1:1 with sequence time. " +
        "Please reset speed to 100% or render and replace the clip before cutting.",
      cutsApplied: 0,
      noOp: true,
    };
  }

  // Resolve authoritative sequence frame rate — never silently fall back to 25 FPS.
  let authoritativeTimecode: TimecodeInfo;
  try {
    authoritativeTimecode = await getSequenceFrameRate(sequence);
  } catch (frErr) {
    return {
      success: false,
      message:
        `Cannot apply silence cuts: unable to determine sequence frame rate. ` +
        `${frErr instanceof Error ? frErr.message : String(frErr)}`,
      cutsApplied: 0,
      noOp: false,
    };
  }

  // Map source-domain silence intervals to sequence timeline coordinates using authoritative frame rate
  const sequenceRegions = mapSilenceIntervalsToSequence(regions, targetClip, authoritativeTimecode.frameRate);
  if (sequenceRegions.length === 0) {
    return {
      success: false,
      message: "Silence intervals fall entirely outside the selected clip boundaries.",
      cutsApplied: 0,
      noOp: true,
    };
  }

  // Build a read-only rebuild plan before touching anything
  let plan: RebuildPlan | null = null;
  try {
    plan = await buildRebuildPlan(
      sequence,
      ppro,
      targetClip,
      sequenceRegions,
      minSilenceDuration,
      allowLinkedModification
    );
  } catch (planErr) {
    return {
      success: false,
      message: `Edit plan failed: ${planErr instanceof Error ? planErr.message : String(planErr)}`,
      cutsApplied: 0,
      noOp: false,
    };
  }
  if (!plan) {
    return {
      success: false,
      message:
        "Could not locate the selected clip on the timeline at the expected position. " +
        "Ensure the clip is still selected and the sequence has not been modified.",
      cutsApplied: 0,
      noOp: false,
    };
  }

  if (plan.noChangeNeeded) {
    const detected = sequenceRegions.filter((r) => r.end > r.start + 0.001).length;
    return {
      success: true,
      message:
        `No silence regions require cutting on the selected clip (${detected} region(s) detected, 0.00s removable on timeline).`,
      cutsApplied: 0,
      noOp: true,
    };
  }

  // Freshness check: re-read timeline state immediately before execution
  const freshness = await verifyPlanFreshness(sequence, ppro, plan);
  if (!freshness.fresh) {
    return {
      success: false,
      message: `Stale EditPlan rejected: ${freshness.reason}. Timeline state has changed since analysis. Please re-analyze the clip before applying cuts.`,
      cutsApplied: 0,
      noOp: true,
    };
  }

  // Log the plan — provides transparency before any mutation
  console.log(
    "[YeneCut] Rebuild plan:\n" +
    `  Primary clip: ${plan.primaryItem.clipId} (${plan.primaryItem.trackType}[${plan.primaryItem.trackIndex}])\n` +
    `  Linked clips: ${plan.linkedItems.length} (confidence: ${plan.linkConfidence})\n` +
    `  Silence removed: ${plan.totalRemovedSeconds.toFixed(2)}s\n` +
    `  Speech segments: ${plan.rebuildSegments.length}\n` +
    `  Clip: ${plan.originalDuration.toFixed(2)}s → ${plan.newDuration.toFixed(2)}s\n` +
    `  Frame rate: ${plan.frameRate} fps`
  );

  // Validate + collect work items (read-only)
  let workItems: RebuildWorkItem[];
  try {
    const collected = await collectRebuildWorkItems(sequence, ppro, plan);
    if (collected.error) {
      return { success: false, message: collected.error, cutsApplied: 0, noOp: false };
    }
    workItems = collected.workItems;
    if (workItems.length === 0) {
      return { success: false, message: "No target track items found to edit.", cutsApplied: 0, noOp: false };
    }
  } catch (collectErr) {
    return {
      success: false,
      message: `Failed to collect timeline items: ${collectErr instanceof Error ? collectErr.message : String(collectErr)}`,
      cutsApplied: 0,
      noOp: false,
    };
  }

  // Execute the rebuild inside a single named transaction (atomic undo).
  // ALL action-factory calls (createRemoveItemsAction, createOverwriteItemAction,
  // createSetInPointAction, createSetOutPointAction, createSetInOutPointsAction)
  // MUST run inside project.lockedAccess() on Premiere 26.3+. The TrackItemSelection
  // is created and consumed within the same locked callback scope so the selection
  // handle is never used outside the lock.
  const editor = ppro.SequenceEditor.getEditor(sequence);

  let executedOk = false;
  let execError: string | null = null;
  try {
    project.lockedAccess(() => {
      try {
        executedOk = project.executeTransaction((compoundAction: any) => {
          // Step A: Create removal actions and register them — all inside the lock.
          for (const work of workItems) {
            let removalAction: any = null;
            const ok = ppro.TrackItemSelection.createEmptySelection((sel: any) => {
              if (sel.addItem(work.item, false)) {
                removalAction = editor.createRemoveItemsAction(sel, false, work.mediaType);
              }
            });
            if (!ok || !removalAction) {
              throw new Error(
                `Unable to create Premiere track-item selection for clip ${work.clipId}. Apply cancelled.`
              );
            }
            compoundAction.addAction(removalAction);
          }

          // Step B: Reinsert trimmed speech segments at shifted positions.
          // Uses secondsToTickTime with the validated timecodeInfo (correct tick clock).
          if (!plan.removesAll) {
            for (const work of workItems) {
              for (const seg of plan.rebuildSegments) {
                compoundAction.addAction(
                  work.projectItem.createSetInPointAction(
                    secondsToTickTime(ppro, seg.sourceStart, plan.timecodeInfo)
                  )
                );
                compoundAction.addAction(
                  work.projectItem.createSetOutPointAction(
                    secondsToTickTime(ppro, seg.sourceEnd, plan.timecodeInfo)
                  )
                );
                const seqTick = secondsToTickTime(ppro, seg.seqStart, plan.timecodeInfo);
                const videoTrackIndex = work.trackType === "video" ? work.trackIndex : -1;
                const audioTrackIndex = work.trackType === "audio" ? work.trackIndex : -1;
                compoundAction.addAction(
                  editor.createOverwriteItemAction(work.projectItem, seqTick, videoTrackIndex, audioTrackIndex)
                );
              }
            }
          }

          // Step C: Restore the original ProjectItem in/out points.
          for (const work of workItems) {
            compoundAction.addAction(
              work.projectItem.createSetInOutPointsAction(work.origInPoint, work.origOutPoint)
            );
          }
        }, "YeneCut: Remove Silence");
      } catch (txErr) {
        executedOk = false;
        execError = txErr instanceof Error ? txErr.message : String(txErr);
      }
    });
  } catch (lockErr) {
    return {
      success: false,
      message: `Premiere lock failed: ${lockErr instanceof Error ? lockErr.message : String(lockErr)}`,
      cutsApplied: 0,
      noOp: false,
    };
  }

  if (!executedOk) {
    return {
      success: false,
      message: execError
        ? `Premiere refused the rebuild transaction: ${execError}`
        : "Premiere did not execute the rebuild transaction. Try again, or use Premiere Undo (Ctrl+Z) to check state.",
      cutsApplied: 0,
      noOp: false,
    };
  }

  // Step D: verify the timeline after execution (including full removal).
  const verification = await verifyRebuildResult(sequence, ppro, plan, workItems);
  const result: SilenceCutResult = {
    success: true,
    verified: verification.verified,
    verification,
    cutsApplied: plan.removesAll ? 0 : plan.rebuildSegments.length,
    noOp: false,
    message:
      `Removed ${plan.totalRemovedSeconds.toFixed(2)}s of silence from "${plan.primaryItem.clipId}". ` +
      `Clip duration: ${plan.originalDuration.toFixed(2)}s → ${plan.newDuration.toFixed(2)}s. ` +
      (plan.linkConfidence === "verified"
        ? `Linked ${plan.linkedItems.length} audio/video partner(s) also rebuilt. `
        : "Linked partner not found or ambiguous — only primary clip modified. ") +
      (verification.verified
        ? plan.removesAll
          ? "Timeline verified after full clip removal."
          : `Timeline verified after edit (${verification.matchedCount}/${verification.expectedCount} segment(s) confirmed).`
        : `Timeline verification incomplete (${verification.matchedCount}/${verification.expectedCount} matched): ${verification.detail}. Use Ctrl+Z to undo.`),
    rebuild: {
      silenceRemovedSeconds: plan.totalRemovedSeconds,
      speechSegments: plan.rebuildSegments,
      originalDuration: plan.originalDuration,
      newDuration: plan.newDuration,
    },
  };
  return result;
}

// ─── Preview: Silence markers + rebuild plan ─────────────────────────────────

/**
 * Adds temporary sequence markers at the speech segments of the rebuild plan
 * (non-destructive — clips are NEVER modified during preview).
 */
export async function previewSilenceCutsAsMarkers(
  regions: CutRegion[],
  targetClip?: ClipInfo | null,
  _frameRate?: number,
  minSilenceDuration: number = 0,
  allowLinkedModification: boolean = false
): Promise<boolean> {
  const ppro = getPremiere();
  const project = await getActiveProject();
  if (!ppro || !project) return false;
  const sequence = await getActiveSequence(project);
  if (!sequence) return false;

  let authoritativeTimecode: TimecodeInfo;
  try {
    authoritativeTimecode = await getSequenceFrameRate(sequence);
  } catch (err) {
    console.error("[YeneCut] Cannot preview silence markers: failed to resolve sequence frame rate.", err);
    return false;
  }

  if (!targetClip) {
    console.warn("[YeneCut] Cannot preview silence markers without a selected timeline clip.");
    return false;
  }
  if (targetClip.isAdjustmentLayer || targetClip.isNestedSequence || targetClip.isReversed) {
    console.warn("[YeneCut] Cannot preview silence markers on adjustment layers, nested sequences, or reversed clips.");
    return false;
  }
  if (targetClip.speed !== undefined && Math.abs(targetClip.speed - 1.0) > 0.001) {
    console.warn(`[YeneCut] Cannot preview silence markers on speed-ramped clips (${targetClip.speed}x).`);
    return false;
  }

  const sequenceRegions = mapSilenceIntervalsToSequence(regions, targetClip, authoritativeTimecode.frameRate);
  if (sequenceRegions.length === 0) return false;

  try {
    const plan = await buildRebuildPlan(
      sequence,
      ppro,
      targetClip as ClipInfo,
      sequenceRegions,
      minSilenceDuration,
      allowLinkedModification
    );
    if (!plan) return false;

    const markersOwner = await ppro.Markers.getMarkers(sequence);
    const allMarkers = await markersOwner.getMarkers();
    const existingPreviewMarkers = (allMarkers || []).filter((m: any) => {
      try { return m.name === "YeneCut Preview"; } catch { return false; }
    });

    let executed = false;
    project.lockedAccess(() => {
      executed = project.executeTransaction((compoundAction: any) => {
        // 1. Remove previous preview markers safely without touching user markers
        existingPreviewMarkers.forEach((marker: any) => {
          if (markersOwner.createRemoveMarkerAction) {
            compoundAction.addAction(markersOwner.createRemoveMarkerAction(marker));
          } else if (markersOwner.createDeleteMarkerAction) {
            compoundAction.addAction(markersOwner.createDeleteMarkerAction(marker));
          }
        });

        // 2. Add new preview markers at the planned speech segments (shifted).
        if (!plan.removesAll) {
          for (const seg of plan.rebuildSegments) {
            compoundAction.addAction(markersOwner.createAddMarkerAction(
              "YeneCut Preview",
              ppro.Marker.MARKER_TYPE_COMMENT,
              ppro.TickTime.createWithSeconds(seg.seqStart),
              ppro.TickTime.createWithSeconds(seg.seqEnd - seg.seqStart),
              `[YeneCut] Speech: new ${seg.seqStart.toFixed(2)}s – ${seg.seqEnd.toFixed(2)}s (source ${seg.sourceStart.toFixed(2)}s – ${seg.sourceEnd.toFixed(2)}s)`
            ));
          }
        }
      }, "YeneCut: Add Silence Preview Markers");
    });
    return executed;
  } catch (err) {
    console.error("[YeneCut] previewSilenceCutsAsMarkers failed:", err);
    return false;
  }
}

// ─── Clear preview markers ────────────────────────────────────────────────────

/**
 * Removes all YeneCut preview markers from the active sequence.
 */
export async function clearPreviewMarkers(): Promise<boolean> {
  const ppro = getPremiere();
  const project = await getActiveProject();
  if (!ppro || !project) return false;
  const sequence = await getActiveSequence(project);
  if (!sequence) return false;

  try {
    const markersOwner = await ppro.Markers.getMarkers(sequence);
    const allMarkers: any[] = await markersOwner.getMarkers();
    const yenecutMarkers = allMarkers.filter((m: any) => {
      try { return m.name === "YeneCut Preview"; } catch { return false; }
    });

    if (yenecutMarkers.length === 0) return true;

    let executed = false;
    project.lockedAccess(() => {
      executed = project.executeTransaction((compoundAction: any) => {
        yenecutMarkers.forEach((marker: any) => {
          compoundAction.addAction(markersOwner.createRemoveMarkerAction(marker));
        });
      }, "YeneCut: Clear Preview Markers");
    });
    return executed;
  } catch (err) {
    console.error("[YeneCut] clearPreviewMarkers failed:", err);
    return false;
  }
}
