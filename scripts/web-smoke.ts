// `npm run smoke:web`, after `npm run build:web`: start the built web test
// build (`dist-web/`) in Node through the page's own loader
// (`src/lib/wasmEngine.ts`), and check that the demo Vault opens with its
// documents and that a new Note can be read back. CI runs it on every PR:
// a build that compiles can still open an empty Vault (#129).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { call, newDisk, start, type VaultFiles } from "../src/lib/wasmEngine";

const dist = path.join(process.cwd(), "dist-web");
const files = JSON.parse(readFileSync(path.join(dist, "demo-vault.json"), "utf8")) as VaultFiles;
const engine = await start(await WebAssembly.compile(readFileSync(path.join(dist, "synesis.wasm"))), newDisk(files));
const invoke = <T>(cmd: string, args: unknown = {}) => {
  try {
    return call(engine, cmd, args) as T;
  } catch (e) {
    throw new Error(`${cmd}: ${typeof e === "string" ? e : JSON.stringify(e)}`);
  }
};

type Summary = { id: string; path: string; title: string; mtime: number };
const list = () => invoke<{ value: Summary[] }>("query", { query: { kind: "list", docType: null } }).value;

const { vault_path } = invoke<{ vault_path: string }>("get_settings");
invoke("open_vault", { path: vault_path });

// Every Note the build bundled is listed, by its path: a scan that skips files
// is as wrong as one that finds none.
const notes = Object.keys(files).filter((f) => /^Notes\/.*\.md$/.test(f));
assert.ok(notes.length > 0, "the build bundled no Notes");
const listed = new Set(list().map((d) => d.path));
const missing = notes.filter((f) => !listed.has(f));
assert.deepEqual(missing, [], `the demo Vault opened with ${listed.size} documents; Notes missing`);

const body = "Read back by the smoke test.";
const made = invoke<{ summary: Summary }>("create_document", { docType: "note", title: "Web smoke test", body });
const read = invoke<{ summary: Summary; text: string }>("get_document", { id: made.summary.id });
assert.equal(read.summary.title, "Web smoke test");
assert.ok(read.text.includes(body), `the Note reads back as ${JSON.stringify(read.text)}`);
assert.ok(list().some((d) => d.id === made.summary.id), "the new Note is not listed");

// The page compares a file's time to know it changed: the shim alone dates every file 1970.
assert.ok(Math.abs(Date.now() - made.summary.mtime) < 5_000, `the new Note is dated ${new Date(made.summary.mtime).toISOString()}`);
const before = read.summary.mtime;
await new Promise((r) => setTimeout(r, 5));
invoke("save_document", { id: made.summary.id, text: `${read.text}\nSaved again.\n` });
const saved = invoke<{ summary: Summary; text: string }>("get_document", { id: made.summary.id });
assert.ok(saved.text.includes("Saved again."), `the saved Note reads back as ${JSON.stringify(saved.text)}`);
assert.ok(saved.summary.mtime > before, `saving left the Note's date at ${before}`);

console.log(`web test build: ${listed.size} documents in the demo Vault; a new Note was created and read back`);
