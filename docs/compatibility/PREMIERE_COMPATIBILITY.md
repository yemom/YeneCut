# YeneCut AI — Premiere Pro Version Compatibility Report

**Document Status:** v2.0 (evidence-based)  
**Report Date:** 2026-11-22  
**Source of truth (installed):** `node_modules/@adobe/premierepro/src/premierepro.d.ts` — **@adobe/premierepro v27.0.0**  
**Primary references:** Adobe Premiere Pro UXP documentation (developer.adobe.com/premiere-pro/uxp) — all "Since:" version tags are from Adobe's published docs.

---

## 1. Version Support Matrix

Statuses: **PASS** (APIs exist, expected to work), **PARTIAL** (works with caveats), **UNSUPPORTED** (host rejects the plugin or the feature cannot work safely), **NOT TESTED** (could not verify without a live host).

| Premiere Pro version | Plugin loading (manifest `minVersion`) | Timeline editing (public API) | Frame rate APIs | Other features | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **≤ 24.x** | **UNSUPPORTED** | n/a | n/a | n/a | Adobe intro page: "Premiere (version 25.6)" is the support statement; manifest `minVersion: 25.6.0`; host rejects plugins at load |
| **25.1 – 25.5** | **NOT SUPPORTED** (UXP was only in Beta from 25.2; official since 25.6) | — | — | — | Adobe changelog v25.2 (Dec 2024): "Initial Public Beta Release"; v25.6: "Official Release of UXP extensibility" |
| **25.6 – 26.1.x** | **PASS** (by API evidence, NOT TESTED) | **PASS** (by API evidence, NOT TESTED) | **PARTIAL** — `SequenceSettings.getVideoFrameRate()` is "Since 26.2", so 25.6–26.1.x uses `Sequence.getTimebase()` fallback (Since 25.6) | Linked-clip resolution, freshness checks, markers: Since 25.6 | Adobe docs (`@adobe/premyrepro` v27.0.0, Sequence/SequenceSettings/SequenceEditor pages); all `NOT TESTED` without a live host |
| **26.2** | **PASS** (by API evidence, NOT TESTED) | **PASS** (by API evidence, NOT TESTED) | **PASS** — `getVideoFrameRate()` Since 26.2 | Same as 25.6–26.1.x | Adobe docs |
| **26.3** | **PASS** (by API evidence, NOT TESTED) | **PASS** (by API evidence, NOT TESTED) | **PASS** | Breaking: `Sequence.setSelection` became synchronous — YeneCut does not rely on it (feature-detected) | Adobe changelog v26.3 |
| **26.5** | **PASS** (by API evidence, NOT TESTED) | **PASS** (by API evidence, NOT TESTED) | **PASS** | `host.applicationPath`, `host.getBackgroundColor()` Since 26.5 (displayed by the plugin) | Adobe docs / changelog v26.5 |
| **27.0+** | **PASS** (by API evidence, NOT TESTED) | **PASS** (by API evidence, NOT TESTED) | **PASS** | `host.buildNumber` Since 27.0 (displayed by the plugin); `Application` class removed | Adobe changelog v27.0 |

> **Important honesty note:** YeneCut AI's manifest declares `minVersion: 25.6.0` and we do **not** claim support for any version below it. "PASS" statuses mean Adobe documents the APIs as available with that "Since" version; they are **not verified on real hosts** here (no Premiere is installed in this environment). All real-host behavior must be confirmed by running the Level 3 manual tests in `docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md`.

---

## 2. Where each Adobe API comes from (evidence)

All signatures below are verified against the **installed** `@adobe/premierepro` v27.0.0 typing file (`node_modules/@adobe/premierepro/src/premierepro.d.ts`) and Adobe's published "Since:" version tags.

