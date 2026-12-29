// Where the app stores list Synesis. Leave a link empty until its listing (or
// public TestFlight invitation) can be opened by anyone: the download section
// then shows iPhone and iPad as not available yet, and Android with the APK
// alone.
//
// These are the only two settings to change once a store accepts the app.

/** `https://apps.apple.com/…` or, for a public beta, `https://testflight.apple.com/join/…`. */
export const APP_STORE_OR_TESTFLIGHT_URL = "";

/** `https://play.google.com/store/apps/details?id=tech.grimfeld.synesis`. */
export const GOOGLE_PLAY_URL = "";

export type StoreId = "appStore" | "testFlight" | "googlePlay";

export interface StoreLink {
  id: StoreId;
  url: string;
}

const HOSTS: Record<string, StoreId> = {
  "apps.apple.com": "appStore",
  "testflight.apple.com": "testFlight",
  "play.google.com": "googlePlay",
};

/**
 * The store a link leads to, null when it is not set. A link to anywhere else
 * fails the build: these settings must never send a visitor to a file.
 */
export function storeLink(url: string, platform: "ios" | "android"): StoreLink | null {
  if (!url) return null;
  const { protocol, hostname } = new URL(url);
  const id = HOSTS[hostname];
  if (protocol !== "https:" || !id || (id === "googlePlay") !== (platform === "android")) {
    throw new Error(`site/src/lib/stores.ts: ${url} is not a store link for ${platform}`);
  }
  return { id, url };
}
