import { describe, expect, it, vi } from "vitest";

import { getUxpFileSystem, saveTextWithUxp, UxpFileSystem } from "./file-export";

describe("saveTextWithUxp", () => {
  it("writes content to the file chosen in the save dialog", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const fs: UxpFileSystem = {
      getFileForSaving: vi.fn().mockResolvedValue({ write }),
    };

    await expect(saveTextWithUxp("1\n00:00:00,000 --> 00:00:01,000\nሰላም\n", "captions.srt", fs)).resolves.toBe(true);
    expect(fs.getFileForSaving).toHaveBeenCalledWith("captions.srt");
    expect(write).toHaveBeenCalledWith("1\n00:00:00,000 --> 00:00:01,000\nሰላም\n");
  });

  it("returns false when the user cancels the save dialog", async () => {
    const fs: UxpFileSystem = { getFileForSaving: vi.fn().mockResolvedValue(null) };
    await expect(saveTextWithUxp("data", "captions.vtt", fs)).resolves.toBe(false);
  });

  it("propagates write failures to the caller", async () => {
    const fs: UxpFileSystem = {
      getFileForSaving: vi.fn().mockResolvedValue({
        write: vi.fn().mockRejectedValue(new Error("disk full")),
      }),
    };
    await expect(saveTextWithUxp("data", "captions.ass", fs)).rejects.toThrow("disk full");
  });
});

describe("getUxpFileSystem", () => {
  it("returns null outside the UXP host", () => {
    expect(getUxpFileSystem()).toBeNull();
  });
});
