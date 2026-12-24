// `npm test` in site/: Node's own test runner, so the site needs no test
// dependency and the app's Vitest run never loads the site's config.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fromRelease } from "./release.ts";

const asset = (name: string) => ({ name, browser_download_url: `https://example.com/${name}` });
const assets = [
  asset("Synesis_0.1.0_aarch64.dmg"),
  asset("Synesis_0.1.0_x64.dmg"),
  asset("Synesis_0.1.0_x64-setup.exe"),
  asset("Synesis_0.1.0_amd64.AppImage"),
];
const files = (r: ReturnType<typeof fromRelease>, id: string) => r.platforms.find((p) => p.id === id)!.files;

describe("fromRelease", () => {
  it("keeps every platform closed below 0.1.0", () => {
    const r = fromRelease("v0.0.23", assets);
    assert.equal(r.open, false);
    assert.ok(r.platforms.every((p) => p.files.length === 0));
  });

  it("offers macOS for Apple Silicon first, then Intel", () => {
    assert.deepEqual(files(fromRelease("v0.1.0", assets), "macos"), [
      { name: "Synesis_0.1.0_aarch64.dmg", url: "https://example.com/Synesis_0.1.0_aarch64.dmg", variant: "appleSilicon" },
      { name: "Synesis_0.1.0_x64.dmg", url: "https://example.com/Synesis_0.1.0_x64.dmg", variant: "intel" },
    ]);
  });

  it("offers one file elsewhere and none for a missing asset", () => {
    const r = fromRelease("v0.1.0", assets);
    assert.deepEqual(files(r, "windows"), [
      { name: "Synesis_0.1.0_x64-setup.exe", url: "https://example.com/Synesis_0.1.0_x64-setup.exe" },
    ]);
    assert.deepEqual(files(r, "android"), []);
    assert.deepEqual(
      files(fromRelease("v0.1.0", [asset("Synesis_0.1.0_x64.dmg")]), "macos").map((f) => f.variant),
      ["intel"],
    );
  });

  const mobile = [...assets, asset("Synesis_0.1.0_android.apk"), asset("Synesis_0.1.0_ios.ipa")];
  const none = { ios: "", android: "" };
  const store = (r: ReturnType<typeof fromRelease>, id: string) => r.platforms.find((p) => p.id === id)!.store;

  it("never offers the .ipa, whatever the store links", () => {
    const links = { ios: "https://testflight.apple.com/join/abc", android: "" };
    for (const r of [fromRelease("v0.1.0", mobile, none), fromRelease("v1.2.3", mobile, links)]) {
      assert.deepEqual(files(r, "ios"), []);
      assert.ok(!JSON.stringify(r).includes(".ipa"));
    }
  });

  it("opens iPhone and iPad only through a store link", () => {
    assert.equal(store(fromRelease("v0.1.0", mobile, none), "ios"), null);
    const at = (ios: string) => store(fromRelease("v0.1.0", mobile, { ...none, ios }), "ios");
    assert.deepEqual(at("https://testflight.apple.com/join/abc"), { id: "testFlight", url: "https://testflight.apple.com/join/abc" });
    assert.deepEqual(at("https://apps.apple.com/app/id1"), { id: "appStore", url: "https://apps.apple.com/app/id1" });
  });

  it("offers Google Play beside the APK, not instead of it", () => {
    const android = "https://play.google.com/store/apps/details?id=tech.grimfeld.synesis";
    const r = fromRelease("v0.1.0", mobile, { ...none, android });
    assert.deepEqual(store(r, "android"), { id: "googlePlay", url: android });
    assert.equal(files(r, "android")[0].name, "Synesis_0.1.0_android.apk");
    assert.equal(store(fromRelease("v0.1.0", mobile, none), "android"), null);
  });

  it("keeps the stores closed below 0.1.0 too", () => {
    const r = fromRelease("v0.0.30", mobile, { ios: "https://apps.apple.com/app/id1", android: "" });
    assert.ok(r.platforms.every((p) => p.store === null));
  });

  it("refuses a link that is not the right store's", () => {
    for (const ios of ["https://example.com/Synesis.ipa", "http://apps.apple.com/app/id1", "https://play.google.com/store/apps/details?id=x"])
      assert.throws(() => fromRelease("v0.1.0", mobile, { ...none, ios }), /not a store link/);
  });
});
