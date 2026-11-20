import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockProvider } from "../../src/ai/mock/provider.ts";
import type { AiStatus } from "../../src/core/ai.ts";
import { startBackground } from "../../src/core/background-app.ts";
import type { PageEntry, PageStatus } from "../../src/core/page-status.ts";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "../../src/core/settings.ts";
import { renderPopup } from "../../src/pages/popup/render.ts";
import { type FakeBackground, fakeBackground, fakePage } from "../helpers/fake-platform.ts";
import { mount, unmountAll } from "../helpers/mount.ts";

class StatusProvider extends MockProvider {
  constructor(private readonly reported: AiStatus) {
    super();
  }
  override async status(): Promise<AiStatus> {
    return this.reported;
  }
}

const URL_ = "https://www.news.example/story";
const TAB = 7;

let bg: FakeBackground;
beforeEach(() => {
  bg = fakeBackground();
});
afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

const entry = (over: Partial<PageEntry> = {}): PageEntry => ({
  id: "e1",
  path: "ai",
  outcome: "dismissed",
  clicked: [{ id: 1, text: "Reject all", aiOnly: false }],
  t: { found: 1000, decided: 1800, gone: 2200 },
  ...over,
});

/**
 * Opens the popup over a tab on `url` whose page record is `status` (none: no record), with the
 * model reporting `ai`.
 */
async function open(
  opts: { status?: PageStatus; url?: string; ai?: AiStatus; tab?: boolean } = {},
) {
  startBackground(bg, new StatusProvider(opts.ai ?? { state: "available", onDevice: true }));
  if (opts.status) await bg.session.set(`page:${TAB}`, opts.status);
  const root = mount("");
  const page = fakePage(bg, opts.tab === false ? null : { id: TAB, url: opts.url ?? URL_ });
  const close = vi.fn();
  await renderPopup(root, page, { close });
  return { root, page, close };
}

const status = (state: PageStatus["state"], e?: PageEntry): PageStatus => ({
  documentId: "d1",
  site: "news.example",
  state,
  ...(e ? { entry: e } : {}),
});

/** The rows as [label, value] pairs. */
const lines = (root: ParentNode) =>
  [...root.querySelectorAll(".line")].map((l) => [...l.children].map((c) => c.textContent));
const siteButton = (root: ParentNode) => {
  const b = root.querySelector<HTMLButtonElement>("button.site");
  if (!b) throw new Error("no site button");
  return b;
};
const onOff = (root: ParentNode) => {
  const group = root.querySelector<HTMLElement>('[role="group"][aria-label="Bouncer"]');
  const [on, off] = [...(group?.querySelectorAll("button") ?? [])];
  if (!on || !off) throw new Error("no On | Off");
  return { on, off };
};
const hints = (root: ParentNode) =>
  [...root.querySelectorAll(".hints span")].map((s) => s.textContent);
const saved = () => loadSettings(bg.local);

