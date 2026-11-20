export type BuildManifestOptions = { version: string };

export function buildManifest(
  _target: "chrome",
  opts: BuildManifestOptions,
): chrome.runtime.ManifestV3 {
  return {
    manifest_version: 3,
    name: "Bouncer",
    version: opts.version,
    description: "Refuses cookie consent banners.",
    minimum_chrome_version: "138",
    permissions: ["storage", "scripting", "webNavigation"],
    host_permissions: ["<all_urls>"],
    background: { service_worker: "background.js", type: "module" },
    icons: {
      16: "icons/icon-16.png",
      32: "icons/icon-32.png",
      48: "icons/icon-48.png",
      128: "icons/icon-128.png",
    },
    action: {
      default_title: "Bouncer",
      default_popup: "popup.html",
      default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" },
    },
    content_scripts: [
      {
        matches: ["<all_urls>"],
        js: ["vendor/autoconsent/content.bundle.js"],
        all_frames: true,
        match_origin_as_fallback: true,
        run_at: "document_start",
      },
      {
        matches: ["<all_urls>"],
        js: ["content.js"],
        all_frames: true,
        match_origin_as_fallback: true,
        run_at: "document_start",
      },
    ],
  };
}
