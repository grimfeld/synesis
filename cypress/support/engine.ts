/// <reference types="cypress" />
// The engine of a component test: the real one, compiled to WebAssembly
// (crates/web), started by the test itself on an in-memory copy of the demo
// Vault. Every test gets a new one, so no test sees what another wrote; the
// Vault is indexed once per spec, and each engine starts on a copy of that. The
// page gets it as Tauri's `invoke` before it loads.
//
// What it cannot do (Pairing, the network, a write that fails) a test answers
// itself, with `cy.answer`.
import { call, copyDisk, makeFolder, newDisk, nodeAt, readFile, start, writeFile, type Disk, type Exports, type VaultFiles } from "../../src/lib/wasmEngine";

type Args = Record<string, unknown>;
/** Answer a command in the engine's place. `real` gives the engine's own answer. */
export type Answer = (args: Args, real: () => unknown) => unknown;

/** The demo Vault's path in the engine's memory (crates/web, `VAULT`). */
export const VAULT = "/Demo vault";

let built: Promise<[WebAssembly.Module, Disk]> | null = null;
let engine: Exports | null = null;
/** The files that engine reads and writes. */
let disk: Disk | null = null;
const answers = new Map<string, Answer>();
/** Play an event to the page now open. */
let play: (event: string, payload: unknown) => void = () => {};

async function get(file: string) {
  const r = await fetch(`${Cypress.config("baseUrl")}/${file}`);
  if (!r.ok) throw new Error(`${file}: ${r.status}. npm run test:component builds it.`);
  return r;
}

/** The compiled engine, and the disk with the demo Vault as it is once opened and closed. */
async function build(): Promise<[WebAssembly.Module, Disk]> {
  const [wasm, files] = await Promise.all([
    get("synesis.wasm").then(async (r) => WebAssembly.compile(await r.arrayBuffer())),
    get("demo-vault.json").then((r) => r.json() as Promise<VaultFiles>),
  ]);
  const disk = newDisk(files);
  const first = await start(wasm, disk);
  call(first, "open_vault", { path: VAULT });
  call(first, "close_vault", {});
  return [wasm, disk];
}

/** Run a command on the engine itself, whatever `answerCommand` says. */
export function engineCall(cmd: string, args: Args = {}): unknown {
  if (!engine) throw new Error(`no engine to answer ${cmd}`);
  try {
    return call(engine, cmd, args);
  } catch (e) {
    throw typeof e === "string" ? new Error(`${cmd}: ${e}`) : e;
  }
}

/** Start a new engine on the demo Vault plus `extra`: files' text by their path in it. */
export async function startEngine(extra: Record<string, string> = {}) {
  const [wasm, indexed] = await (built ??= build());
  disk = copyDisk(indexed);
  for (const [path, text] of Object.entries(extra)) writeFile(disk.vault, path, { text });
  engine = await start(wasm, disk);
  answers.clear();
  engineCall("open_vault", { path: VAULT });
}

/**
 * The e2e suite's file tasks (cypress.config.ts) on this engine's files, so a
 * case that checks what was written reads the same in both.
 */
export function fileTask(task: string, arg: unknown): unknown {
  const path = typeof arg === "string" ? arg : (arg as { path: string }).path;
  if (!disk || !path.startsWith(`${VAULT}/`)) throw new Error(`${task}: not in the test's Vault: ${path}`);
  const rel = path.slice(VAULT.length + 1);
  switch (task) {
    case "file:read":
      return readFile(disk.vault, rel);
    case "file:exists":
      return nodeAt(disk.vault, rel) !== undefined;
    case "file:write":
      writeFile(disk.vault, rel, { text: (arg as { text: string }).text });
      return null;
    case "file:remove":
      makeFolder(disk.vault, rel.slice(0, rel.lastIndexOf("/") + 1)).contents.delete(rel.slice(rel.lastIndexOf("/") + 1));
      return null;
    case "dir:make":
      makeFolder(disk.vault, rel);
      return null;
    default:
      throw new Error(`no component test needs ${task} yet: add it here`);
  }
}

/** Until the test ends or the engine starts again, answer `cmd` with `answer`. */
export function answerCommand(cmd: string, answer: Answer) {
  answers.set(cmd, answer);
}

/** Send the page an engine event, as the watcher or Pairing would. */
export function emitEvent(event: string, payload: unknown) {
  play(event, payload);
}

/** Give a page about to load this engine as Tauri's `invoke` (as src/lib/devbridge.ts does the bridge). */
export function installInvoke(win: Cypress.AUTWindow) {
  let counter = 0;
  const page = win as unknown as Record<string, unknown> & { JSON: typeof JSON };
  /** Listener callback ids by event name. */
  const listeners = new Map<string, Set<number>>();
  const unlisten = (event: string, id: number) => {
    listeners.get(event)?.delete(id);
  };
  // An answer crosses as text, as it does from Tauri: the page gets objects of its own.
  const own = (value: unknown) => page.JSON.parse(JSON.stringify(value ?? null)) as unknown;
  play = (event, payload) => {
    for (const id of listeners.get(event) ?? [])
      (page[`_${id}`] as ((e: unknown) => void) | undefined)?.({ event, id, payload: own(payload) });
  };
  page.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback(cb: (...a: unknown[]) => void) {
      const id = ++counter;
      page[`_${id}`] = cb;
      return id;
    },
    async invoke(cmd: string, args: Args = {}) {
      const real = () => {
        if (!engine) throw new Error(`no engine to answer ${cmd}`);
        return call(engine, cmd, args);
      };
      const answer = answers.get(cmd);
      if (answer) return own(await answer(args, real));
      if (cmd === "plugin:event|listen") {
        const { event, handler } = args as { event: string; handler: number };
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(handler);
        return handler;
      }
      if (cmd === "plugin:event|unlisten") return unlisten(args.event as string, args.eventId as number);
      if (cmd.startsWith("plugin:")) return null;
      return own(real());
    },
  };
  page.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: unlisten };
}
