/**
 * YeneCut AI — Premiere UXP Compatibility Service
 *
 * Detects the live host and evaluates which YeneCut features are usable.
 * Every Adobe version-specific behavior used by YeneCut is documented in
 * docs/compatibility/PREMIERE_COMPATIBILITY.md. This module is the single
 * source of truth the UI uses to gate or explain feature availability.
 *
 * Source of truth: Adobe premierepro-types v27.0.0 (node_modules/@adobe/premierepro)
 * and the Adobe Premiere UXP documentation (developer.adobe.com/premiere-pro/uxp).
 */

declare const require: (id: string) => unknown;

interface UxpHostShape {
  name?: unknown;
  version?: unknown;
  buildNumber?: unknown;
  applicationPath?: unknown;
  uiLocale?: unknown;
}

export interface UxpRuntimeShape {
  version?: unknown;
  host?: UxpHostShape;
}

interface SequenceSettingsShape {
  getVideoFrameRate?: () => unknown;
}

interface SequenceProjectItemShape {
  createSetInPointAction?: unknown;
  createSetOutPointAction?: unknown;
  createSetInOutPointsAction?: unknown;
}

interface SequenceShape {
  guid?: unknown;
  getTimebase?: () => Promise<unknown> | unknown;
  getSettings?: () => Promise<SequenceSettingsShape | null> | SequenceSettingsShape | null;
  getProjectItem?: () => Promise<SequenceProjectItemShape | null>;
}

interface ProjectInstanceShape {
  executeTransaction?: unknown;
  lockedAccess?: unknown;
  getActiveSequence?: () => Promise<SequenceShape | null>;
}

interface SequenceEditorShape {
  createOverwriteItemAction?: unknown;
  createRemoveItemsAction?: unknown;
}

export interface PremiereRuntimeShape {
  Project?: {
    getActiveProject?: () => Promise<ProjectInstanceShape | null>;
    prototype?: {
      executeTransaction?: unknown;
      lockedAccess?: unknown;
    };
  };
  SequenceEditor?: {
    getEditor?: (sequence: SequenceShape) => SequenceEditorShape | null;
    prototype?: {
      createOverwriteItemAction?: unknown;
      createRemoveItemsAction?: unknown;
    };
  };
  Transcript?: {
    createImportTextSegmentsAction?: unknown;
    prototype?: {
      createImportTextSegmentsAction?: unknown;
    };
  };
}

function getUxp(): UxpRuntimeShape | null {
  try {
    return require("uxp") as UxpRuntimeShape;
  } catch {
    return null;
  }
}

function getPremiere(): PremiereRuntimeShape | null {
  try {
    return require("premierepro") as PremiereRuntimeShape;
  } catch {
    return null;
  }
}

const pluginPackage = require("../../package.json") as { version?: string };

export const PLUGIN_VERSION: string = pluginPackage?.version || "0.0.0";

export type CompatibilityState = "supported" | "limited" | "unsupported";

export interface PremiereHostInfo {
  name: string;
  version: string; // from uxp.host.version (Premiere 25.6+)
  buildNumber?: string; // from uxp.host.buildNumber (Premiere 27.0+)
  applicationPath?: string; // from uxp.host.applicationPath (Premiere 26.5+)
  uiLocale?: string;
}

export interface PremiereCapabilities {
  isUxpAvailable: boolean;
  isPremiereAvailable: boolean;
  hostVersion: string;
  hostInfo: PremiereHostInfo | null;
  pluginVersion: string;
  uxpRuntimeVersion: string | null;

