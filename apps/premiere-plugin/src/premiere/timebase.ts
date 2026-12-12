/**
 * YeneCut AI — Adobe Premiere Pro Timebase Conversion
 *
 * Adobe Premiere Pro uses an internal tick clock of 254,016,000,000 ticks/second.
 * (Source: Adobe UXP samples; confirmed by: 254016000000 / 10668000 = 23.976 fps,
 *  254016000000 / 10160640000 = 25.0 fps exactly.)
 *
 * `Sequence.getTimebase()` returns a string whose numeric value is the number of
 * ticks PER FRAME for that sequence's frame rate.
 *
 * Example (exact values for rational NTSC rates):
 *   24.0 fps   → getTimebase() → "10584000000"  (254016000000 / 24            = 10584000000)
 *   25.0 fps   → getTimebase() → "10160640000"  (254016000000 / 25            = 10160640000)
 *   30.0 fps   → getTimebase() → "8467200000"   (254016000000 / 30            = 8467200000)
 *   29.97 fps  → getTimebase() → "8475667200"   (254016000000 × 1001 / 30000  = 8475667200)
 *   23.976 fps → getTimebase() → "10594584000"  (254016000000 × 1001 / 24000  = 10594584000)
 *   50.0 fps   → getTimebase() → "5080320000"   (254016000000 / 50            = 5080320000)
 *   59.94 fps  → getTimebase() → "4237833600"   (254016000000 × 1001 / 60000  = 4237833600)
 *
 * Premiere may report a slightly rounded integer; the frame rate is always
 * derived as ADOBE_TICK_CLOCK / ticksPerFrame, never from a hardcoded table.
 *
 * API EVIDENCE:
 *   Sequence.getTimebase() — premierepro.d.ts, since Premiere 25.6
 *   SequenceSettings.getVideoFrameRate() — premierepro.d.ts, since Premiere 26.2
 */

/** Adobe's internal tick clock: 254,016,000,000 ticks per second. */
export const ADOBE_TICK_CLOCK = 254_016_000_000;

/**
 * Minimum and maximum sane frame rates (fps).
 * Values outside this range are rejected as invalid.
 */
const MIN_FRAME_RATE = 1.0;
const MAX_FRAME_RATE = 240.0;

/** Allowed tolerance for frame rate validation (fractional fps support). */
const FRAME_RATE_EPSILON = 0.001;

export interface TimecodeInfo {
  /** Frames per second (may be fractional, e.g. 23.976, 29.97). */
  frameRate: number;
  /** Ticks per frame as an integer (Adobe internal representation). */
  ticksPerFrame: number;
}

/**
 * Derives the sequence frame rate from `Sequence.getTimebase()`.
 *
 * @param rawTimebase - The raw string value returned by `await sequence.getTimebase()`.
 *   Interpreted as ticks-per-frame using the Adobe tick clock (254,016,000,000 ticks/sec).
 * @returns TimecodeInfo with validated frameRate and ticksPerFrame.
 * @throws Error if the timebase value is invalid or produces an out-of-range frame rate.
 */
export function deriveFrameRateFromTimebase(rawTimebase: string | number): TimecodeInfo {
  const ticksPerFrame = typeof rawTimebase === "string"
    ? (rawTimebase.trim() === "" ? NaN : Number(rawTimebase.trim()))
    : rawTimebase;

  if (!Number.isFinite(ticksPerFrame) || ticksPerFrame <= 0) {
    throw new Error(
      `Invalid timebase value: "${rawTimebase}". Expected a positive number of ticks-per-frame.`
    );
  }

  const frameRate = ADOBE_TICK_CLOCK / ticksPerFrame;

  if (frameRate < MIN_FRAME_RATE - FRAME_RATE_EPSILON || frameRate > MAX_FRAME_RATE + FRAME_RATE_EPSILON) {
    throw new Error(
      `Derived frame rate ${frameRate.toFixed(4)} fps is out of the valid range ` +
      `[${MIN_FRAME_RATE}, ${MAX_FRAME_RATE}]. ` +
      `Raw timebase value was: "${rawTimebase}".`
    );
  }

  // Round ticks-per-frame to the nearest integer (Premiere stores these as integers).
  const roundedTicks = Math.round(ticksPerFrame);

  return {
    frameRate,
    ticksPerFrame: roundedTicks,
  };
}