describe("popup: what happened on this page", () => {
  it("handled: found, the result, the method, what was clicked, and the time", async () => {
    const { root, page } = await open({ status: status("handled", entry()) });
    expect(page.tabCalls).toEqual([undefined]);
    expect(lines(root)).toEqual([
      ["Cookie banner", "Found"],
      ["Result", "Refused ✓"],
      ["Method", "On-device AI"],
      ["Clicked", '"Reject all"'],
      ["Time", "1.2 s"],
    ]);
    expect(root.querySelector(".result")?.classList.contains("ok")).toBe(true);
    expect(root.querySelector(".brand h1")?.textContent).toBe("Bouncer");
    expect(root.querySelector(".brand img")?.getAttribute("src")).toBe("icon.svg");
  });

  it("an unverified dismissal never reads as refused ✓; time falls back to decided, else is left out", async () => {
    const { root } = await open({
      status: status(
        "handled",
        entry({
          path: "autoconsent",
          rule: "Sourcepoint",
          outcome: "dismissed_unverified",
          clicked: [],
          t: { found: 100, decided: 550 },
        }),
      ),
    });
    expect(lines(root)).toEqual([
      ["Cookie banner", "Found"],
      ["Result", "Refused (not confirmed)"],
      ["Method", "Known banner (autoconsent: Sourcepoint)"],
      ["Time", "450 ms"],
    ]);
    expect(root.querySelector(".rows")?.textContent).not.toContain("✓");
    unmountAll();
    const { root: r2 } = await open({
      status: status("handled", entry({ outcome: "no_option", path: "heuristic", t: {} })),
    });
    expect(lines(r2).map(([k]) => k)).not.toContain("Time");
    expect(lines(r2)[1]).toEqual(["Result", "Couldn't refuse: no way to say no"]);
    expect(r2.querySelector(".result")?.classList.contains("warn")).toBe(true);
  });

  it.each([
    ["none_found", "None found"],
    ["working", "Working…"],
    ["off_site", "Not checked"],
    ["off_global", "Not checked"],
  ] as const)("%s reads %s", async (state, value) => {
    const { root } = await open({ status: status(state) });
    expect(lines(root)).toEqual([["Cookie banner", value]]);
  });

  it("takes a record for another site as an earlier page's, so as none", async () => {
    const { root } = await open({
      url: "https://shop.example/",
      status: status("handled", entry()),
    });
    expect(root.querySelector(".msg")?.textContent).toBe("Reload the page to let Bouncer check it");
    expect(lines(root)).toEqual([]);
  });

  it("no record: reload an http(s) page; anything else Bouncer can't run on", async () => {
    const { root } = await open();
    expect(root.querySelector(".msg")?.textContent).toBe("Reload the page to let Bouncer check it");
    expect(lines(root)).toEqual([]);
    unmountAll();
    const { root: r2 } = await open({ url: "chrome://extensions/" });
    expect(r2.querySelector(".msg")?.textContent).toBe("Bouncer can't run on this page");
    unmountAll();
    const { root: r3 } = await open({ url: "" });
    expect(r3.querySelector(".msg")?.textContent).toBe("Bouncer can't run on this page");
    unmountAll();
    const { root: r4 } = await open({
      url: "file:///x.html",
      status: { documentId: "d", site: "", state: "unsupported" },
    });
    expect(r4.querySelector(".msg")?.textContent).toBe("Bouncer can't run on this page");
  });
});