  /** Timeline APIs: SequenceEditor.getEditor etc. — Adobe docs: since 25.6 */
  canUsePublicTimelineEditor: boolean;
  /** Sequence.guid — Adobe docs: since 25.6 */
  canReadSequenceGuid: boolean;
  /** Sequence.getTimebase — Adobe docs: since 25.6 */
  canGetSequenceTimebase: boolean;
  /** SequenceSettings.getVideoFrameRate — Adobe docs: since 26.2 */
  canGetSequenceFrameRate: boolean;
  /** Project.executeTransaction / lockedAccess — Adobe docs: since 25.6 */
  canExecuteTransactions: boolean;
  /** ProjectItem in/out point actions — Adobe docs: since 25.6 */
  canSetProjectItemPoints: boolean;
  /** SequenceEditor.createOverwriteItemAction — Adobe docs: since 25.6 */
  canOverwriteItems: boolean;
  /** SequenceEditor.createRemoveItemsAction — Adobe docs: since 25.6 */
  canRemoveItems: boolean;
  /** Native transcript insertion — feature-detected at runtime */
  hasNativeTranscriptInsertion: boolean;

  timelineEditingStatus: CompatibilityState;
  frameRateStatus: CompatibilityState;
  warnings: string[];
  notes: string[];
}

const MIN_PREMIERE_VERSION = "25.6";
const FRAME_RATE_MIN_VERSION = "26.2";

/**
 * Parse a version string like "25.6.0" (or "25.6") into a tuple.
 * Returns [0,0,0] when the string is missing or unparseable.
 */
export function parsePremiereVersion(version: string | undefined | null): [number, number, number] {
  if (!version) return [0, 0, 0];
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(version));
  if (!match) return [0, 0, 0];
  return [parseInt(match[1], 10) || 0, parseInt(match[2], 10) || 0, parseInt(match[3], 10) || 0];
}

