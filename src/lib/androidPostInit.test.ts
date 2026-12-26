import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The parts of Tauri's Android template the script edits.
const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name">
        <activity
            android:configChanges="orientation"
            android:name=".MainActivity">
        </activity>
    </application>
</manifest>
`;

let project: string;
const run = () => execFileSync(process.execPath, ["scripts/android-post-init.mjs", project], { encoding: "utf8" });
const read = (path: string) => readFileSync(join(project, path), "utf8");
const parse = (xml: string) => {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  return doc;
};
const excluded = (el: Element) => [...el.children].map((e) => `${e.tagName} ${e.getAttribute("domain")} ${e.getAttribute("path")}`);

describe("android-post-init, backup rules", () => {
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "synesis-android-"));
    mkdirSync(join(project, "java"));
    writeFileSync(join(project, "java", "MainActivity.kt"), "package tech.grimfeld.synesis\n\nclass MainActivity : TauriActivity()\n");
    writeFileSync(join(project, "AndroidManifest.xml"), MANIFEST);
  });
  afterEach(() => rmSync(project, { recursive: true, force: true }));

  it("points the application at both rule files, once however often it runs", () => {
    run();
    const first = read("AndroidManifest.xml");
    const app = parse(first).querySelector("application")!;
    expect(app.getAttribute("android:fullBackupContent")).toBe("@xml/backup_rules");
    expect(app.getAttribute("android:dataExtractionRules")).toBe("@xml/data_extraction_rules");
    run();
    expect(read("AndroidManifest.xml")).toBe(first);
  });

  // A restored device.id without its history would number new edits like old
  // ones, so the three go together, whatever the Android version or the route.
  it("leaves the keys, the Device identity and the app's copy of the history out of every backup", () => {
    run();
    const all = ["exclude root device", "exclude root device.id", "exclude root vaults"];
    expect(excluded(parse(read("res/xml/backup_rules.xml")).documentElement)).toEqual(all);
    const rules = parse(read("res/xml/data_extraction_rules.xml")).documentElement;
    expect([...rules.children].map((e) => e.tagName)).toEqual(["cloud-backup", "device-transfer"]);
    for (const mode of rules.children) expect(excluded(mode)).toEqual(all);
  });
});
