import React, { useEffect, useState } from "react";
import { SUBTITLE_PRESETS, SubtitlePreset } from "../../../../packages/typography/src/index";
import { getCapabilityDescriptions, PLUGIN_VERSION } from "../premiere/compatibility.service";
import { formatFrameRate } from "../premiere/premiere.client";
import { useEngineConnection } from "./hooks/useEngineConnection";
import { usePremiereContext } from "./hooks/usePremiereContext";
import { useSilenceWorkflow } from "./hooks/useSilenceWorkflow";
import { useCaptionWorkflow } from "./hooks/useCaptionWorkflow";
import { useFontCatalog } from "./hooks/useFontCatalog";

type Tab =
  | "home"
  | "silence"
  | "captions"
  | "fonts"
  | "presets"
  | "settings"
  | "help"
  | "about";

function formatSeconds(seconds: number, digits = 2): string {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return s.toFixed(digits);
}

function formatTimeRange(start: number, end: number): string {
  return `${formatSeconds(start)}s – ${formatSeconds(end)}s`;
}

function StatusDot({ state, color }: { state: string; color?: string }) {
  const map: Record<string, string> = {
    supported: "#28a745",
    limited: "#ffc107",
    unsupported: "#dc3545",
    info: "#0d6efd",
    ok: "#28a745",
  };
  const c = color || map[state] || "#6c757d";
  return <span className="status-dot" style={{ backgroundColor: c }} title={state} />;
}

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [presetId, setPresetId] = useState<keyof typeof SUBTITLE_PRESETS>("youtube");

  const activePreset: SubtitlePreset =
    SUBTITLE_PRESETS[presetId] || SUBTITLE_PRESETS.youtube;

  const {
    compat,
    projectName,
    sequenceName,
    frameRate,
    mediaPath,
    setMediaPath,
    selectedClip,
    selectionWarning,
    refreshContext,
    selectFromProjectBin,
    refreshCompatibility,
  } = usePremiereContext();

  const {
    engineHealth,
    engineUrl,
    setEngineUrl,
    engineToken,
    setEngineTokenState,
    checkEngine,
    saveEngineSettings,
  } = useEngineConnection();

  const {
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
  } = useSilenceWorkflow(mediaPath, selectedClip, frameRate);

  const {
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
  } = useCaptionWorkflow(mediaPath, activePreset);

  const {
    fonts,
    selectedFont,
    setSelectedFont,
    fontValidation,
    fontBusy,
    refreshFonts,
    validateSelectedFont,
  } = useFontCatalog();

  useEffect(() => {
    void refreshContext();
    void refreshFonts();
    void checkEngine();
    void refreshCompatibility();
  }, [checkEngine, refreshCompatibility, refreshContext, refreshFonts]);

  const caps = compat;
  const hostVersion = caps?.hostVersion || "-";

  function renderCompatibility() {
    if (!caps) return null;
    return (
      <div className="compat-panel">
        <h3>Adobe Premiere Pro Status</h3>
        <div className="compat-summary">
          <p className="compat-line">
            <StatusDot state={caps.isPremiereAvailable ? "supported" : "unsupported"} />
            <span>
              Host: <strong>Premiere Pro {hostVersion}</strong> · UXP Runtime: {caps.uxpRuntimeVersion || "unavailable"} · Plugin: v{PLUGIN_VERSION}
            </span>
          </p>
          <ul className="compat-features">
            {getCapabilityDescriptions(caps).map((f) => (
              <li key={f.label}>
                <StatusDot state={f.state} color={f.state === "supported" ? "#28a745" : f.state === "limited" ? "#ffc107" : "#6c757d"} />
                <span className={f.state === "unsupported" ? "text-error" : ""} title={f.detail}>
                  {f.label} — {f.state}
                </span>
              </li>
            ))}
          </ul>
          {caps.warnings.length > 0 && (
            <div className="warning-banner">
              {caps.warnings.map((w, i) => (
                <p key={i}>⚠️ {w}</p>
              ))}
            </div>
          )}
          {caps.notes.length > 0 && (
            <div className="note-list">
              {caps.notes.map((n, i) => (
                <p key={i}>ℹ️ {n}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderOnboarding() {
    if (projectName !== "No project" && projectName !== "Premiere API unavailable") return null;
    const unavailable = projectName === "Premiere API unavailable";
    return (
      <div className="card welcome-card">
        <h2>Welcome to YeneCut AI 🇪🇹</h2>
        <p>
          YeneCut AI is an Adobe Premiere Pro UXP plugin that lets you cut silence, transcribe Amharic &amp; English
          speech, and generate Ethiopian-style subtitles — entirely on your own computer.
        </p>
        <h3>Getting started</h3>
        <ol className="onboarding-steps">
          <li>Open Adobe Premiere Pro (25.6 or newer).</li>
          <li>Open the panel from <strong>Window &gt; Extensions &gt; YeneCut AI</strong>.</li>
          {unavailable && (
            <li>
              The Premiere Pro API is not available yet — make sure YeneCut AI is loaded from inside Adobe Premiere Pro
              (Window &gt; Extensions). See the <a href="#help">Help &amp; Support</a> tab for troubleshooting.
            </li>
          )}
          {!unavailable && (
            <li>Open a project and a sequence, then select the clip you want to edit.</li>
          )}
          {!unavailable && (
            <li>
              In the Silence tab: <strong>Analyze Audio</strong>, review the detected silences, then{" "}
              <strong>Apply Selected Cuts</strong> or <strong>Preview as Markers</strong>.
            </li>
          )}
        </ol>
        <p>Tip: read the <a href="#help">Help &amp; Support</a> tab for detailed workflows and troubleshooting.</p>
      </div>
    );
  }

  function renderEngineStatus() {
    const s = engineHealth.status;
    const text =
      s === "ok"
        ? `Connected (version ${engineHealth.version || "?"}, FFmpeg ${engineHealth.ffmpeg_available ? "yes" : "no"})`
        : s === "error"
          ? "Disconnected — Start the AI engine (see Settings tab)"
          : "Checking AI engine status...";
    return (
      <div className="engine-status">
        <StatusDot state={s === "ok" ? "ok" : s === "error" ? "unsupported" : "info"} />
        <span className={s === "error" ? "text-error" : ""}>{text}</span>
        {engineHealth.token_set === false && <span className="engine-warning">Token not set — paste your engine token in Settings.</span>}
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>YeneCut AI</h1>
        <p>Edit Faster. Speak Amharic. Create Without Limits.</p>
        <div className="version-line">
          <span title="Plugin version"><StatusDot state="info" /> v{PLUGIN_VERSION}</span>
          {caps && <span>Host: {hostVersion}</span>}
        </div>
      </header>
      <nav className="tabs">
        {([
          ["home", "Home"],
          ["silence", "Silence"],
          ["captions", "Captions"],
          ["fonts", "Fonts"],
          ["presets", "Presets"],
          ["settings", "Settings"],
          ["help", "Help"],
          ["about", "About"],
        ] as [Tab, string][]).map(([item, label]) => (
          <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>
            {label}
          </button>
        ))}
      </nav>
      <main className="panel">
        {tab === "home" && (
          <section>
            <h2>Dashboard</h2>
            <div className="card-grid">
              <div className="card"><span>Project</span><strong title={projectName}>{projectName}</strong></div>
              <div className="card"><span>Sequence</span><strong title={sequenceName}>{sequenceName}</strong></div>
              <div className="card"><span>Frame rate</span><strong>{formatFrameRate(frameRate)}</strong></div>
              <div className="card"><span>AI Engine</span>{renderEngineStatus()}</div>
              <div className="card"><span>Adobe Version</span><strong>{hostVersion}</strong></div>
              <div className="card"><span>Plugin Version</span><strong>v{PLUGIN_VERSION}</strong></div>
            </div>
            {renderOnboarding()}
            {selectedClip && (
              <div className="clip-info-banner">
                <p>
                  <strong>Target Clip:</strong> {selectedClip.name || "Unnamed clip"} (
                  {selectedClip.trackType.toUpperCase()} Track {selectedClip.trackIndex + 1}) | Timeline:{" "}
                  {formatSeconds(selectedClip.startInSequence)}s – {formatSeconds(selectedClip.endInSequence)}s
                  {selectedClip.speed !== 1 ? ` | Speed ${selectedClip.speed}x` : ""}
                </p>
              </div>
            )}
            {selectionWarning && (
              <div className="warning-banner">
                <p>⚠️ {selectionWarning}</p>
              </div>
            )}
            {!mediaPath && projectName !== "No project" && (
              <div className="note-list"><p>ℹ️ No media path found. Select a clip on the timeline to use audio tools.</p></div>
            )}
            <div className="actions">
              <button onClick={() => void refreshContext()}>Refresh project</button>
              <button onClick={() => void selectFromProjectBin()}>Select Project Bin Media</button>
              <button onClick={() => void checkEngine()}>Check engine</button>
              <button disabled={silenceBusy || !mediaPath} onClick={() => void runSilenceAnalysis()}>
                {silenceBusy ? "Analyzing..." : "Analyze audio"}
              </button>
            </div>
            <label className="field">
              <span>Media path</span>
              <input
                value={mediaPath}
                onChange={(event) => setMediaPath(event.target.value)}
                placeholder="C:\\path\\to\\media.mp4"
              />
            </label>
            {renderCompatibility()}
          </section>
        )}

        {tab === "silence" && (
          <section>
            <h2>Silence Cut</h2>
            <p className="section-desc">
              Detect silence in the selected clip, review the plan, then apply the cuts to your timeline.
            </p>
            {!selectedClip && (
              <div className="warning-banner">
                <p>⚠️ No clip is selected. Select a clip on the timeline to cut silence.</p>
              </div>
            )}
            {silencePlan && (
              <div className="plan-preview">
                <h3>Edit Plan</h3>
                <p>
                  Speech segments (new timeline positions) — silence will be removed
                  {silencePlan.segments.length === 0 ? ": no segments (entire clip is silence)." : ""}
                </p>
                <ul className="plan-list">
                  {silencePlan.segments.map((s, i) => (
                    <li key={i}>
                      <strong>{formatTimeRange(s.seqStart, s.seqEnd)}</strong>
                    </li>
                  ))}
                </ul>
                <p>
                  Clip duration: <strong>{formatSeconds(silencePlan.originalDuration)}s → {formatSeconds(silencePlan.newDuration)}s</strong>
                  {silencePlan.removedSeconds > 0 ? ` (−${silencePlan.removedSeconds.toFixed(2)}s)` : ""}
                </p>
              </div>
            )}
            {!silencePlan && silenceRegions.length === 0 && !silenceBusy && !silenceError && (
              <div className="note-list">
                <p>ℹ️ Analyze audio first to detect silences. Detected silences appear below.</p>
              </div>
            )}
            <div className="settings-grid">
              <label className="field"><span>Threshold dB</span><input type="number" value={silenceSettings.threshold_db} onChange={(e) => setSilenceSettings({ ...silenceSettings, threshold_db: Number(e.target.value) })} title="Loudness below this level counts as silence." /></label>
              <label className="field"><span>Min silence (s)</span><input type="number" step="0.1" value={silenceSettings.min_silence_duration} onChange={(e) => setSilenceSettings({ ...silenceSettings, min_silence_duration: Number(e.target.value) })} title="Silence shorter than this is ignored." /></label>
              <label className="field"><span>Min speech (s)</span><input type="number" step="0.1" value={silenceSettings.min_speech_duration} onChange={(e) => setSilenceSettings({ ...silenceSettings, min_speech_duration: Number(e.target.value) })} title="Speech shorter than this is ignored." /></label>
              <label className="field"><span>Pre padding (s)</span><input type="number" step="0.05" value={silenceSettings.pre_speech_padding} onChange={(e) => setSilenceSettings({ ...silenceSettings, pre_speech_padding: Number(e.target.value) })} /></label>
              <label className="field"><span>Post padding (s)</span><input type="number" step="0.05" value={silenceSettings.post_speech_padding} onChange={(e) => setSilenceSettings({ ...silenceSettings, post_speech_padding: Number(e.target.value) })} /></label>
              <label className="field"><span>Sensitivity</span><input type="number" step="0.1" min="0" max="1" value={silenceSettings.sensitivity} onChange={(e) => setSilenceSettings({ ...silenceSettings, sensitivity: Number(e.target.value) })} /></label>
            </div>
            <div className="checkboxes">
              <label><input type="checkbox" checked={silenceSettings.preserve_breathing} onChange={(e) => setSilenceSettings({ ...silenceSettings, preserve_breathing: e.target.checked })} /> Preserve breathing (recommended)</label>
              <label><input type="checkbox" checked={silenceSettings.preserve_background_music} onChange={(e) => setSilenceSettings({ ...silenceSettings, preserve_background_music: e.target.checked })} /> Protect background music &amp; B-roll</label>
              <label><input type="checkbox" checked={silenceSettings.preserve_short_pauses} onChange={(e) => setSilenceSettings({ ...silenceSettings, preserve_short_pauses: e.target.checked })} /> Preserve short pauses</label>
              <label title="When checked, attempts to co-cut matching audio/video on other tracks. Default is OFF: only the selected clip is modified (recommended because UXP has no native linked-clip API).">
                <input type="checkbox" checked={includeLinkedMedia} onChange={(e) => setIncludeLinkedMedia(e.target.checked)} /> Also cut linked audio/video (heuristic)
              </label>
            </div>
            <div className="actions">
              <button disabled={silenceBusy || !mediaPath} onClick={() => void runSilenceAnalysis()}>
                {silenceBusy ? "Analyzing..." : "Analyze Audio"}
              </button>
              <button disabled={applyBusy || silenceRegions.length === 0} className={confirmingApply ? "confirm-action" : ""} onClick={() => void applyCuts()}>
                {applyBusy ? "Applying..." : confirmingApply ? "Confirm Apply Cuts" : "Apply Selected Cuts"}
              </button>
              {confirmingApply && (
                <button onClick={cancelConfirmApply}>Cancel</button>
              )}
              <button disabled={silenceRegions.length === 0 || !selectedClip} onClick={() => void previewCuts()}>Preview as Markers</button>
              <button onClick={() => void clearMarkers()}>Clear Markers</button>
            </div>
            {applyMessage && <p className="status-message">{applyMessage}</p>}
            {silenceError && <p className="error">⚠️ {silenceError}</p>}
            <div className="results">
              <p>
                Duration: {formatSeconds(silenceDuration)}s | Detected cuts: {silenceRegions.length} | Removable:{" "}
                {formatSeconds(removable)}s
              </p>
              <ul>
                {silenceRegions.map((region, index) => (
                  <li key={index}>
                    {formatSeconds(region.start)}s – {formatSeconds(region.end)}s (
                    {formatSeconds(region.duration)}s, confidence {(region.confidence * 100).toFixed(0)}%)
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {tab === "captions" && (
          <section>
            <h2>Auto Captions</h2>
            <p className="section-desc">
              Transcribe the selected clip with real word-level timestamps, then edit the text. Captions can be
              exported or inserted into Premiere.
            </p>
            {!mediaPath && (
              <div className="warning-banner">
                <p>⚠️ No media path. Select a clip on the timeline first.</p>
              </div>
            )}
            <div className="settings-grid">
              <label className="field">
                <span>Language</span>
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="am">Amharic (አማርኛ)</option>
                  <option value="en">English</option>
                  <option value="auto">Auto detect</option>
                </select>
              </label>
              <label className="field">
                <span>Whisper Model</span>
                <select value={modelSize} onChange={(e) => setModelSize(e.target.value)}>
                  <option value="tiny">tiny (fastest, less accurate)</option>
                  <option value="base">base (balanced)</option>
                  <option value="small">small (recommended)</option>
                  <option value="medium">medium (highest accuracy, slowest)</option>
                </select>
              </label>
              <label className="field checkbox-label">
                <input
                  type="checkbox"
                  checked={wordTimestampsEnabled}
                  onChange={(e) => setWordTimestampsEnabled(e.target.checked)}
                  title="Keep word-level timestamps (used by SRT export and caption editing)."
                />
                <span>Keep word-level timestamps</span>
              </label>
            </div>
            <div className="actions">
              <button disabled={captionBusy || !mediaPath} onClick={() => void runTranscription()}>
                {captionBusy ? "Transcribing..." : "Generate Captions"}
              </button>
            </div>
            {captionMessage && <p className="status-message">{captionMessage}</p>}
            {captionError && <p className="error">⚠️ {captionError}</p>}
            <div className="transcript-editor">
              <h3>Transcript ({transcript.length} segments) {transcript.length > 0 ? "(editable)" : "(empty — transcribe first)"}</h3>
              {transcript.map((segment, index) => (
                <div className="transcript-row" key={index}>
                  <span>{segment.start.toFixed(2)} – {segment.end.toFixed(2)}</span>
                  <input
                    value={segment.text}
                    onChange={(event) => void updateTranscriptText(index, event.target.value)}
                  />
                </div>
              ))}
            </div>
            <div className="captions-preview">
              <h3>Captions Preview ({captions.length})</h3>
              {captions.length === 0 && <p className="note-text">No captions yet — transcribe first.</p>}
              <ul>
                {captions.map((caption, index) => (
                  <li key={index}>
                    {formatTimeRange(caption.start, caption.end)}: {caption.text}
                  </li>
                ))}
              </ul>
            </div>
            <div className="actions">
              <button onClick={() => void exportSubtitle("srt")}>Export SRT</button>
              <button onClick={() => void exportSubtitle("vtt")}>Export VTT</button>
              <button onClick={() => void exportSubtitle("ass")}>Export ASS (with preset style)</button>
              <button disabled={captionBusy || captions.length === 0} onClick={() => void insertIntoPremiere()}>
                Insert into Premiere
              </button>
            </div>
          </section>
        )}

        {tab === "fonts" && (
          <section>
            <h2>Ethiopian Font Studio</h2>
            <p className="section-desc">
              Curated Open Font License (OFL) Ethiopian fonts. Use them for headlines, body text, or broadcast subtitles.
            </p>
            <label className="field">
              <span>Font Family</span>
              <select value={selectedFont} onChange={(e) => setSelectedFont(e.target.value)}>
                {fonts.map((font) => (
                  <option key={font.id} value={font.family}>{font.family} ({font.category})</option>
                ))}
              </select>
            </label>
            <div className="font-preview">
              <p style={{ fontFamily: selectedFont, fontSize: 32 }}>
                {fonts.find((f) => f.family === selectedFont)?.sample_text || "ሰላም ኢትዮጵያ — YeneCut AI"}
              </p>
            </div>
            <div className="actions">
              <button disabled={fontBusy} onClick={() => void validateSelectedFont()}>
                {fontBusy ? "Checking..." : "Check font availability"}
              </button>
            </div>
            {fontValidation && <p className="status-message">{fontValidation}</p>}
            {fonts.length === 0 && <p className="note-text">ℹ️ Font catalog is loading… (AI engine provides the font registry).</p>}
            <div className="font-list">
              {fonts.map((font) => (
                <div className="card" key={font.id}>
                  <strong>{font.family}</strong>
                  <span>Category: {font.category}</span>
                  <span>License: {font.license}</span>
                  {font.weights && font.weights.length > 0 && <span>Weights: {font.weights.join(", ")}</span>}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === "presets" && (
          <section>
            <h2>Subtitle Presets</h2>
            <p className="section-desc">
              Choose a subtitle preset for your style. Presets configure line length, reading speed, and font styling
              — they apply when generating captions and when exporting ASS.
            </p>
            <div className="preset-cards">
              {(Object.keys(SUBTITLE_PRESETS) as (keyof typeof SUBTITLE_PRESETS)[]).map((id) => {
                const preset = SUBTITLE_PRESETS[id];
                return (
                  <button
                    key={preset.id}
                    className={presetId === preset.id ? "card preset-card active" : "card preset-card"}
                    onClick={() => setPresetId(preset.id)}
                    title={preset.description}
                  >
                    <span>{preset.name}</span>
                    <small>{preset.description}</small>
                    <strong>{preset.style.fontFamily}</strong>
                  </button>
                );
              })}
            </div>
            <div className="preset-summary">
              <p>
                Active preset: <strong>{activePreset.name}</strong> — font:{" "}
                <strong>{activePreset.style.fontFamily}</strong> ({activePreset.style.fontSize}px), max{" "}
                {activePreset.maxCharsPerLine} chars/line, {activePreset.maxLines} line(s), min {activePreset.minDuration}s, max{" "}
                {activePreset.maxDuration}s, reading speed {activePreset.readingSpeedCps} cps.
              </p>
              <p className="note-text">Presets apply to caption generation and the ASS export. Click a preset to activate it.</p>
              <div className="actions">
                <button onClick={() => void exportSubtitle("ass")} disabled={captions.length === 0}>Export ASS (current preset)</button>
              </div>
            </div>
          </section>
        )}

        {tab === "settings" && (
          <section>
            <h2>Settings &amp; Engine Connection</h2>
            <p className="section-desc">
              Connect to your local AI engine. Run it first with{" "}
              <code>setup-yenecut.ps1</code> / <code>start-yenecut.ps1</code>.
            </p>
            <div className="settings-grid">
              <label className="field">
                <span>Engine URL</span>
                <input value={engineUrl} onChange={(e) => setEngineUrl(e.target.value)} placeholder="http://127.0.0.1:8765" />
              </label>
              <label className="field">
                <span>Engine Token (Pairing Secret)</span>
                <input type="password" value={engineToken} onChange={(e) => setEngineTokenState(e.target.value)} placeholder="Paste token from %LOCALAPPDATA%\YeneCut\engine-credentials.json" />
              </label>
            </div>
            <div className="actions">
              <button onClick={() => void saveEngineSettings()}>Save &amp; Connect</button>
              <button onClick={() => void checkEngine()}>Test Connection</button>
            </div>
            {engineHealth.token_set === false && (
              <div className="warning-banner">
                <p>⚠️ Engine reports no token configured. Set YENECUT_ENGINE_TOKEN when starting the engine, or paste the token in the field above.</p>
              </div>
            )}
            {engineHealth.status === "error" && (
              <div className="warning-banner">
                <p>⚠️ AI engine is not reachable at {engineUrl}. Make sure the engine is running (see TROUBLESHOOTING).</p>
              </div>
            )}
          </section>
        )}

        {tab === "help" && (
          <section>
            <h2>Help &amp; Workflows</h2>
            <h3>1. Cut Silence on an Unsplit Clip</h3>
            <ol className="help-steps">
              <li>Open your project and select the timeline sequence.</li>
              <li>Click a clip on the timeline so YeneCut knows the target clip.</li>
              <li>Go to <strong>Silence</strong>, click <strong>Analyze Audio</strong> (uses the selected clip's media path).</li>
              <li>Review the detected silences and the Edit Plan list — it shows the exact speech segments that will remain.</li>
              <li>Use <strong>Preview as Markers</strong> to see suggested cut positions in the timeline (non-destructive).</li>
              <li>When ready, confirm <strong>Apply Selected Cuts</strong>: YeneCut removes the silence and reinserts the
                trimmed speech segments contiguously. The timeline is verified after the edit, and everything is
                undone in one Ctrl+Z step.</li>
              <li>Music, B-roll, and unrelated tracks are never touched (target-aware editing).</li>
            </ol>
            <h3>2. Create Amharic Captions</h3>
            <ol className="help-steps">
              <li>Select a clip and go to <strong>Captions</strong>.</li>
              <li>Choose language (Amharic by default) and Whisper model size.</li>
              <li>Click <strong>Generate Captions</strong> — word-level timestamps are preserved by default.</li>
              <li>Edit the transcript text — caption text is re-segmented automatically.</li>
              <li>Export SRT/VTT/ASS, or <strong>Insert into Premiere</strong> for native transcript insertion.</li>
            </ol>
            <h3>3. Style with Ethiopian Fonts</h3>
            <ol className="help-steps">
              <li>Go to <strong>Fonts</strong> and choose a font (Noto Sans Ethiopic, Abyssinica SIL, etc.).</li>
              <li>Preview the sample text, then click <strong>Check font availability</strong> (this checks the system font registry, not Premiere's renderer).</li>
              <li>In Premiere, open Essential Graphics and apply the font to confirm rendering.</li>
            </ol>
          </section>
        )}

        {tab === "about" && (
          <section>
            <h2>About YeneCut AI</h2>
            <div className="about-grid">
              <div className="card">
                <span>Version</span>
                <strong>v{PLUGIN_VERSION}</strong>
              </div>
              <div className="card">
                <span>Host (Premiere Pro)</span>
                <strong>{hostVersion}</strong>
              </div>
              <div className="card">
                <span>UXP Runtime</span>
                <strong>{caps?.uxpRuntimeVersion || "-"}</strong>
              </div>
              <div className="card">
                <span>Engine</span>
                <strong>{engineHealth.version || "-"}</strong>
              </div>
            </div>
            <h3>Features</h3>
            <ul>
              <li>Intelligent silence detection &amp; removal (target-aware)</li>
              <li>Amharic &amp; English auto captions (Faster-Whisper, word timestamps)</li>
              <li>Ethiopic subtitle generation &amp; editing (SRT / VTT / ASS / Premiere insertion)</li>
              <li>Ethiopian font registry (Noto Sans Ethiopic, Abyssinica SIL, …)</li>
              <li>Local-only processing — audio, transcripts, and cuts stay on your machine</li>
            </ul>
            <p>License: MIT (fonts under SIL Open Font License 1.1).</p>
          </section>
        )}
      </main>
    </div>
  );
}
