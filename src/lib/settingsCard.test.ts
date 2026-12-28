// Opening Settings at one of its cards (the sync indicator opens it at Sync).
import { describe, expect, it, vi } from "vitest";
import { openSettingsAt, takeSettingsCard, SETTINGS_CARD_EVENT } from "./settingsCard";

describe("openSettingsAt", () => {
  it("goes to Settings and leaves the card for Settings to bring into view, once", () => {
    const navigate = vi.fn();
    openSettingsAt(navigate, "sync");
    expect(navigate).toHaveBeenCalledWith({ kind: "settings" });
    expect(takeSettingsCard("sync")).toBe(true);
    expect(takeSettingsCard("sync")).toBe(false);
  });

  it("tells a Settings view already open", () => {
    const heard = vi.fn();
    window.addEventListener(SETTINGS_CARD_EVENT, heard);
    openSettingsAt(() => {}, "sync");
    window.removeEventListener(SETTINGS_CARD_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    takeSettingsCard("sync");
  });
});