| API | Source | Since | Used by YeneCut |
| :--- | :--- | :--- | :--- |
| `SequenceEditor.getEditor()` | Adobe docs + typings (line 3426) | 25.6 | Timeline engine |
| `SequenceEditor.createRemoveItemsAction(selection, ripple, mediaType, shiftOverLapping?)` | Adobe docs + typings (line 3443) | 25.6 | Rebuild: remove original items |
| `SequenceEditor.createOverwriteItemAction(projectItem, time, videoTrackIndex, audioTrackIndex)` | Adobe docs + typings (line 3475) | 25.6 | Rebuild: reinsert trimmed speech segments |
| `ProjectItem.createSetInPointAction(tickTime)` | Adobe docs + typings (line 985) | 25.6 | Rebuild: set source in points |
| `ProjectItem.createSetOutPointAction(tickTime)` | Adobe docs + typings (line 1007) | 25.6 | Rebuild: set source out points |
| `ProjectItem.createSetInOutPointsAction(in, out)` | Adobe docs + typings (line 1015) | 25.6 | Rebuild: restore original in/out |
| `Sequence.guid` | Adobe docs + typings (line 3411) | 25.6 | Sequence ID for freshness checks (feature-detected) |
| `Sequence.getTimebase()` | Adobe docs + typings (line 3369) | 25.6 | Frame-rate fallback (25.6–26.1.x) |
| `SequenceSettings.getVideoFrameRate(): FrameRate` | Adobe docs + typings (line 3749) | 26.2 | Frame rate (26.2+) |
| `Project.executeTransaction(group, name)` / `lockedAccess(cb)` | Adobe docs + typings (lines 2736/2746) | 25.6 | Atomic undo (all edits) |
| `TickTime.createWithFrameAndFrameRate(n, fps)` | Adobe docs + typings (line 4011) | 25.6 | Frame-accurate timestamps |
| `TickTime.alignToNearestFrame(fps)` | Adobe docs + typings (line 4108) | 25.6 | Frame-accurate alignment |
| `TrackItem.createSetInPointAction/createSetOutPointAction` | Adobe docs + typings (lines 437/451) | 25.6 | Exists for API completeness; rebuild uses ProjectItem versions |
| `TrackItemSelection.createEmptySelection(cb)` | Adobe docs + typings (line 4179) | 25.6 | Building removals |
| `Markers.createAddMarkerAction/createRemoveMarkerAction` | Adobe docs + typings (lines 2053/2074) | 25.6 | Preview markers |
| `Transcript.importFromJSON(json)`, `Transcript.createImportTextSegmentsAction` | Adobe docs + typings (lines 3992/4728) | 25.6+ | Native transcript insertion |
| `uxp.host.version` | Adobe docs (host-information) | 25.6 | Version detection |
| `uxp.host.buildNumber` | Adobe docs | 27.0 | Display only |
| `uxp.host.applicationPath` | Adobe docs | 26.5 | Display only |

### APIs explicitly NOT used (with evidence)

| API | Why not used |
| :--- | :--- |
| `SequenceEditor.createRazorTrackAction` | Does not exist. Zero matches in `@adobe/premyrepro` v27.0.0 typings and Adobe docs. The only "razor" mentions are UI events (razor-tool hover). Silence removal uses the **rebuild pipeline** (remove + reinsert) instead — see `apps/premiere-plugin/src/premiere/timeline.service.ts`. |
| `createSetNameAction` / track renaming | Not needed for YeneCut's features. |
| `ClipProjectItem.createSubClipAction` | Not needed. |

### Runtime capability detection (defense in depth)

In addition to manifest `minVersion`, the plugin's `getPremiereCompatibility()` (`apps/premiere-plugin/src/premiere/compatibility.service.ts`) feature-detects at runtime:

- `uxp` and `premierepro` modules
- `host.version` (25.6+), `host.buildNumber` (27.0+), `host.applicationPath` (26.5+)
- `Sequence.guid` (25.6+)
- `Sequence.getTimebase()` (25.6+)
- `SequenceSettings.getVideoFrameRate()` (26.2+)
- `Project.executeTransaction` / `lockedAccess` (25.6+)
- `ProjectItem` point-action availability via `sequence.getProjectItem()`

All feature detection is null-safe and never assumes an API exists — warnings and capability states are reported to the user in the plugin UI ("Adobe Premiere Pro Status" card on the Home tab).

---

## 3. Version-specific behavior notes

