import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiProvider } from "../../src/core/ai.ts";
import type { AcLib } from "../../src/core/autoconsent-bg.ts";
import { startBackground } from "../../src/core/background-app.ts";
import type { LogEntry } from "../../src/core/log.ts";
import type { AcMessage } from "../../src/core/messages.ts";
import { chooseEntry, type PageEntry } from "../../src/core/page-status.ts";
import { DEFAULT_SETTINGS, saveSettings } from "../../src/core/settings.ts";
import type { Outcome } from "../../src/core/types.ts";
import { fakeBackground, fakeContent, fakePage } from "../helpers/fake-platform.ts";

const provider: AiProvider = {
  status: async () => ({ state: "available", onDevice: true }),
  warmUp: async () => {},
  isConsentDialog: async () => ({ kind: "error", error: "unused", meta: META }),
  labelControls: async () => ({ kind: "error", error: "unused", meta: META }),
  corroborate: async () => ({ kind: "error", error: "unused", meta: META }),
};
const META = { ms: 0, cold: false, onDevice: true };
const acLib: AcLib = { filterRules: async (url) => ({ rulesFor: url }) };

afterEach(() => vi.restoreAllMocks());

const PAGE = "https://www.news.example/story";

function started() {
  const bg = fakeBackground();
  const app = startBackground(bg, provider, { acLib });
  const top = fakeContent(bg, { tabId: 7, frameId: 0, documentId: "top-1", url: PAGE });
  const popup = fakePage(bg);
  return { bg, app, top, popup };
}

const entry = (
  outcome: Outcome | "working",
  over: Partial<LogEntry> = {},
): Omit<LogEntry, "id"> => ({
  at: Date.now(),
  site: "news.example",
  url: PAGE,
  path: "heuristic",
  clicked: [],
  toggles: [],
  t: { found: 1, decided: 2 },
  modelCalls: [],
  outcome,
  notes: [],
  ...over,
});

const shown = (id: string, outcome: Outcome | "working"): PageEntry => ({
  id,
  path: "heuristic",
  outcome,
  clicked: [],
  t: {},
});

