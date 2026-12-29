import { defineConfig } from "cypress";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isTestVault, makeTestVault, testVaultRoot } from "./scripts/test-vaults.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));

// End-to-end tests drive the UI served by Vite (`npm run tauri dev` must be
// running: it serves http://localhost:1420 and the engine over the debug HTTP
// bridge on 127.0.0.1:4321). Every spec works on a fresh copy of
// examples/demo-vault in the temp directory; the vault that was open before
// the run is reopened afterwards (see cypress/support/e2e.ts).
const BRIDGE = "http://127.0.0.1:4321";

/** Tauri's `app_data_dir()` for this app: where per-vault indexes live. */
function appDataDir(): string {
  const id = "tech.grimfeld.synesis";
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), id);
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", id);
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), id);
}

/**
 * The index and history the app keeps for a vault opened at `path`
 * (`engine::vault::local_dir_for`: the first 8 bytes of the path's SHA-256).
 * Opening a seeded copy makes one, so removing the copy removes it too.
 */
function localDirFor(path: string): string {
  return join(appDataDir(), "vaults", createHash("sha256").update(path, "utf8").digest("hex").slice(0, 16));
}

export default defineConfig({
  e2e: {
    baseUrl: "http://localhost:1420",
    specPattern: "cypress/e2e/**/*.cy.ts",
    supportFile: "cypress/support/e2e.ts",
    viewportWidth: 1400,
    viewportHeight: 900,
    video: false,
    screenshotOnRunFailure: true,
    defaultCommandTimeout: 8000,
    expose: { bridge: BRIDGE },
    setupNodeEvents(on) {
      // The nightly run (scripts/e2e-night.mjs) judges a spec from this file,
      // so a run that never got here counts as a failure.
      const resultFile = process.env.E2E_RESULT;
      if (resultFile) {
        on("after:spec", (_spec, results) => {
          const tests = (results?.tests ?? []).map((t) => ({
            title: t.title.join(" › "),
            state: t.state,
            error: t.displayError ?? "",
          }));
          writeFileSync(resultFile, JSON.stringify({ tests, ms: results?.stats?.duration ?? 0, error: results?.error ?? "" }));
        });
      }
      on("task", {
        /**
         * Copy the demo vault to a marked temp folder (scripts/test-vaults.mjs)
         * and return its absolute path. Without `vault.json`, which the demo
         * vault has once a developer opened it: copies would share its id, and
         * the app lists one Vault per id, so the clean-up would miss the rest.
         */
        "vault:seed"(): string {
          const dir = makeTestVault();
          cpSync(join(ROOT, "examples", "demo-vault"), dir, {
            recursive: true,
            filter: (src) =>
              !/[\\/]\.bible-study[\\/](sync([\\/]|$)|vault\.json$)/.test(src) &&
              !/[\\/]Scripture([\\/]|$)/.test(src),
          });
          return dir;
        },
        /**
         * Which of `paths` are test copies made by `vault:seed` (or lie inside
         * one), deepest first, so a Vault made inside a copy is removed before
         * the copy that marks it.
         */
        "vault:testVaults"(paths: string[]): string[] {
          return paths.filter((p) => isTestVault(p)).sort((a, b) => b.length - a.length);
        },
        /**
         * Remove a seeded copy (or a Vault inside one) and the index the app
         * built for it. Only test copies (`isTestVault`), so a real vault is
         * never touched, whatever its name. The vault must be closed first
         * (another one opened, or close_vault).
         */
        "vault:remove"(dir: string): null {
          if (!isTestVault(dir)) return null;
          const gone = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
          if (existsSync(dir)) rmSync(dir, gone);
          rmSync(localDirFor(dir), gone);
          return null;
        },
        /**
         * Write a file, creating its parents. Used to plant a device folder in
         * a seeded vault's `sync/`, the way a retired Device leaves one behind.
         * Confined to the temp copies, so a spec cannot touch a real vault.
         */
        "file:write"({ path, text }: { path: string; text: string }): null {
          if (!testVaultRoot(path)) throw new Error(`refusing to write outside a seeded vault: ${path}`);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, text);
          return null;
        },
        /**
         * Delete a file, as a sync from another Device would. Confined like
         * `file:write`.
         */
        "file:remove"(path: string): null {
          if (!testVaultRoot(path)) throw new Error(`refusing to delete outside a seeded vault: ${path}`);
          rmSync(path, { force: true });
          return null;
        },
        /** Make a folder, as one made in Finder would be. Confined like `file:write`. */
        "dir:make"(path: string): null {
          if (!testVaultRoot(path)) throw new Error(`refusing to write outside a seeded vault: ${path}`);
          mkdirSync(path, { recursive: true });
          return null;
        },
        "file:read"(path: string): string | null {
          return existsSync(path) ? readFileSync(path, "utf8") : null;
        },
        "file:exists"(path: string): boolean {
          return existsSync(path);
        },
      });
    },
  },
});