describe("popup: the site button and On | Off", () => {
  it("shows the site on; a click adds it to the ignore-list, and another takes it off", async () => {
    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, disabledSites: ["other.example"] });
    const { root } = await open({ status: status("handled", entry()) });
    expect(siteButton(root).textContent).toBe("✓ news.example");
    expect(siteButton(root).getAttribute("aria-pressed")).toBe("true");
    expect(hints(root)).toEqual(["Click to turn off for this site", "All sites"]);
    expect(root.querySelector(".reload")).toBeNull();

    siteButton(root).click();
    await vi.waitFor(() => expect(siteButton(root).textContent).toBe("✕ news.example"));
    expect((await saved()).disabledSites).toEqual(["other.example", "news.example"]);
    expect(siteButton(root).classList.contains("off")).toBe(true);
    expect(hints(root)).toEqual(["Off for this site, click to turn on", "All sites"]);
    expect(root.querySelector(".reload")?.textContent).toBe("Reload the page to apply");
    expect(root.classList.contains("muted")).toBe(true);
    // The page's record still says what happened at load.
    expect(lines(root)[1]).toEqual(["Result", "Refused ✓"]);

    siteButton(root).click();
    await vi.waitFor(() => expect(siteButton(root).textContent).toBe("✓ news.example"));
    expect((await saved()).disabledSites).toEqual(["other.example"]);
  });

  it("matches a listed site as the background does, with or without www.", async () => {
    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, disabledSites: ["WWW.News.example"] });
    const { root } = await open({ status: status("off_site") });
    expect(siteButton(root).textContent).toBe("✕ news.example");
    siteButton(root).click();
    await vi.waitFor(async () => expect((await saved()).disabledSites).toEqual([]));
  });

  it("On | Off writes enabled; off everywhere dims the site button, which still works", async () => {
    const { root } = await open({ status: status("none_found") });
    const group = root.querySelector(".seg");
    expect(group?.getAttribute("aria-describedby")).toBe("global-hint");
    expect(root.querySelector("#global-hint")?.textContent).toBe("All sites");
    onOff(root).off.click();
    await vi.waitFor(() => expect(hints(root)).toEqual(["", "Off on all sites"]));
    expect((await saved()).enabled).toBe(false);
    expect(onOff(root).off.getAttribute("aria-pressed")).toBe("true");
    expect(siteButton(root).classList.contains("dimmed")).toBe(true);
    expect(siteButton(root).disabled).toBe(false);
    expect(root.querySelector(".reload")?.textContent).toBe("Reload the page to apply");

    siteButton(root).click();
    await vi.waitFor(async () => expect((await saved()).disabledSites).toEqual(["news.example"]));
    onOff(root).on.click();
    await vi.waitFor(async () => expect((await saved()).enabled).toBe(true));
    expect(hints(root)).toEqual(["Off for this site, click to turn on", "All sites"]);
  });

  it("the site button is disabled on a page with no site", async () => {
    const { root } = await open({ url: "chrome://newtab/" });
    expect(siteButton(root).disabled).toBe(true);
    expect(hints(root)).toEqual(["", "All sites"]);
  });
});

describe("popup: the model note and the settings link", () => {
  const note = (root: ParentNode) => root.querySelector(".note")?.textContent ?? null;

  it("says nothing of the model when it is ready", async () => {
    const { root } = await open({ status: status("none_found") });
    expect(note(root)).toBeNull();
  });

  it.each([
    [
      "downloading",
      "On-device model is still downloading. Until it's ready, only known banners are refused.",
    ],
    [
      "downloadable",
      "On-device model isn't downloaded. Until it is, only known banners are refused. Download it in Settings.",
    ],
    ["unavailable", "This device can't run the on-device model; only known banners are refused."],
  ] as const)("%s: says only known banners are refused", async (state, text) => {
    const { root } = await open({
      status: status("handled", entry({ outcome: "no_option", path: "heuristic" })),
      ai: { state, onDevice: state !== "unavailable" },
    });
    expect(note(root)).toBe(`${text} Settings →`);
    expect(note(root)).not.toContain("%");
  });

  it("Settings → opens the settings page for this site, then closes the popup", async () => {
    const { root, page, close } = await open({ status: status("none_found") });
    const link = root.querySelector<HTMLAnchorElement>("footer a");
    expect(link?.textContent).toBe("Settings →");
    link?.click();
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(page.openedWith).toEqual([{ page: "settings", query: { site: "news.example" } }]);
  });

  it("with no site, Settings → opens the settings page with no query", async () => {
    const { root, page, close } = await open({ url: "chrome://extensions/" });
    root.querySelector<HTMLAnchorElement>("footer a")?.click();
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(page.openedWith).toEqual([{ page: "settings", query: undefined }]);
  });

  it("when the settings page can't be opened, says so and stays open", async () => {
    const { root, page, close } = await open({ status: status("none_found") });
    vi.spyOn(page, "openPage").mockRejectedValue(new Error("no tabs"));
    root.querySelector<HTMLAnchorElement>("footer a")?.click();
    await vi.waitFor(() =>
      expect(root.querySelector(".failed")?.textContent).toBe(
        "Couldn't open the settings: no tabs",
      ),
    );
    expect(close).not.toHaveBeenCalled();
  });

  it("with no tab at all, it still renders", async () => {
    const { root } = await open({ tab: false });
    expect(root.querySelector(".msg")?.textContent).toBe("Bouncer can't run on this page");
  });
});
