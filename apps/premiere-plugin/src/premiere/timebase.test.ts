/**
 * YeneCut AI — Timebase Conversion Unit Tests
 *
 * Tests the Adobe tick clock (254,016,000,000 ticks/sec) for all standard
 * Premiere Pro frame rates, fractional rates, and error handling.
 *
 * None of these tests require a live Premiere Pro host.
 */

import { describe, it, expect } from "vitest";
import {
  ADOBE_TICK_CLOCK,
  deriveFrameRateFromTimebase,
  secondsToTicks,
  TimecodeInfo,
} from "./timebase";

describe("ADOBE_TICK_CLOCK constant", () => {
  it("equals 254,016,000,000", () => {
    expect(ADOBE_TICK_CLOCK).toBe(254_016_000_000);
  });
});

describe("deriveFrameRateFromTimebase — standard frame rates", () => {
  /**
   * Expected ticks-per-frame values per Adobe's internal representation.
   * ticksPerFrame = ADOBE_TICK_CLOCK / fps, rounded.
   */
  const cases: { label: string; ticksPerFrame: number; expectedFps: number }[] = [
    // 23.976 fps (NTSC film: 24000/1001 -> 254016000000 * 1001 / 24000 = 10594617600)
    { label: "23.976 fps", ticksPerFrame: 10_594_617_600, expectedFps: 23.976 },
    // 24 fps (254016000000 / 24 = 10584000000)
    { label: "24 fps", ticksPerFrame: 10_584_000_000, expectedFps: 24.0 },
    // 25 fps (PAL: 254016000000 / 25 = 10160640000)
    { label: "25 fps", ticksPerFrame: 10_160_640_000, expectedFps: 25.0 },
    // 29.97 fps (NTSC: 30000/1001 -> 254016000000 * 1001 / 30000 = 8475694080)
    { label: "29.97 fps", ticksPerFrame: 8_475_694_080, expectedFps: 29.97 },
    // 50 fps (254016000000 / 50 = 5080320000)
    { label: "50 fps", ticksPerFrame: 5_080_320_000, expectedFps: 50.0 },
    // 59.94 fps (NTSC: 60000/1001 -> 254016000000 * 1001 / 60000 = 4237847040)
    { label: "59.94 fps", ticksPerFrame: 4_237_847_040, expectedFps: 59.94 },
  ];

  for (const { label, ticksPerFrame, expectedFps } of cases) {
    it(`correctly derives ${label} from ticks-per-frame`, () => {
      const result = deriveFrameRateFromTimebase(ticksPerFrame);
      expect(result.frameRate).toBeCloseTo(expectedFps, 2);
      expect(result.ticksPerFrame).toBe(Math.round(ticksPerFrame));
    });

    it(`accepts ${label} ticks-per-frame as a string`, () => {
      const result = deriveFrameRateFromTimebase(String(ticksPerFrame));
      expect(result.frameRate).toBeCloseTo(expectedFps, 2);
    });
  }
});

describe("deriveFrameRateFromTimebase — exact integer rates", () => {
  it("produces exactly 25.0 fps from 25 fps ticks", () => {
    const ticks = ADOBE_TICK_CLOCK / 25; // 10,160,640,000
    const result = deriveFrameRateFromTimebase(ticks);
    expect(result.frameRate).toBe(25.0); // Exact, no floating-point drift
    expect(result.ticksPerFrame).toBe(ticks);
  });

  it("produces exactly 50.0 fps from 50 fps ticks", () => {
    const ticks = ADOBE_TICK_CLOCK / 50; // 5,080,320,000
    const result = deriveFrameRateFromTimebase(ticks);
    expect(result.frameRate).toBe(50.0);
    expect(result.ticksPerFrame).toBe(ticks);
  });

  it("produces exactly 24.0 fps from 24 fps ticks", () => {
    const ticks = ADOBE_TICK_CLOCK / 24; // 10,584,000,000
    const result = deriveFrameRateFromTimebase(ticks);
    expect(result.frameRate).toBe(24.0);
    expect(result.ticksPerFrame).toBe(ticks);
  });
});