/**
 * Reads the sequence frame rate using the best available API, with explicit
 * fallback order:
 *
 *   1. `SequenceSettings.getVideoFrameRate()` — Premiere 26.2+. Returns a
 *      FrameRate object with `.value` and `.ticksPerFrame`.
 *   2. `Sequence.getTimebase()` — Premiere 25.6+. Returns ticks-per-frame
 *      (string). Converted using `deriveFrameRateFromTimebase()`.
 *
 * Does NOT fall back silently to 25 fps. Throws if neither API yields a valid
 * frame rate, so the caller can surface the error rather than apply wrong cuts.
 *
 * @param sequence - The active Premiere Pro Sequence object.
 * @throws Error when the frame rate cannot be established.
 */
export async function getSequenceFrameRate(sequence: unknown): Promise<TimecodeInfo> {
  if (!sequence || typeof sequence !== "object") {
    throw new Error("Cannot determine sequence frame rate: active sequence is unavailable.");
  }
  const seq = sequence as {
    getSettings?: () => Promise<{ getVideoFrameRate?: () => { value?: number; ticksPerFrame?: number } }>;
    getTimebase?: () => Promise<string | number>;
  };

  // Attempt 1: SequenceSettings.getVideoFrameRate() (Premiere 26.2+)
  if (typeof seq.getSettings === "function") {
    try {
      const settings = await seq.getSettings();
      if (settings && typeof settings.getVideoFrameRate === "function") {
        const fr = settings.getVideoFrameRate();
        if (fr && typeof fr.value === "number" && Number.isFinite(fr.value) && fr.value > 0) {
          validateFrameRate(fr.value, "SequenceSettings.getVideoFrameRate()");
          const ticksPerFrame =
            typeof fr.ticksPerFrame === "number" && Number.isFinite(fr.ticksPerFrame) && fr.ticksPerFrame > 0
              ? Math.round(fr.ticksPerFrame)
              : Math.round(ADOBE_TICK_CLOCK / fr.value);
          return { frameRate: fr.value, ticksPerFrame };
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("out of the valid range")) {
        throw err;
      }
      // Fall through to getTimebase()
    }
  }

  // Attempt 2: Sequence.getTimebase() (Premiere 25.6+)
  if (typeof seq.getTimebase === "function") {
    const raw = await seq.getTimebase();
    // getTimebase() returns ticks-per-frame as a string
    return deriveFrameRateFromTimebase(raw);
  }

  throw new Error(
    "Cannot determine sequence frame rate: neither SequenceSettings.getVideoFrameRate() " +
    "nor Sequence.getTimebase() is available on this Premiere version. " +
    "Minimum supported version is Premiere Pro 25.6."
  );
}

/**
 * Converts a time in seconds to the nearest frame-aligned tick count.
 *
 * @param seconds - Time in seconds (may be fractional).
 * @param info - TimecodeInfo with frameRate and ticksPerFrame.
 * @returns Tick count (integer) aligned to the nearest frame boundary.
 */
export function secondsToTicks(seconds: number, info: TimecodeInfo): number {
  const frameIndex = Math.max(0, Math.round(seconds * info.frameRate));
  return frameIndex * info.ticksPerFrame;
}

/** Throws if the frame rate is not in the valid range. */
function validateFrameRate(fps: number, source: string): void {
  if (fps < MIN_FRAME_RATE - FRAME_RATE_EPSILON || fps > MAX_FRAME_RATE + FRAME_RATE_EPSILON) {
    throw new Error(
      `Frame rate ${fps.toFixed(4)} fps from ${source} is out of the valid range ` +
      `[${MIN_FRAME_RATE}, ${MAX_FRAME_RATE}].`
    );
  }
}
