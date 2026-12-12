/**
 * YeneCut AI — Premiere Compatibility Service Tests
 *
 * Tests version parsing, ordering, and capability-state classification.
 * No real Premiere host is required — getPremiereCompatibility() degrades to
 * "unsupported" when the host API is absent, which is the expected test-env result.
 */

import { describe, it, expect } from "vitest";
import {
  getPremiereCompatibility,
  getUnsupportedFeatures,
  isVersionAtLeast,
  parsePremiereVersion,
  PLUGIN_VERSION,
} from "./compatibility.service";

describe("parsePremiereVersion", () => {
  it("parses full semver versions", () => {
    expect(parsePremiereVersion("25.6.0")).toEqual([25, 6, 0]);
    expect(parsePremiereVersion("26.2.1")).toEqual([26, 2, 1]);
    expect(parsePremiereVersion("27.0.0")).toEqual([27, 0, 0]);
  });

  it("parses partial versions", () => {
    expect(parsePremiereVersion("25.6")).toEqual([25, 6, 0]);
    expect(parsePremiereVersion("26.2")).toEqual([26, 2, 0]);
  });

  it("returns zeros for missing or malformed input", () => {
    expect(parsePremiereVersion("")).toEqual([0, 0, 0]);
    expect(parsePremiereVersion(undefined)).toEqual([0, 0, 0]);
    expect(parsePremiereVersion(null)).toEqual([0, 0, 0]);
    expect(parsePremiereVersion("not a version")).toEqual([0, 0, 0]);
  });
});

describe("isVersionAtLeast", () => {
  it("compares correctly", () => {
    expect(isVersionAtLeast("25.6.0", "25.6")).toBe(true);
    expect(isVersionAtLeast("25.6.0", "25.6.0")).toBe(true);
    expect(isVersionAtLeast("25.5.9", "25.6")).toBe(false);
    expect(isVersionAtLeast("24.9", "25.6")).toBe(false);
    expect(isVersionAtLeast("26.2.0", "26.2")).toBe(true);
    expect(isVersionAtLeast("26.1.0", "26.2")).toBe(false);
    expect(isVersionAtLeast("27.0.0", "25.6")).toBe(true);
  });

  it("treats missing/unparseable versions as 0", () => {
    expect(isVersionAtLeast("", "25.6")).toBe(false);
    expect(isVersionAtLeast(undefined as any, "25.6")).toBe(false);
  });
});

describe("PLUGIN_VERSION", () => {
  it("exposes a non-empty version string", () => {
    expect(typeof PLUGIN_VERSION).toBe("string");
    expect(PLUGIN_VERSION.length).toBeGreaterThan(0);
  });
});

describe("getPremiereCompatibility (no host in test environment)", () => {
  it("returns unsupported with warnings when the host API is absent", async () => {
    const caps = await getPremiereCompatibility();
    expect(caps.isPremiereAvailable).toBe(false);
    expect(caps.canUsePublicTimelineEditor).toBe(false);
    expect(caps.timelineEditingStatus).toBe("unsupported");
    expect(caps.warnings.length).toBeGreaterThan(0);
    expect(getUnsupportedFeatures(caps).length).toBeGreaterThan(0);
  });

  it("detects transaction methods on active Project instance (25.6+ with timebase)", async () => {
    const caps = await getPremiereCompatibility({
      uxp: {
        version: "8.0.0",
        host: { name: "Premiere Pro", version: "25.6.0" },
      },
      ppro: {
        Project: {
          // Intentionally no static executeTransaction/lockedAccess
          getActiveProject: async () => ({
            executeTransaction: () => {},
            lockedAccess: () => {},
            getActiveSequence: async () => ({
              guid: "seq-guid-1",
              getTimebase: async () => "254016000000",
              getSettings: async () => ({}), // No getVideoFrameRate in 25.6
              getProjectItem: async () => ({
                createSetInPointAction: () => {},
                createSetOutPointAction: () => {},
                createSetInOutPointsAction: () => {},
              }),
            }),
          }),
        },
        SequenceEditor: {
          getEditor: () => ({
            createOverwriteItemAction: () => {},
            createRemoveItemsAction: () => {},
          }),
        },
        Transcript: {
          createImportTextSegmentsAction: () => {},
        },
      },
    });

    expect(caps.canUsePublicTimelineEditor).toBe(true);
    expect(caps.canExecuteTransactions).toBe(true);
    expect(caps.canReadSequenceGuid).toBe(true);
    expect(caps.canGetSequenceTimebase).toBe(true);
    expect(caps.canGetSequenceFrameRate).toBe(false);
    expect(caps.canOverwriteItems).toBe(true);
    expect(caps.canRemoveItems).toBe(true);
    expect(caps.canSetProjectItemPoints).toBe(true);
    expect(caps.hasNativeTranscriptInsertion).toBe(true);
    expect(caps.timelineEditingStatus).toBe("limited");
    expect(caps.frameRateStatus).toBe("limited");
  });

  it("reports supported when getVideoFrameRate is available (26.2+)", async () => {
    const caps = await getPremiereCompatibility({
      uxp: { version: "8.1.0", host: { name: "Premiere Pro", version: "26.2.0" } },
      ppro: {
        Project: {
          getActiveProject: async () => ({
            executeTransaction: () => {},
            lockedAccess: () => {},
            getActiveSequence: async () => ({
              guid: "seq-guid-2",
              getTimebase: async () => "8475667200",
              getSettings: async () => ({ getVideoFrameRate: () => ({ seconds: 1 / 29.97 }) }),
              getProjectItem: async () => ({
                createSetInPointAction: () => {},
                createSetOutPointAction: () => {},
                createSetInOutPointsAction: () => {},
              }),
            }),
          }),
        },
        SequenceEditor: {
          getEditor: () => ({
            createOverwriteItemAction: () => {},
            createRemoveItemsAction: () => {},
          }),
        },
      },
    });

    expect(caps.canGetSequenceFrameRate).toBe(true);
    expect(caps.timelineEditingStatus).toBe("supported");
    expect(caps.frameRateStatus).toBe("supported");
    expect(caps.hasNativeTranscriptInsertion).toBe(false);
  });

  it("rejects Premiere versions older than 25.6", async () => {
    const caps = await getPremiereCompatibility({
      uxp: { version: "7.4.0", host: { name: "Premiere Pro", version: "25.5.0" } },
      ppro: {},
    });

    expect(caps.canUsePublicTimelineEditor).toBe(false);
    expect(caps.timelineEditingStatus).toBe("unsupported");
    expect(caps.warnings[0]).toContain("25.6");
  });
});
