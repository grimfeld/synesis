// The web test build (`vite --mode web`, `scripts/build-web.mjs`): run the
// engine in the page, compiled to WebAssembly (crates/web), on an in-memory
// copy of the demo vault. Like the dev bridge, it routes `invoke` and stubs
// events and native plugins, so the rest of the UI does not know.
//
// Nothing persists: a reload starts again from the demo vault.
import type { VaultFiles } from "./wasmEngine";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

async function load(): Promise<(cmd: string, args: unknown) => unknown> {
  const base = import.meta.env.BASE_URL;
  const [wasm, files] = await Promise.all([
    WebAssembly.compileStreaming(fetch(`${base}synesis.wasm`)),
    fetch(`${base}demo-vault.json`).then((r) => r.json() as Promise<VaultFiles>),
  ]);
  const { call, newDisk, start } = await import("./wasmEngine");
  const engine = await start(wasm, newDisk(files));
  return (cmd, args) => call(engine, cmd, args);
}

if (import.meta.env.MODE === "web" && !("__TAURI_INTERNALS__" in window)) {
  const engine = load();
  engine.catch((e) => console.error("[webengine] failed to load", e));
  let counter = 0;
  const w = window as unknown as Record<string, unknown>;
  w.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback(cb: (...a: unknown[]) => void) {
      const id = ++counter;
      w[`_${id}`] = cb;
      return id;
    },
    async invoke(cmd: string, args: Record<string, unknown> = {}) {
      if (cmd.startsWith("plugin:")) return null;
      return (await engine)(cmd, args);
    },
  };
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}
