export const manifest = {
  manifest_version: 3,
  name: "Typoly",
  description: "Playfully adds realistic-looking typos to webpages and offers opt-in writing suggestions.",
  version: "2.0.0",
  minimum_chrome_version: "95",
  permissions: ["storage"],
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'self'",
  },
  content_scripts: [{
    matches: ["http://*/*", "https://*/*"],
    js: ["content.js"],
    run_at: "document_idle",
  }],
  background: {
    service_worker: "background.js",
  },
  web_accessible_resources: [{
    resources: ["assets/corpus.json.gz", "assets/editor.css"],
    matches: ["http://*/*", "https://*/*"],
    use_dynamic_url: true,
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
