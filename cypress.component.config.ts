import { defineConfig } from "cypress";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { drawMaps, writeResults } from "./scripts/cypress-results.mjs";

// Component tests (`npm run test:component`): one screen, dialog or component
// of the app in a real browser, with the engine inside the page's own test
// (cypress/support/engine.ts). No Tauri app, no dev bridge and no files, so
// they also run on a pull request (.github/workflows/components.yml). They
// open the build in `target/component`, which this config serves.
export default defineConfig({
  e2e: {
    specPattern: "cypress/component/**/*.cy.ts",
    supportFile: "cypress/support/component.ts",
    screenshotsFolder: "cypress/screenshots/component",
    viewportWidth: 1400,
    viewportHeight: 900,
    video: false,
    screenshotOnRunFailure: true,
    defaultCommandTimeout: 8000,
    // A run that is judged (E2E_RESULT) must draw the Map; see `needWebGL2`.
    expose: { needsWebGL2: Boolean(process.env.E2E_RESULT) },
    async setupNodeEvents(on, config) {
      writeResults(on);
      drawMaps(on);
      const server = await preview({
        configFile: false,
        root: fileURLToPath(new URL(".", import.meta.url)),
        build: { outDir: "target/component" },
        // Any free port, so several runs can go at once.
        preview: { host: "127.0.0.1", port: 0 },
        logLevel: "warn",
      });
      const address = server.httpServer.address();
      if (!address || typeof address === "string") throw new Error("the component build has no port");
      return { ...config, baseUrl: `http://127.0.0.1:${address.port}` };
    },
  },
});
