import { defineConfig } from "cypress";
import { createServer } from "node:http";
import base from "./cypress.config";

// `npm run test:cypress-support`: load the support files in the installed
// Cypress, on the real config and one small spec, without the app. CI runs it
// so a Cypress upgrade that breaks them fails there (#132); running the suite
// itself in CI is #115. The dev bridge is stood in for by a server that knows
// the few commands the support hooks send around a spec.
export default defineConfig({
  e2e: {
    ...base.e2e,
    specPattern: "cypress/support-check/*.cy.ts",
    screenshotOnRunFailure: false,
    async setupNodeEvents(on, config) {
      await base.e2e?.setupNodeEvents?.(on, config);

      let vault: string | null = null;
      const bridge = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          const cmd = req.url?.match(/^\/invoke\/(\w+)$/)?.[1];
          if (!cmd) {
            res.setHeader("content-type", "text/html");
            res.end("<p>support check</p>");
            return;
          }
          if (cmd === "open_vault") vault = (JSON.parse(body) as { path: string }).path;
          if (cmd === "close_vault") vault = null;
          const settings = { vault_path: vault, lang: "en", vaults: [] };
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(cmd === "get_settings" ? settings : null));
        });
      });
      await new Promise<void>((ready) => bridge.listen(0, "127.0.0.1", ready));
      bridge.unref();
      const address = bridge.address();
      if (!address || typeof address === "string") throw new Error("the stand-in bridge has no port");
      const url = `http://127.0.0.1:${address.port}`;
      return { ...config, baseUrl: url, expose: { ...config.expose, bridge: url } };
    },
  },
});