describe("deriveFrameRateFromTimebase — legacy TICK_CLOCK detection", () => {
  it("rejects old TICK_CLOCK=254016000 as a ticks-per-frame value (too small)", () => {
    // The OLD wrong value 254016000 interpreted as ticks-per-frame would yield:
    // fps = 254,016,000,000 / 254,016,000 = 1000 fps — clearly invalid
    // The function must reject values that produce out-of-range frame rates.
    expect(() => deriveFrameRateFromTimebase(254_016_000)).toThrow(/out of the valid range/);
  });

  it("rejects zero ticks-per-frame", () => {
    expect(() => deriveFrameRateFromTimebase(0)).toThrow(/Invalid timebase value/);
  });

  it("rejects negative ticks-per-frame", () => {
    expect(() => deriveFrameRateFromTimebase(-10_160_640_000)).toThrow(/Invalid timebase value/);
  });

  it("rejects NaN string", () => {
    expect(() => deriveFrameRateFromTimebase("not-a-number")).toThrow(/Invalid timebase value/);
  });

  it("rejects empty string", () => {
    expect(() => deriveFrameRateFromTimebase("")).toThrow(/Invalid timebase value/);
  });
});

describe("secondsToTicks — frame alignment", () => {
  const info25fps: TimecodeInfo = {
    frameRate: 25.0,
    ticksPerFrame: ADOBE_TICK_CLOCK / 25, // 10,160,640,000
  };

  it("converts 1.0s to 25 frames at 25 fps", () => {
    expect(secondsToTicks(1.0, info25fps)).toBe(25 * info25fps.ticksPerFrame);
  });

  it("converts 0.0s to 0 ticks", () => {
    expect(secondsToTicks(0.0, info25fps)).toBe(0);
  });

  it("rounds 1.019s to nearest frame at 25 fps (frame 25 = 1.0s)", () => {
    // 1.019s * 25 = 25.475 → round → 25 frames → 25 * 10160640000 ticks
    expect(secondsToTicks(1.019, info25fps)).toBe(25 * info25fps.ticksPerFrame);
  });

  it("rounds 1.021s to nearest frame at 25 fps (frame 26 = 1.04s)", () => {
    // 1.021s * 25 = 25.525 → round → 26 frames → 26 * 10160640000 ticks
    expect(secondsToTicks(1.021, info25fps)).toBe(26 * info25fps.ticksPerFrame);
  });

  it("clamps negative seconds to 0 ticks", () => {
    expect(secondsToTicks(-5.0, info25fps)).toBe(0);
  });

  const info2997fps: TimecodeInfo = {
    frameRate: 29.97,
    ticksPerFrame: Math.round(ADOBE_TICK_CLOCK / 29.97),
  };

  it("converts 1.0s to approx 30 frames at 29.97 fps", () => {
    // 1.0 * 29.97 = 29.97 → rounds to 30
    expect(secondsToTicks(1.0, info2997fps)).toBe(30 * info2997fps.ticksPerFrame);
  });
});

describe("TICK_CLOCK verification: old value was wrong", () => {
  it("old TICK_CLOCK=254016000 would produce wrong fps for 25fps timebase", () => {
    // Old incorrect clock: 254016000 / 10160640 = 24.996... ≠ 25.0
    // This confirms the old code was using a 1000x smaller tick clock.
    const OLD_WRONG_TICK_CLOCK = 254_016_000; // legacy value from previous code
    const ticks25fps_old = OLD_WRONG_TICK_CLOCK / 25; // = 10160640
    const wrongFps = OLD_WRONG_TICK_CLOCK / ticks25fps_old;
    // With the wrong clock the wrong ticks are still used consistently,
    // but the timebase returned BY PREMIERE is the correct large value,
    // so dividing it by the wrong clock gives garbage:
    const premiereTicksFor25fps = ADOBE_TICK_CLOCK / 25; // correct: 10160640000
    const fpsWithWrongClock = OLD_WRONG_TICK_CLOCK / premiereTicksFor25fps;
    expect(fpsWithWrongClock).not.toBeCloseTo(25.0, 1); // demonstrates the bug
    expect(wrongFps).toBeCloseTo(25.0, 1); // only works if Premiere also used the wrong clock
  });
});
