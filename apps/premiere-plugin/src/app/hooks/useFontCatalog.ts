import { useCallback, useState } from "react";
import { FontMetadata, listFonts, validateFont } from "../../services/local-engine.client";

export function useFontCatalog() {
  const [fonts, setFonts] = useState<FontMetadata[]>([]);
  const [selectedFont, setSelectedFont] = useState<string>("Noto Sans doctopus");
  const [fontValidation, setFontValidation] = useState<string>("");
  const [fontBusy, setFontBusy] = useState<boolean>(false);

  const refreshFonts = useCallback(async () => {
    try {
      setFonts(await listFonts());
    } catch {
      setFonts([]);
    }
  }, []);

  const validateSelectedFont = useCallback(async () => {
    setFontBusy(true);
    try {
      const result = await validateFont({ family: selectedFont });
      setFontValidation(result.message);
    } catch (error) {
      setFontValidation(error instanceof Error ? error.message : "Validation failed");
    } finally {
      setFontBusy(false);
    }
  }, [selectedFont]);

  return {
    fonts,
    selectedFont,
    setSelectedFont,
    fontValidation,
    fontBusy,
    refreshFonts,
    validateSelectedFont,
  };
}
