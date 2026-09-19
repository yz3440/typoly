import { LANGUAGES } from "./shared/languages.ts";

export type BrowserTarget = "chrome" | "firefox";

export function createManifest(browser: BrowserTarget = "chrome") {
  return {
    manifest_version: 3,
    name: "Typoly",
    description: "Spell check for people who prefer typos. Choose deliberate misspellings as you write, or add them to the webpages you read.",
    version: "2.1.0",
    ...(browser === "chrome" ? { minimum_chrome_version: "111" } : {
      browser_specific_settings: { gecko: {
        id: "typoly@yufengzhao.com",
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["none"] },
      } },
    }),
    permissions: ["storage"],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
    content_scripts: [{
      matches: ["https://docs.google.com/document/*"],
      js: ["google-docs-main.js"],
      run_at: "document_start",
      world: "MAIN",
    }, {
      matches: ["http://*/*", "https://*/*"],
      js: ["content.js"],
      run_at: "document_idle",
    }],
    background: browser === "chrome"
      ? { service_worker: "background.js" }
      : { scripts: ["background.js"], persistent: false },
    web_accessible_resources: [{
      resources: [...LANGUAGES.map(({ path }) => path), "assets/editor.css"],
      matches: ["http://*/*", "https://*/*"],
      ...(browser === "chrome" ? { use_dynamic_url: true } : {}),
    }],
    action: {
      default_title: "Typoly unavailable on this page",
      default_popup: "popup.html",
      default_icon: {
        "16": "action-icon-neutral-16.png",
        "24": "action-icon-neutral-24.png",
        "32": "action-icon-neutral-32.png",
      },
    },
    icons: { "16": "icon-16.png", "32": "icon-32.png", "48": "icon-48.png", "128": "icon-128.png" },
  } as const;
}
