// The desktop (`src-tauri/tauri.conf.json`) and web (`vercel.json`) content
// policies. Every map is drawn from bundled data (ADR 0030, #432), so neither
// lets the app reach OpenStreetMap or any other https host.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../../..");
const json = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8"));

const desktop: string = json("src-tauri/tauri.conf.json").app.security.csp;
const web: string = json("vercel.json")
  .headers.flatMap((h: { headers: { key: string; value: string }[] }) => h.headers)
  .find((h: { key: string }) => h.key === "Content-Security-Policy").value;

describe.each([
  ["desktop", desktop],
  ["web", web],
])("the %s content policy", (_, csp) => {
  it("names no OpenStreetMap host", () => {
    expect(csp).toMatch(/img-src/);
    expect(csp).not.toMatch(/openstreetmap/i);
  });

  it("lets images and connections reach no https host", () => {
    for (const directive of ["img-src", "connect-src"]) {
      const sources = csp.split(";").find((d) => d.trim().startsWith(directive));
      expect(sources, directive).toBeDefined();
      expect(sources, directive).not.toMatch(/https:/);
    }
  });
});
