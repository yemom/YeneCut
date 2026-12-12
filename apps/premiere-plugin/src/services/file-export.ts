/**
 * Text export helpers.
 *
 * Inside Adobe UXP, browser-style `Blob` + anchor downloads are not a
 * supported save mechanism. When the UXP local filesystem is available we
 * show a real "Save as" dialog and write the file; outside UXP (tests or a
 * plain browser dev session) the caller may fall back to an anchor download.
 */

declare const require: (id: string) => unknown;

export interface UxpWritableFile {
  write(data: string): Promise<void>;
}

export interface UxpFileSystem {
  getFileForSaving(
    suggestedName: string,
    options?: { types?: string[] }
  ): Promise<UxpWritableFile | null>;
}

interface UxpModuleShape {
  storage?: {
    localFileSystem?: UxpFileSystem;
  };
}

/** Returns the UXP local filesystem, or null when not running inside UXP. */
export function getUxpFileSystem(): UxpFileSystem | null {
  try {
    const uxp = require("uxp") as UxpModuleShape;
    return uxp?.storage?.localFileSystem ?? null;
  } catch {
    return null;
  }
}

/**
 * Shows a save dialog and writes `content`.
 *
 * @returns true when written, false when the user cancelled.
 * @throws when the filesystem write fails (caller surfaces the error).
 */
export async function saveTextWithUxp(
  content: string,
  suggestedName: string,
  fileSystem: UxpFileSystem
): Promise<boolean> {
  const file = await fileSystem.getFileForSaving(suggestedName);
  if (!file) return false;
  await file.write(content);
  return true;
}