describe("a tab's page status", () => {
  it("is told only to Bouncer's own pages, never to a web page", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    const other = fakeContent(bg, { tabId: 8, frameId: 0, documentId: "x", url: PAGE });
    expect(await other.send({ type: "pageStatus", tabId: 7 })).toBeNull();
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-1" });
  });

  it("is null for a tab that never said hello", async () => {
    const { popup } = started();
    expect(await popup.pageStatus(99)).toBeNull();
  });

  it("starts as none_found at hello, and is reset when the tab shows a new document", async () => {
    const { top, popup } = started();
    await top.send({ type: "hello" });
    expect(await popup.pageStatus(7)).toEqual({
      documentId: "top-1",
      site: "news.example",
      state: "none_found",
    });
    await top.send({ type: "log", entry: entry("dismissed") });
    expect(await popup.pageStatus(7)).toMatchObject({ state: "handled" });

    await top.send({ type: "hello" }); // the same document again: kept
    expect(await popup.pageStatus(7)).toMatchObject({ state: "handled" });

    top.sender = { ...top.sender, documentId: "top-2" };
    await top.send({ type: "hello" });
    expect(await popup.pageStatus(7)).toEqual({
      documentId: "top-2",
      site: "news.example",
      state: "none_found",
    });
  });

  it("is off_global or off_site per the settings at hello, and unsupported with no site", async () => {
    const { bg, top, popup } = started();
    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, disabledSites: ["news.example"] });
    await top.send({ type: "hello" });
    expect(await popup.pageStatus(7)).toMatchObject({ state: "off_site" });

    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, enabled: false });
    top.sender = { ...top.sender, documentId: "top-2" };
    await top.send({ type: "hello" });
    expect(await popup.pageStatus(7)).toMatchObject({ state: "off_global" });

    const file = fakeContent(bg, { tabId: 8, documentId: "f", url: "file:///tmp/a.html" });
    await file.send({ type: "hello" });
    expect(await popup.pageStatus(8)).toMatchObject({ site: "", state: "unsupported" });
  });

  it("takes the own path's entry, follows its patches, and shows working while in flight", async () => {
    const { top, popup } = started();
    await top.send({ type: "hello" });
    const logged = await top.send({
      type: "log",
      entry: entry("working", {
        path: "ai",
        clicked: [{ id: 1, text: "Reject all", aiOnly: false }],
      }),
    });
    expect(await popup.pageStatus(7)).toMatchObject({ state: "working" });
    await top.send({
      type: "logPatch",
      id: logged?.id ?? "",
      patch: { outcome: "dismissed", t: { gone: 3 } },
    });
    expect(await popup.pageStatus(7)).toEqual({
      documentId: "top-1",
      site: "news.example",
      state: "handled",
      entry: {
        id: logged?.id,
        path: "ai",
        outcome: "dismissed",
        clicked: [{ id: 1, text: "Reject all", aiOnly: false }],
        t: { found: 1, decided: 2, gone: 3 },
      },
    });
  });

  it("takes autoconsent's success in a child frame (a CMP's iframe) as the page's", async () => {
    const { bg, app, top, popup } = started();
    const cmp = fakeContent(bg, {
      tabId: 7,
      frameId: 3,
      documentId: "cmp-1",
      url: "https://cmp.vendor.test/frame",
      tabUrl: PAGE,
    });
    const ac = (m: AcMessage) => cmp.send(m as never);
    const cmpName = "sourcepoint-frame";
    await top.send({ type: "hello" });
    await top.send({ type: "init", url: PAGE } as never);
    await ac({ type: "init", url: cmp.sender.url });
    await ac({ type: "popupFound", cmp: cmpName, url: cmp.sender.url });
    await app.autoconsent?.idle();
    expect(await popup.pageStatus(7)).toMatchObject({
      state: "working",
      entry: { path: "autoconsent", rule: cmpName, outcome: "working" },
    });
    await ac({
      type: "optOutResult",
      cmp: cmpName,
      result: true,
      scheduleSelfTest: false,
      url: "",
    });
    await ac({
      type: "autoconsentDone",
      cmp: cmpName,
      isCosmetic: false,
      url: "",
      duration: 1,
      totalClicks: 1,
    });
    await app.autoconsent?.idle();
    expect(await popup.pageStatus(7)).toMatchObject({
      documentId: "top-1",
      state: "handled",
      entry: { path: "autoconsent", rule: cmpName, outcome: "dismissed_unverified" },
    });
  });

  it("follows autoconsent's opt-out even when the decision log can't be written", async () => {
    const { bg, app, top, popup } = started();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(app.log, "add").mockRejectedValue(new Error("disk"));
    const ac = (m: AcMessage) => top.send(m as never);
    await top.send({ type: "hello" });
    await ac({ type: "init", url: PAGE });
    await ac({ type: "popupFound", cmp: "onetrust", url: PAGE });
    await ac({
      type: "optOutResult",
      cmp: "onetrust",
      result: true,
      scheduleSelfTest: false,
      url: "",
    });
    await ac({
      type: "autoconsentDone",
      cmp: "onetrust",
      isCosmetic: false,
      url: "",
      duration: 1,
      totalClicks: 1,
    });
    await app.autoconsent?.idle();
    expect(bg.badgeCalls.at(-1)?.badge).not.toBeNull();
    expect(await popup.pageStatus(7)).toMatchObject({
      state: "handled",
      entry: { path: "autoconsent", rule: "onetrust", outcome: "dismissed_unverified" },
    });
  });

  it("answers hello before its record is reset, and a log right after lands on the new page", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    await top.send({ type: "log", entry: entry("dismissed") });
    // The reset of the page's record is slow to store; the reply doesn't wait for it.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const set = bg.session.set.bind(bg.session);
    vi.spyOn(bg.session, "set").mockImplementation(async (k, v) => {
      if (k === "page:7") await held;
      return set(k, v);
    });
    top.sender = { ...top.sender, documentId: "top-2" };
    expect(await top.send({ type: "hello" })).toMatchObject({ enabled: true });
    const logged = top.send({ type: "log", entry: entry("dismissed") });
    release();
    await logged;
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-2", state: "handled" });
  });

  it("ignores a decision for a page the tab no longer shows", async () => {
    const { top, popup } = started();
    await top.send({ type: "hello" });
    const old = { ...top.sender };
    top.sender = { ...top.sender, documentId: "top-2" };
    await top.send({ type: "hello" });
    top.sender = old;
    await top.send({ type: "log", entry: entry("dismissed") });
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-2", state: "none_found" });
  });

  it("is deleted when the tab closes, and later decisions don't bring it back", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    bg.removeTab(7);
    await top.send({ type: "log", entry: entry("dismissed") });
    expect(await popup.pageStatus(7)).toBeNull();
    expect(await bg.session.get("page:7")).toBeUndefined();
  });
});

