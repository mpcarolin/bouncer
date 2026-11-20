import { evalSnippets, filterCompactRules, type IndexedCMPRuleset } from "@duckduckgo/autoconsent";
import type { AcLib } from "../../core/autoconsent-bg.ts";
import type { BackgroundPlatform, Sender } from "../../core/platform.ts";
import { chromeKV, openExtensionPage } from "./shared.ts";

/** autoconsent's compact rules, which the build copies, unmodified, beside its content bundle. */
const RULES_PATH = "vendor/autoconsent/compact-rules.json";

/** Under the 30 s of inactivity after which Chrome stops an extension's service worker. */
const KEEP_RUNNING_MS = 20_000;

/**
 * autoconsent's library for the core. The rules are read from the extension's own package (not
 * the network) once per service-worker lifetime; a failed read is tried again by the next frame.
 */
export function chromeAcLib(): AcLib {
  let rules: Promise<IndexedCMPRuleset> | undefined;
  function load(): Promise<IndexedCMPRuleset> {
    if (!rules) {
      const read = fetch(chrome.runtime.getURL(RULES_PATH)).then(async (r) => {
        if (!r.ok) throw new Error(`could not read ${RULES_PATH}: ${r.status}`);
        return (await r.json()) as IndexedCMPRuleset;
      });
      rules = read;
      read.catch(() => {
        if (rules === read) rules = undefined;
      });
    }
    return rules;
  }
  return {
    async filterRules(url, mainFrame) {
      return filterCompactRules(await load(), { url, mainFrame });
    },
  };
}

/**
 * Chrome's sender, as Bouncer's. A sender with no tab (a popup or an offscreen document) gets
 * tabId -1, and one with no frame gets frameId -1, so it can never pass for a page's top frame
 * (frameId 0). `url` is the frame's own and `tabUrl` the tab's; each falls back to the other.
 * Chrome names the lifecycle of every document that sends; a sender with none is no prerender.
 * Only the extension's own pages have its origin: its content scripts run in web pages only.
 */
function toSender(s: chrome.runtime.MessageSender): Sender {
  return {
    tabId: s.tab?.id ?? -1,
    frameId: s.frameId ?? -1,
    documentId: s.documentId ?? "",
    documentLifecycle: s.documentLifecycle ?? "active",
    url: s.url ?? s.tab?.url ?? "",
    tabUrl: s.tab?.url ?? s.url ?? "",
    extensionPage: (s.url ?? "").startsWith(chrome.runtime.getURL("")),
  };
}

/**
 * The background's `chrome.*` calls, used directly with no polyfill. Every listener is added
 * when the method is called, so the caller must call them synchronously during the service
 * worker's first turn or Chrome won't wake the worker for the event.
 */
export function chromeBackground(): BackgroundPlatform {
  return {
    local: chromeKV(chrome.storage.local),
    session: chromeKV(chrome.storage.session),

    onMessage(h) {
      // autoconsent's content script also opens a port to the background on start (DuckDuckGo's
      // own background follows its instances with it). Nothing comes over it that Bouncer needs,
      // but it must be accepted: with no listener, Chrome fails the connect and logs an unchecked
      // runtime.lastError in every frame of every page.
      chrome.runtime.onConnect.addListener(() => {});
      chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        let reply: Promise<unknown> | undefined;
        try {
          reply = h(msg, toSender(sender));
        } catch (e) {
          console.error("bouncer: message handler threw", e);
        }
        if (reply === undefined) {
          sendResponse();
          return false;
        }
        reply.then(sendResponse, (e) => {
          console.error("bouncer: message handler rejected", e);
          sendResponse();
        });
        return true;
      });
    },

    /**
     * Rejects when the frame has no receiver (navigated away, no content script there), or, with
     * a `documentId`, when that document is not the frame's any more.
     */
    async sendToFrame(tabId, frameId, msg, documentId) {
      await chrome.tabs.sendMessage(tabId, msg, documentId ? { frameId, documentId } : { frameId });
    },

    onTabRemoved(cb) {
      chrome.tabs.onRemoved.addListener((tabId) => cb(tabId));
    },

    /**
     * A prerendered page commits in a frame tree of its own, with a frame id other than 0 and the
     * lifecycle `prerender`; both are checked. A `documentId` is in every commit from Chrome 106.
     */
    onTopNavigated(cb) {
      chrome.webNavigation.onCommitted.addListener((d) => {
        if (d.frameId !== 0 || d.tabId < 0 || d.documentLifecycle === "prerender") return;
        if (d.documentId) cb(d.tabId, d.documentId);
      });
    },

    onInstalled(cb) {
      chrome.runtime.onInstalled.addListener((details) => cb(details.reason));
    },

    onStartup(cb) {
      chrome.runtime.onStartup.addListener(() => cb());
    },

    onLocalChanged(cb) {
      chrome.storage.local.onChanged.addListener((changes) => cb(Object.keys(changes)));
    },

    /**
     * Calling an extension API resets the worker's idle timer (Chrome 110 and later, as Chrome's
     * service-worker lifecycle documents), so one cheap call per wake-up keeps it running.
     */
    keepRunning(onTick) {
      const timer = setInterval(() => {
        chrome.runtime.getPlatformInfo().catch(() => {});
        onTick();
      }, KEEP_RUNNING_MS);
      return () => clearInterval(timer);
    },

    openPage: openExtensionPage,

    /**
     * Tab-specific action values, which Chrome drops when the tab closes and (not documented, but
     * so in Chrome 156) when it navigates. The colours go first, so the text never shows on
     * Chrome's default badge colour. With no mark, the title goes back to the manifest's
     * `default_title`.
     */
    async setBadge(tabId, badge) {
      if (!badge) {
        await Promise.all([
          chrome.action.setBadgeText({ tabId, text: "" }),
          chrome.action.setTitle({ tabId, title: "Bouncer" }),
        ]);
        return;
      }
      await Promise.all([
        chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color }),
        chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" }),
        chrome.action.setBadgeText({ tabId, text: badge.text }),
        chrome.action.setTitle({ tabId, title: badge.title }),
      ]);
    },

    /**
     * autoconsent's `eval` rule steps run its own snippets, so the page's JS never chooses the
     * code. Aimed at the document, not the frame: a frame's next document never runs its last
     * one's eval.
     */
    async runInMainWorld(tabId, documentId, snippetId) {
      const snippet = (evalSnippets as Record<string, (() => unknown) | undefined>)[snippetId];
      if (!snippet) throw new Error(`unknown autoconsent eval snippet: ${snippetId}`);
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [documentId] },
        world: "MAIN",
        func: snippet,
      });
      return frame?.result;
    },
  };
}