### 25.6 – 26.1.x: frame-rate fallback via `Sequence.getTimebase()`

`SequenceSettings.getVideoFrameRate()` is "Since 26.2", so on 25.6–26.1.x the plugin reads `Sequence.getTimebase()` (Since 25.6). `Sequence.getTimebase()` returns ticks-per-frame as a string. The plugin derives the frame rate using Adobe's exact internal tick clock: **`254,016,000,000` ticks per second**:
$$\text{frameRate} = \frac{254,016,000,000}{\text{Number}(await\ sequence.getTimebase())}$$
This formula yields exact integer frame rates for 24 fps (10,584,000,000 ticks), 25 fps (10,160,640,000 ticks), 50 fps (5,080,320,000 ticks), and exact fractional frame rates for 23.976 fps (10,594,617,600 ticks), 29.97 fps (8,475,694,080 ticks), and 59.94 fps (4,237,847,040 ticks). If the derived frame rate is out of valid bounds [1.0, 240.0], the plugin explicitly rejects it rather than silently falling back to 25 fps. **Status: PARTIAL (by API evidence, NOT TESTED on live host)** — requires Level 3 live-host testing (LIV-07).

### 26.3: `Sequence.setSelection` became synchronous

YeneCut never calls `setSelection`; capability detection uses only confirmed APIs. No impact.

### 27.0: `Application` class removed

YeneCut does not use `ppro.Application`. No impact.

### Feature availability on older hosts

If Adobe increases the minimum version later, YeneCut's behavior:
1. The host refuses to load the plugin at startup (manifest `minVersion`) — the user sees "Couldn't load extension" with the minimum version.
2. The plugin's compatibility panel reports what is missing.
3. Silence Cut / timeline editing degrade gracefully (capability warnings; automatic edits are not attempted on hosts without the timeline APIs).

---

## 4. How YeneCut builds the timeline (rebuild pipeline)

See `apps/premiere-plugin/src/premiere/timeline.service.ts` — the safety contract is enforced:

1. **Target-scoped** — only the user-selected clip (by `ProjectItem.getId()` identity + sequence position + source in/out match) is edited. Verified by `buildRebuildPlan`/`findPrimaryTrackItem`.
2. **Linked partners** — verified audio↔video pairs share `ProjectItem.getId()` and sequence/source ranges (`resolveLinkedClips`). Ambiguous links → only the primary is modified (safety contract).
3. **Duplicate instance guard** — if another track item with the same `ProjectItem.getId()` exists on the same track at a different position (e.g., duplicated drag of the same clip), the edit is **aborted** because `ProjectItem` in/out mutation is global.
4. **Atomic undo** — all mutations run inside one named `executeTransaction` ("YeneCut: Remove Silence").
5. **Freshness check** — `verifyPlanFreshness` re-reads the timeline immediately before execution; stale plans are rejected.
6. **Non-destructive preview** — `previewSilenceCutsAsMarkers` adds "YeneCut Preview" sequence markers (clip-scoped, not timeline mutations); `clearPreviewMarkers` removes only YeneCut markers.
7. **Post-edit verification** — `verifyRebuildResult` re-reads the timeline after execution and confirms the rebuilt speech segments are present at expected positions.

---

## 5. Testing Status (honest accounting)

- **Automated (Level 1, all green):** version parsing/ordering (`isVersionAtLeast`), capability service (`getPremiereCompatibility` in test env reports "unsupported" — correct without a host), rebuild plan computation (`computeRebuildSegments` — Phase 3 acceptance case), silence interval mapping, transcript segmentation, caption formats.
- **Mocked (Level 2, all green):** `verifyPlanFreshness` (moved/trimmed/linked-drift/missing-track scenarios), transaction atomicity pattern, linked-instance isolation, multi-instance source media separation.
- **Live host (Level 3 — NOT RUN, marked NOT TESTED):** no Premiere Pro is installed in this environment. Per the strict honesty contract, live host tests are documented in `docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md` (LIV-01…LIV-10) and must be executed manually on real installations. **Every live-host row is marked "NOT TESTED" — never "PASS" without evidence.**