describe("a tab's page status across a top-frame commit", () => {
  it("is deleted when the tab commits another document, one that may never say hello", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    await top.send({ type: "log", entry: entry("dismissed") });
    bg.navigate(7, "chrome-page"); // a chrome:// page, the Web Store, or a back/forward restore
    expect(await popup.pageStatus(7)).toBeNull();
  });

  it("stays when the commit is for the document on record", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    await top.send({ type: "log", entry: entry("dismissed") });
    bg.navigate(7, "top-1");
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-1", state: "handled" });
  });

  it("keeps a new page's record whichever of its hello and its commit comes first", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    top.sender = { ...top.sender, documentId: "top-2" };
    await top.send({ type: "hello" }); // the hello before its commit
    bg.navigate(7, "top-2");
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-2", state: "none_found" });

    bg.navigate(7, "top-3"); // the commit before its hello
    top.sender = { ...top.sender, documentId: "top-3" };
    await top.send({ type: "hello" });
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-3", state: "none_found" });
  });

  it("is kept through a prerender, whose commit isn't the tab's (the platform passes none)", async () => {
    const { bg, top, popup } = started();
    await top.send({ type: "hello" });
    // A prerender's own hello comes from frame ≠ 0, and its commit never reaches onTopNavigated.
    const pre = fakeContent(bg, {
      tabId: 7,
      frameId: 4,
      documentId: "pre",
      documentLifecycle: "prerender",
      url: "https://www.news.example/next",
    });
    await pre.send({ type: "hello" });
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "top-1" });
    // Shown: frame 0, and its hello starts the record whether or not a commit comes too.
    pre.sender = { ...pre.sender, frameId: 0, documentLifecycle: "active" };
    await pre.send({ type: "hello" });
    bg.navigate(7, "pre");
    expect(await popup.pageStatus(7)).toMatchObject({ documentId: "pre", state: "none_found" });
  });
});

describe("chooseEntry", () => {
  const next = (id: string, outcome: Outcome | "working") =>
    ({ ...entry(outcome), id }) as LogEntry;

  it("lets a dismissed entry beat a non-dismissed one, whichever came first", () => {
    expect(chooseEntry(shown("a", "dismissed"), next("b", "failed"))?.id).toBe("a");
    expect(chooseEntry(shown("a", "failed"), next("b", "dismissed_close"))?.id).toBe("b");
  });

  it("gives ties to the latest", () => {
    expect(chooseEntry(shown("a", "dismissed"), next("b", "dismissed_late"))?.id).toBe("b");
    expect(chooseEntry(shown("a", "unsure"), next("b", "failed"))?.id).toBe("b");
    expect(chooseEntry(shown("a", "working"), next("b", "deferred"))?.id).toBe("b");
  });

  it("never lets not_consent win, and drops the shown entry when patched to it", () => {
    expect(chooseEntry(undefined, next("a", "not_consent"))).toBeUndefined();
    expect(chooseEntry(shown("a", "failed"), next("b", "not_consent"))?.id).toBe("a");
    expect(chooseEntry(shown("a", "working"), next("a", "not_consent"))).toBeUndefined();
  });

  it("ends autoconsent's deferred entry, never patched, at any later one", () => {
    expect(chooseEntry(shown("a", "deferred"), next("b", "not_consent"))).toBeUndefined();
    expect(chooseEntry(shown("a", "deferred"), next("b", "failed"))?.id).toBe("b");
  });

  it("never lets a deferral replace a settled entry", () => {
    for (const outcome of ["failed", "unsure", "no_option"] as const) {
      expect(chooseEntry(shown("a", outcome), next("b", "deferred"))?.id).toBe("a");
    }
  });

  it("shows autoconsent's failure, not the own path's later deferral, as handled", async () => {
    const { app, top, popup } = started();
    await top.send({ type: "hello" });
    await app.pages.decided(7, "top-1", {
      ...shown("ac-1", "failed"),
      path: "autoconsent",
      reason: "opt_out_unfinished",
    });
    await top.send({
      type: "log",
      entry: entry("deferred", { path: "deferred", reason: "autoconsent_detected" }),
    });
    expect(await popup.pageStatus(7)).toMatchObject({
      state: "handled",
      entry: { id: "ac-1", outcome: "failed", reason: "opt_out_unfinished" },
    });
  });

  it("follows a patch of the shown entry, even away from dismissed", () => {
    expect(chooseEntry(shown("a", "dismissed"), next("a", "failed"))?.outcome).toBe("failed");
  });

  it("returns to none_found when autoconsent deferred and the own path found no banner", async () => {
    const { app, top, popup } = started();
    await top.send({ type: "hello" });
    await app.pages.decided(7, "top-1", shown("ac-1", "deferred"));
    expect(await popup.pageStatus(7)).toMatchObject({ state: "working" });
    await top.send({ type: "log", entry: entry("not_consent") });
    expect(await popup.pageStatus(7)).toEqual({
      documentId: "top-1",
      site: "news.example",
      state: "none_found",
    });
  });

  it("returns to none_found when the shown entry turns out not to be a banner", async () => {
    const { top, popup } = started();
    await top.send({ type: "hello" });
    const logged = await top.send({ type: "log", entry: entry("working") });
    await top.send({ type: "logPatch", id: logged?.id ?? "", patch: { outcome: "not_consent" } });
    expect(await popup.pageStatus(7)).toEqual({
      documentId: "top-1",
      site: "news.example",
      state: "none_found",
    });
  });
});
