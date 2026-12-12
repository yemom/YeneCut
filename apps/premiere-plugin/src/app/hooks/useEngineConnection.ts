import { useCallback, useState } from "react";
import { checkEngineHealth, getEngineBaseUrl, getEngineToken, setEngineBaseUrl, setEngineToken } from "../../services/local-engine.client";

export interface EngineHealth {
  status: string;
  service?: string;
  version?: string;
  ffmpeg_available: boolean;
  faster_whisper_available?: boolean;
  vad_provider?: string;
  token_set?: boolean;
}

export function useEngineConnection() {
  const [engineHealth, setEngineHealth] = useState<EngineHealth>({ status: "checking", ffmpeg_available: false });
  const [engineUrl, setEngineUrlState] = useState<string>(getEngineBaseUrl());
  const [engineToken, setEngineTokenState] = useState<string>(getEngineToken());

  const checkEngine = useCallback(async () => {
    try {
      const health = await checkEngineHealth();
      setEngineHealth({ ...health, status: health.status === "ok" ? "ok" : "error" });
    } catch {
      setEngineHealth({ status: "error", ffmpeg_available: false });
    }
  }, []);

  const saveEngineSettings = useCallback(async () => {
    setEngineBaseUrl(engineUrl);
    setEngineToken(engineToken);
    await checkEngine();
  }, [checkEngine, engineToken, engineUrl]);

  return {
    engineHealth,
    engineUrl,
    setEngineUrl: setEngineUrlState,
    engineToken,
    setEngineTokenState,
    checkEngine,
    saveEngineSettings,
  };
}
