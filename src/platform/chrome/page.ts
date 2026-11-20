import type { PagePlatform } from "../../core/platform.ts";
import { chromeKV, openExtensionPage, sendToBackground } from "./shared.ts";

/** What an extension page (settings, onboarding, the popup) uses of `chrome.*`. */
export function chromePage(): PagePlatform {
  return {
    local: chromeKV(chrome.storage.local),
    send: sendToBackground,
    openPage: openExtensionPage,
    async pageStatus(tabId) {
      return (await sendToBackground({ type: "pageStatus", tabId })) ?? null;
    },
    // Host permissions on <all_urls> are what let the tab's url through; no `tabs` permission.
    async tab(tabId) {
      const tab =
        tabId === undefined
          ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
          : await chrome.tabs.get(tabId);
      return tab?.id === undefined ? null : { id: tab.id, url: tab.url ?? "" };
    },
  };
}