export function isVersionAtLeast(version: string, minVersion: string): boolean {
  const a = parsePremiereVersion(version);
  const b = parsePremiereVersion(minVersion);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

export function getUxpRuntimeVersion(uxpOverride?: UxpRuntimeShape | null): string | null {
  const uxp = uxpOverride !== undefined ? uxpOverride : getUxp();
  if (!uxp) return null;
  const v = uxp.version;
  if (typeof v === "string" && v.length > 0) return v;
  return null;
}

function detectSequenceGuidSupport(sequence: SequenceShape | null): boolean {
  try {
    return typeof sequence?.guid !== "undefined";
  } catch {
    return false;
  }
}

function detectSequenceTimebaseSupport(sequence: SequenceShape | null): boolean {
  return typeof sequence?.getTimebase === "function";
}

async function detectSequenceFrameRateSupport(sequence: SequenceShape | null): Promise<boolean> {
  try {
    const settings = await sequence?.getSettings?.();
    return typeof settings?.getVideoFrameRate === "function";
  } catch {
    return false;
  }
}

/**
 * Detect the host version and evaluate YeneCut feature support.
 * Never throws: a missing host is reported as "unsupported" with reasons.
 */
export async function getPremiereCompatibility(
  runtimeOverrides?: { uxp?: UxpRuntimeShape | null; ppro?: PremiereRuntimeShape | null }
): Promise<PremiereCapabilities> {
  const uxp = runtimeOverrides?.uxp !== undefined ? runtimeOverrides.uxp : getUxp();
  const ppro = runtimeOverrides?.ppro !== undefined ? runtimeOverrides.ppro : getPremiere();

  const warnings: string[] = [];
  const notes: string[] = [];
  const hostInfo: PremiereHostInfo | null = uxp?.host ? {
    name: typeof uxp.host.name === "string" ? uxp.host.name : "",
    version: typeof uxp.host.version === "string" ? uxp.host.version : "",
    buildNumber: typeof uxp.host.buildNumber === "string" ? uxp.host.buildNumber : undefined,
    applicationPath: typeof uxp.host.applicationPath === "string" ? uxp.host.applicationPath : undefined,
    uiLocale: typeof uxp.host.uiLocale === "string" ? uxp.host.uiLocale : undefined,
  } : null;

  const caps: PremiereCapabilities = {
    isUxpAvailable: !!uxp,
    isPremiereAvailable: !!ppro,
    hostVersion: hostInfo?.version || "0.0.0",
    hostInfo,
    pluginVersion: PLUGIN_VERSION,
    uxpRuntimeVersion: getUxpRuntimeVersion(uxp),

    canUsePublicTimelineEditor: false,
    canReadSequenceGuid: false,
    canGetSequenceTimebase: false,
    canGetSequenceFrameRate: false,
    canExecuteTransactions: false,
    canSetProjectItemPoints: false,
    canOverwriteItems: false,
    canRemoveItems: false,
    hasNativeTranscriptInsertion: false,

    timelineEditingStatus: "unsupported",
    frameRateStatus: "unsupported",
    warnings,
    notes,
  };

  if (!uxp || !ppro) {
    warnings.push(
      !uxp && !ppro
        ? "UXP and Premiere Pro APIs are not available. This panel can only run inside Adobe Premiere Pro 25.6+."
        : "The UXP runtime (uxp) or Premiere Pro (premierepro) API is missing. Reopen the panel inside Adobe Premiere Pro 25.6+."
    );
    return caps;
  }

  // ── Host version gate ─────────────────────────────────────────────
  const hostVersion = hostInfo?.version || "0.0.0";
  caps.hostVersion = hostVersion;
  if (!isVersionAtLeast(hostVersion, MIN_PREMIERE_VERSION)) {
    warnings.push(
      `Adobe Premiere Pro ${MIN_PREMIERE_VERSION} or newer is required to use the public Timeline Editor. Found: ${hostVersion || "unknown"}. ` +
      "Upgrade Premiere Pro to use YeneCut AI."
    );
    return caps;
  }

  caps.canUsePublicTimelineEditor = typeof ppro.SequenceEditor?.getEditor === "function";
  caps.hasNativeTranscriptInsertion =
    typeof ppro.Transcript?.createImportTextSegmentsAction === "function" ||
    typeof ppro.Transcript?.prototype?.createImportTextSegmentsAction === "function";

  // Check prototype methods first; refine on active Project/Sequence instances below.
  caps.canExecuteTransactions =
    typeof ppro.Project?.prototype?.executeTransaction === "function" &&
    typeof ppro.Project?.prototype?.lockedAccess === "function";
  caps.canOverwriteItems =
    typeof ppro.SequenceEditor?.prototype?.createOverwriteItemAction === "function";
  caps.canRemoveItems =
    typeof ppro.SequenceEditor?.prototype?.createRemoveItemsAction === "function";

  // ── Feature detection (runtime, on active Project / Sequence) ─────
  try {
    const project = await ppro.Project?.getActiveProject?.();
    if (project) {
      caps.canExecuteTransactions =
        typeof project.executeTransaction === "function" &&
        typeof project.lockedAccess === "function";
    }

    const sequence = project ? await project.getActiveSequence?.() : null;
    if (sequence) {
      caps.canReadSequenceGuid = detectSequenceGuidSupport(sequence);
      caps.canGetSequenceTimebase = detectSequenceTimebaseSupport(sequence);
      caps.canGetSequenceFrameRate = await detectSequenceFrameRateSupport(sequence);

      if (typeof ppro.SequenceEditor?.getEditor === "function") {
        try {
          const editor = ppro.SequenceEditor.getEditor(sequence);
          if (editor) {
            caps.canOverwriteItems = typeof editor.createOverwriteItemAction === "function";
            caps.canRemoveItems = typeof editor.createRemoveItemsAction === "function";
          }
        } catch {
          // Leave prototype-based detection if editor instantiation fails for this sequence.
        }
      }

      const seqProjectItem = await sequence.getProjectItem?.().catch(() => null);
      caps.canSetProjectItemPoints =
        typeof seqProjectItem?.createSetInPointAction === "function" &&
        typeof seqProjectItem?.createSetOutPointAction === "function" &&
        typeof seqProjectItem?.createSetInOutPointsAction === "function";
      if (!caps.canSetProjectItemPoints) {
        caps.warnings.push("ProjectItem point actions could not be feature-detected on this host.");
      }
    }
  } catch {
    // Active project/sequence detection is optional when no project is open yet.
  }

  // ── Status classification ─────────────────────────────────────────
  if (!caps.canUsePublicTimelineEditor || !caps.canExecuteTransactions) {
    caps.timelineEditingStatus = "unsupported";
    warnings.push("Timeline editing APIs (SequenceEditor / Project transactions) could not be detected on this host.");
  } else if (caps.canGetSequenceFrameRate) {
    caps.timelineEditingStatus = "supported";
  } else if (caps.canGetSequenceTimebase) {
    caps.timelineEditingStatus = "limited";
    warnings.push(
      `Premiere Pro ${FRAME_RATE_MIN_VERSION} is required for SequenceSettings.getVideoFrameRate(). ` +
      `YeneCut uses Sequence.getTimebase() for frame-accurate cuts on this host.`
    );
  } else {
    caps.timelineEditingStatus = "limited";
    warnings.push("Neither SequenceSettings.getVideoFrameRate() nor Sequence.getTimebase() is available on the active sequence.");
  }
  caps.frameRateStatus = caps.canGetSequenceFrameRate ? "supported" : (caps.canGetSequenceTimebase ? "limited" : "unsupported");

  if (hostInfo?.buildNumber) {
    notes.push(`Host build number: ${hostInfo.buildNumber}`);
  }
  if (hostInfo?.applicationPath) {
    notes.push(`Host path: ${hostInfo.applicationPath}`);
  }

  return caps;
}

/**
 * Human-readable list of features the host cannot support.
 */
export function getUnsupportedFeatures(caps: PremiereCapabilities): string[] {
  const missing: string[] = [];
  if (!caps.isUxpAvailable) missing.push("UXP JavaScript API (require('uxp'))");
  if (!caps.isPremiereAvailable) missing.push("Premiere Pro (require('premierepro'))");
  if (!caps.canUsePublicTimelineEditor) missing.push("Public Timeline Editor (Premiere 25.6+)");
  if (!caps.canExecuteTransactions) missing.push("Project.executeTransaction / lockedAccess");
  if (!caps.canGetSequenceTimebase && !caps.canGetSequenceFrameRate) {
    missing.push("Sequence frame rate metadata (getTimebase/getVideoFrameRate)");
  }
  return missing;
}

export function getCapabilityDescriptions(caps: PremiereCapabilities): { label: string; state: CompatibilityState; detail: string }[] {
  return [
    { label: "Public Timeline Editor (25.6+)", state: caps.canUsePublicTimelineEditor ? "supported" : "unsupported", detail: "SequenceEditor.getEditor + createOverwriteItemAction/createRemoveItemsAction" },
    { label: "Sequence GUID (25.6+)", state: caps.canReadSequenceGuid ? "supported" : "limited", detail: "Sequence.guid (feature-detected at runtime)" },
    { label: "Sequence Frame Rate (26.2+)", state: caps.frameRateStatus, detail: caps.canGetSequenceFrameRate ? "SequenceSettings.getVideoFrameRate()" : "Uses Sequence.getTimebase()" },
    { label: "Transactions (25.6+)", state: caps.canExecuteTransactions ? "supported" : "unsupported", detail: "project.executeTransaction / lockedAccess" },
    { label: "Project Item Point Actions (25.6+)", state: caps.canSetProjectItemPoints ? "supported" : "unsupported", detail: "ProjectItem.createSetInPoint/OutAction/InOutPointsAction" },
    { label: "Native Transcript Insertion", state: caps.hasNativeTranscriptInsertion ? "supported" : "limited", detail: "Transcript.createImportTextSegmentsAction (feature-detected)" },
  ];
}
