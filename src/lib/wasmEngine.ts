// The engine compiled to WebAssembly (crates/web): start one on an in-memory
// Vault, and run commands on it. Nothing here touches the page.
import { ConsoleStdout, Directory, File, OpenFile, PreopenDirectory, WASI } from "@bjorn3/browser_wasi_shim";

/** When a file was last written, in ms: the shim keeps no times, and says 0 for all. */
const written = new WeakMap<File, number>();
// The time as it is, never moved on to tell two writes apart: the index alone writes
// thousands of times, and would date everything after it in the future.
const stamp = (file: File) => written.set(file, Date.now());

// The app compares a file's time to know it changed, and sorts Home by it.
const stat = File.prototype.stat;
File.prototype.stat = function (this: File) {
  const answer = stat.call(this);
  const ns = BigInt(written.get(this) ?? 0) * 1_000_000n;
  const write = answer.write_bytes;
  answer.write_bytes = function (view: DataView, ptr: number) {
    write.call(answer, view, ptr);
    // The shim also puts the times at the wrong offsets, over the size's end.
    view.setBigUint64(ptr + 32, answer.size, true);
    for (const at of [40, 48, 56]) view.setBigUint64(ptr + at, ns, true);
  };
  return answer;
};
for (const name of ["fd_write", "fd_pwrite"] as const) {
  const write = OpenFile.prototype[name] as (...a: unknown[]) => { ret: number; nwritten: number };
  OpenFile.prototype[name] = function (this: OpenFile, ...a: unknown[]) {
    stamp(this.file);
    return write.apply(this, a);
  };
}

/** The demo Vault's path in the engine's memory (crates/web, `VAULT`). */
export const VAULT = "/Demo vault";

export type VaultFiles = Record<string, { text: string } | { base64: string }>;

export interface Exports {
  memory: WebAssembly.Memory;
  web_alloc(len: number): number;
  web_free(ptr: number, len: number): void;
  web_invoke(cmdPtr: number, cmdLen: number, argsPtr: number, argsLen: number): number;
}

/** The folders an engine sees: its Vault, and the scratch folder its index and settings go to. */
export interface Disk {
  vault: Directory;
  data: Directory;
}

/** An in-memory disk with `files` as its Vault and nothing indexed yet. */
export function newDisk(files: VaultFiles): Disk {
  const disk: Disk = { vault: new Directory(new Map()), data: new Directory(new Map()) };
  for (const [path, body] of Object.entries(files)) writeFile(disk.vault, path, body);
  return disk;
}

/** The folder at `path` in `root`, made with its parents when it is not there. */
export function makeFolder(root: Directory, path: string): Directory {
  let dir = root;
  for (const p of path.split("/").filter(Boolean)) {
    if (!dir.contents.has(p)) dir.contents.set(p, new Directory(new Map()));
    dir = dir.contents.get(p) as Directory;
  }
  return dir;
}

/** Put a file at `path` in `root`, making its folders. */
export function writeFile(root: Directory, path: string, body: VaultFiles[string]) {
  const at = path.lastIndexOf("/") + 1;
  const name = path.slice(at);
  const dir = makeFolder(root, path.slice(0, at));
  const bytes = "text" in body ? new TextEncoder().encode(body.text) : Uint8Array.from(atob(body.base64), (c) => c.charCodeAt(0));
  const file = new File(bytes);
  stamp(file);
  dir.contents.set(name, file);
}

/** The file or folder at `path` in `root`, if there is one. */
export function nodeAt(root: Directory, path: string): unknown {
  let node: unknown = root;
  for (const p of path.split("/")) node = node instanceof Directory ? node.contents.get(p) : undefined;
  return node;
}

/** The text of the file at `path` in `root`; null when there is none. */
export function readFile(root: Directory, path: string): string | null {
  const node = nodeAt(root, path);
  return node instanceof File ? new TextDecoder().decode(node.data) : null;
}

/** A copy that shares nothing with `disk`. No engine may have files open on it. */
export function copyDisk(disk: Disk): Disk {
  const file = (from: File) => {
    const to = new File(from.data.slice());
    written.set(to, written.get(from) ?? 0);
    return to;
  };
  const copy = (dir: Directory): Directory =>
    new Directory(new Map([...dir.contents].map(([name, node]) => [name, node instanceof Directory ? copy(node) : file(node as File)])));
  return { vault: copy(disk.vault), data: copy(disk.data) };
}

/**
 * Start the engine on `disk`, which it reads and writes. The page
 * (`webengine.ts`), CI's smoke test (`scripts/web-smoke.ts`) and the component
 * tests (`cypress/support/engine.ts`) all start it here.
 */
export async function start(wasm: WebAssembly.Module, disk: Disk): Promise<Exports> {
  const fds = [
    new OpenFile(new File([])),
    ConsoleStdout.lineBuffered((l) => console.log(`[engine] ${l}`)),
    ConsoleStdout.lineBuffered((l) => console.warn(`[engine] ${l}`)),
    new PreopenDirectory(VAULT, disk.vault.contents),
    new PreopenDirectory("/data", disk.data.contents),
  ];
  const wasi = new WASI([], [], fds, { debug: false });
  const instance = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi.wasiImport });
  wasi.initialize(instance as unknown as { exports: { memory: WebAssembly.Memory; _initialize?: () => unknown } });
  return instance.exports as unknown as Exports;
}

/** Run one command through the wasm's `web_invoke` export; throws the engine's error. */
export function call(e: Exports, cmd: string, args: unknown): unknown {
  const enc = new TextEncoder();
  const put = (s: string): [number, number] => {
    const bytes = enc.encode(s);
    const ptr = e.web_alloc(bytes.length);
    new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  };
  const [cp, cl] = put(cmd);
  const [ap, al] = put(JSON.stringify(args ?? {}));
  const res = e.web_invoke(cp, cl, ap, al);
  e.web_free(cp, cl);
  e.web_free(ap, al);
  // Memory may have grown during the call: read through a fresh view.
  const view = new DataView(e.memory.buffer);
  const status = view.getUint8(res);
  const len = view.getUint32(res + 1, true);
  const body = new TextDecoder().decode(new Uint8Array(e.memory.buffer, res + 5, len));
  e.web_free(res, 5 + len);
  const value = JSON.parse(body);
  if (status !== 0) throw value;
  return value;
}
