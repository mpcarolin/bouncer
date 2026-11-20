import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockProvider } from "../../src/ai/mock/provider.ts";
import type { AiStatus } from "../../src/core/ai.ts";
import { startBackground } from "../../src/core/background-app.ts";
import { LOG_RETENTION_MS } from "../../src/core/config.ts";
import { type LearnedRule, LearnedRules } from "../../src/core/learned.ts";
import { DecisionLog, type LogEntry } from "../../src/core/log.ts";
import type { KV } from "../../src/core/platform.ts";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "../../src/core/settings.ts";
import { renderSettings } from "../../src/pages/settings/render.ts";
import { type FakeBackground, fakeBackground, fakePage } from "../helpers/fake-platform.ts";
import { mount, unmountAll } from "../helpers/mount.ts";

/** The background's provider, reporting whatever model status the test needs. */
class StatusProvider extends MockProvider {
  constructor(private readonly reported: AiStatus) {
    super();
  }
  override async status(): Promise<AiStatus> {
    return this.reported;
  }
}

let bg: FakeBackground;
beforeEach(() => {
  bg = fakeBackground();
});
afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

async function open(opts: { status?: AiStatus; site?: string } = {}) {
  startBackground(bg, new StatusProvider(opts.status ?? { state: "available", onDevice: true }));
  const root = mount("");
  const page = fakePage(bg);
  await renderSettings(root, page, { site: opts.site, download: async () => ready });
  return { root, page };
}

const ready: AiStatus = { state: "available", onDevice: true };
const saved = () => loadSettings(bg.local);

/** The header's On | Off: whether On is pressed, and its two buttons. */
const onOff = (root: ParentNode) => {
  const group = root.querySelector<HTMLElement>('.hdr [role="group"][aria-label="Bouncer"]');
  if (!group) throw new Error("no On | Off");
  const [on, off] = [...group.querySelectorAll("button")];
  if (!on || !off) throw new Error("On | Off lacks a button");
  return { on, off, isOn: () => on.getAttribute("aria-pressed") === "true" };
};
/** The `<select>` of the "When a banner…" row titled `title`. */
const choice = (root: ParentNode, title: string) => {
  const row = [...root.querySelectorAll(".item")].find((i) =>
    i.querySelector(".t")?.textContent?.includes(title),
  );
  const found = row?.querySelector("select");
  if (!found) throw new Error(`no choice "${title}"`);
  return found;
};
const pick = (select: HTMLSelectElement, text: string) => {
  const option = [...select.options].find((o) => o.textContent === text);
  if (!option) throw new Error(`no option "${text}"`);
  select.value = option.value;
  select.dispatchEvent(new Event("change"));
};
const picked = (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent;
const keepWarm = (root: ParentNode) => {
  const found = root.querySelector<HTMLInputElement>('input[role="switch"]');
  if (!found) throw new Error("no keep-loaded switch");
  return found;
};

describe("settings page: the switches", () => {
  it("has its sections in order", async () => {
    const { root } = await open();
    expect([...root.querySelectorAll("h2")].map((h2) => h2.textContent)).toEqual([
      "When a banner…",
      "Ignored sites",
      "On-device model",
      "Learned rules",
      "Activity, last 24 hours",
    ]);
    expect(root.querySelector(".hdr h1")?.textContent).toBe("Bouncer");
    expect(root.querySelector(".hdr img")?.getAttribute("src")).toBe("icon.svg");
  });

  it("shows the stored settings", async () => {
    await saveSettings(bg.local, {
      enabled: false,
      disabledSites: [],
      closeAction: "leave",
      agreeToDismiss: true,
      onFailed: "keep_hidden",
      keepModelWarm: true,
    });
    const { root } = await open();
    expect(onOff(root).isOn()).toBe(false);
    expect(onOff(root).off.getAttribute("aria-pressed")).toBe("true");
    expect(keepWarm(root).checked).toBe(true);
    expect(picked(choice(root, "only"))).toBe("Leave it");
    expect(picked(choice(root, "no way to refuse"))).toBe("Agree to dismiss");
    expect(picked(choice(root, "Can't be dismissed"))).toBe("Keep it hidden");
  });

  it("shows the defaults when nothing is stored", async () => {
    const { root } = await open();
    expect(onOff(root).isOn()).toBe(true);
    expect(picked(choice(root, "only"))).toBe("Click Close");
    expect(picked(choice(root, "no way to refuse"))).toBe("Leave it");
    expect(picked(choice(root, "Can't be dismissed"))).toBe("Put it back");
    expect(keepWarm(root).checked).toBe(false);
  });

  it("names each control for assistive technology", async () => {
    const { root } = await open();
    for (const select of root.querySelectorAll("select")) {
      const title = document.getElementById(select.getAttribute("aria-labelledby") ?? "");
      expect(title?.textContent).not.toBe("");
    }
    const warm = keepWarm(root);
    expect(document.getElementById(warm.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(
      "Keep it loaded",
    );
  });

  it("keeping the model loaded persists, and the background keeps running while it is on", async () => {
    const { root } = await open();
    expect(root.textContent).toContain("stays in memory");
    keepWarm(root).click();
    await vi.waitFor(async () => expect((await saved()).keepModelWarm).toBe(true));
    await vi.waitFor(() => expect(bg.running).toBe(1));
    keepWarm(root).click();
    await vi.waitFor(async () => expect((await saved()).keepModelWarm).toBe(false));
    await vi.waitFor(() => expect(bg.running).toBe(0));
  });

  it("the global On | Off persists, and clicking the pressed side changes nothing", async () => {
    const { root } = await open();
    const control = onOff(root);
    control.off.click();
    expect(control.isOn()).toBe(false);
    await vi.waitFor(async () => expect((await saved()).enabled).toBe(false));
    control.on.click();
    expect(control.isOn()).toBe(true);
    await vi.waitFor(async () => expect((await saved()).enabled).toBe(true));
    control.on.click();
    expect(control.isOn()).toBe(true);
    expect((await saved()).enabled).toBe(true);
  });

  it("the Close choice persists", async () => {
    const { root } = await open();
    pick(choice(root, "only"), "Leave it");
    await vi.waitFor(async () => expect((await saved()).closeAction).toBe("leave"));
    pick(choice(root, "only"), "Click Close");
    await vi.waitFor(async () => expect((await saved()).closeAction).toBe("click"));
  });

  it("the no-option choice persists, and warns that agreeing accepts cookies", async () => {
    const { root } = await open();
    const row = choice(root, "no way to refuse").closest(".item");
    expect(row?.textContent).toContain("accepts its cookies");
    pick(choice(root, "no way to refuse"), "Agree to dismiss");
    await vi.waitFor(async () => expect((await saved()).agreeToDismiss).toBe(true));
    pick(choice(root, "no way to refuse"), "Leave it");
    await vi.waitFor(async () => expect((await saved()).agreeToDismiss).toBe(false));
  });

  it("the failed choice persists", async () => {
    const { root } = await open();
    pick(choice(root, "Can't be dismissed"), "Keep it hidden");
    await vi.waitFor(async () => expect((await saved()).onFailed).toBe("keep_hidden"));
    pick(choice(root, "Can't be dismissed"), "Put it back");
    await vi.waitFor(async () => expect((await saved()).onFailed).toBe("restore"));
  });

  it("changing one setting leaves the others as they were stored", async () => {
    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, disabledSites: ["news.example"] });
    const { root } = await open();
    pick(choice(root, "only"), "Leave it");
    await vi.waitFor(async () => expect((await saved()).closeAction).toBe("leave"));
    expect(await saved()).toEqual({
      ...DEFAULT_SETTINGS,
      disabledSites: ["news.example"],
      closeAction: "leave",
    });
  });

  it("quick successive changes all land", async () => {
    const { root } = await open();
    onOff(root).off.click();
    pick(choice(root, "only"), "Leave it");
    pick(choice(root, "Can't be dismissed"), "Keep it hidden");
    await vi.waitFor(async () =>
      expect(await saved()).toMatchObject({
        enabled: false,
        closeAction: "leave",
        onFailed: "keep_hidden",
      }),
    );
  });

  it("says so when a change can't be saved", async () => {
    startBackground(bg, new StatusProvider(ready));
    const page = fakePage(bg);
    const failing: KV = {
      get: <T>(k: string) => bg.local.get<T>(k),
      set: async () => {
        throw new Error("quota");
      },
      remove: (k) => bg.local.remove(k),
    };
    const root = mount("");
    await renderSettings(root, { ...page, local: failing }, { download: async () => ready });
    onOff(root).off.click();
    await vi.waitFor(() => expect(root.textContent).toContain("Couldn't save: quota"));
  });

  it("has no per-site checkbox: the popup holds it", async () => {
    const { root } = await open({ site: "example.com" });
    expect(root.querySelector('input[type="checkbox"]:not([role="switch"])')).toBeNull();
    expect(root.textContent).not.toContain("Disable on this site");
  });
});

const siteRows = (root: ParentNode) => [...root.querySelectorAll(".sites li")];
const siteNames = (root: ParentNode) =>
  siteRows(root).map((li) => li.querySelector(".name")?.textContent);
const addBox = (root: ParentNode) => {
  const box = root.querySelector<HTMLInputElement>(".sites .add input");
  const form = root.querySelector<HTMLFormElement>(".sites .add form");
  if (!box || !form) throw new Error("no add box");
  return {
    box,
    add: (text: string) => {
      box.value = text;
      box.dispatchEvent(new Event("input"));
      form.requestSubmit();
    },
    error: () => root.querySelector(".sites .add .error")?.textContent ?? "",
  };
};

describe("settings page: ignored sites", () => {
  it("says so when there are none", async () => {
    const { root } = await open();
    expect(siteRows(root)).toHaveLength(0);
    expect(root.querySelector(".sites")?.textContent).toContain("No ignored sites");
  });

  it("lists the stored sites as stored", async () => {
    await saveSettings(bg.local, {
      ...DEFAULT_SETTINGS,
      disabledSites: ["mybank.com", "www.intranet.example.org"],
    });
    const { root } = await open();
    expect(siteNames(root)).toEqual(["mybank.com", "www.intranet.example.org"]);
  });

  it("adds a typed site, normalised to the site the settings name", async () => {
    const { root } = await open();
    addBox(root).add("https://www.Example.com/some/path?q=1");
    await vi.waitFor(async () => expect((await saved()).disabledSites).toEqual(["example.com"]));
    await vi.waitFor(() => expect(siteNames(root)).toEqual(["example.com"]));
    addBox(root).add("  news.example  ");
    await vi.waitFor(async () =>
      expect((await saved()).disabledSites).toEqual(["example.com", "news.example"]),
    );
    await vi.waitFor(() => expect(siteNames(root)).toEqual(["example.com", "news.example"]));
    expect(addBox(root).box.value).toBe("");
  });

  it("refuses input that isn't a site, inline, and stores nothing", async () => {
    const { root } = await open();
    for (const bad of [
      "",
      "not a site",
      "javascript:alert(1)",
      "nodots",
      "user:pw@x.com",
      "-x-.com",
    ]) {
      addBox(root).add(bad);
      expect(addBox(root).error()).toContain("isn't a site");
      expect(addBox(root).box.getAttribute("aria-invalid")).toBe("true");
    }
    expect((await saved()).disabledSites).toEqual([]);
    expect(siteRows(root)).toHaveLength(0);
  });

  it("refuses a site already listed, even when stored or typed with www.", async () => {
    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, disabledSites: ["www.example.com"] });
    const { root } = await open();
    addBox(root).add("https://example.com/");
    expect(addBox(root).error()).toContain("example.com is already ignored");
    expect((await saved()).disabledSites).toEqual(["www.example.com"]);
  });

  it("clears the error once the input changes", async () => {
    const { root } = await open();
    addBox(root).add("nope");
    expect(addBox(root).error()).not.toBe("");
    addBox(root).box.value = "nope.example";
    addBox(root).box.dispatchEvent(new Event("input"));
    expect(addBox(root).error()).toBe("");
    expect(addBox(root).box.hasAttribute("aria-invalid")).toBe(false);
  });

  it("removes a site, leaving the others", async () => {
    await saveSettings(bg.local, {
      ...DEFAULT_SETTINGS,
      disabledSites: ["a.example", "www.b.example", "c.example"],
    });
    const { root } = await open();
    const b = siteRows(root)[1]?.querySelector("button");
    expect(b?.getAttribute("aria-label")).toBe("Remove www.b.example");
    b?.click();
    await vi.waitFor(async () =>
      expect((await saved()).disabledSites).toEqual(["a.example", "c.example"]),
    );
    await vi.waitFor(() => expect(siteNames(root)).toEqual(["a.example", "c.example"]));
  });

  it("highlights the site the page was opened for, matched without www.", async () => {
    await saveSettings(bg.local, {
      ...DEFAULT_SETTINGS,
      disabledSites: ["other.example", "www.example.com"],
    });
    const { root } = await open({ site: "Example.com" });
    const current = root.querySelectorAll('.sites li[aria-current="true"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.textContent).toContain("www.example.com");
  });

  it("highlights nothing for a ?site= that isn't a hostname", async () => {
    await saveSettings(bg.local, { ...DEFAULT_SETTINGS, disabledSites: ["example.com"] });
    for (const site of ["", "example.com/../x y", "javascript:alert(1)"]) {
      const { root } = await open({ site });
      expect(root.querySelectorAll('.sites li[aria-current="true"]')).toHaveLength(0);
      unmountAll();
    }
  });
});

const rule = (site: string): LearnedRule => ({
  site,
  createdAt: Date.now(),
  banner: { controls: ["reject|reject all"] },
  stage1: {
    action: "reject",
    target: { selector: ":scope > button", text: "Reject all", label: "reject" },
  },
});

const hopRule = (site: string): LearnedRule => ({
  site,
  createdAt: Date.now(),
  banner: { controls: ["settings|cookie settings"] },
  stage1: {
    action: "settings",
    target: { selector: "#prefs", text: "Cookie settings", label: "settings" },
  },
  stage2: {
    action: "save",
    target: { selector: ":scope > button", text: "Save choices", label: "save" },
    toggles: [
      { ref: { selector: "#ana", text: "Analytics", label: "toggle-optional" }, to: false },
    ],
  },
});

const ruleItems = (root: ParentNode) => [...root.querySelectorAll(".rules li")];

describe("settings page: learned rules", () => {
  it("says so when there are none", async () => {
    const { root } = await open();
    expect(ruleItems(root)).toHaveLength(0);
    expect(root.textContent).toContain("No learned rules");
  });

  it("lists each rule with its site and what it does", async () => {
    const rules = new LearnedRules(bg.local);
    await rules.put(rule("a.example"));
    await rules.put(hopRule("b.example"));
    const { root } = await open();
    const [a, b] = ruleItems(root);
    expect(a?.querySelector(".name")?.textContent).toBe("a.example");
    expect(a?.querySelector(".what")?.textContent).toBe(' · click "Reject all"');
    expect(b?.querySelector(".name")?.textContent).toBe("b.example");
    expect(b?.querySelector(".what")?.textContent).toBe(
      ' · click "Cookie settings", 1 toggle, click "Save choices"',
    );
    expect(a?.querySelector("button")?.getAttribute("aria-label")).toBe(
      "Forget the rule for a.example",
    );
  });

  it("deleting a rule removes it, and leaves the other sites' rules and the index alone", async () => {
    const rules = new LearnedRules(bg.local);
    for (const site of ["a.example", "b.example", "c.example"]) await rules.put(rule(site));
    const { root } = await open();

    const b = ruleItems(root).find((li) => li.textContent?.includes("b.example"));
    (b?.querySelector("button") as HTMLButtonElement).click();

    await vi.waitFor(() => expect(ruleItems(root)).toHaveLength(2));
    expect(ruleItems(root).some((li) => li.textContent?.includes("b.example"))).toBe(false);
    expect((await rules.list()).map((r) => r.site)).toEqual(["a.example", "c.example"]);
    expect(await rules.get("b.example")).toBeUndefined();
    expect(await bg.local.get("learnedRuleSites")).toEqual(["a.example", "b.example", "c.example"]);
  });

  it("deleting the last rule says there are none", async () => {
    await new LearnedRules(bg.local).put(rule("a.example"));
    const { root } = await open();
    (ruleItems(root)[0]?.querySelector("button") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(root.textContent).toContain("No learned rules"));
  });

  it("says so when forgetting fails, and keeps the rule's button usable", async () => {
    await new LearnedRules(bg.local).put(rule("a.example"));
    vi.spyOn(LearnedRules.prototype, "removeRuleOnly").mockRejectedValue(new Error("disk"));
    const { root } = await open();
    const forget = ruleItems(root)[0]?.querySelector("button") as HTMLButtonElement;
    forget.click();
    await vi.waitFor(() =>
      expect(root.textContent).toContain("Couldn't forget the rule for a.example: disk"),
    );
    expect(forget.disabled).toBe(false);
    expect(ruleItems(root)).toHaveLength(1);
  });
});

const NOW = Date.now();

const logEntry = (over: Partial<Omit<LogEntry, "id">> = {}): Omit<LogEntry, "id"> => ({
  at: NOW - 1000,
  site: "example.com",
  url: "https://example.com/",
  path: "ai",
  clicked: [],
  toggles: [],
  t: {},
  modelCalls: [],
  outcome: "dismissed",
  notes: [],
  ...over,
});

async function logged(...entries: Omit<LogEntry, "id">[]) {
  const log = new DecisionLog(bg.local);
  for (const e of entries) await log.add(e);
  return log;
}

const headers = (root: ParentNode) =>
  [...root.querySelectorAll(".log thead th")].map((th) => th.textContent);
const rows = (root: ParentNode) => [...root.querySelectorAll(".log tbody tr")];
const cell = (root: ParentNode, row: Element, column: string) => {
  const found = row.children[headers(root).indexOf(column)];
  if (!found) throw new Error(`no column "${column}"`);
  return found;
};
const parts = (el: Element) => [...el.children].map((c) => c.textContent);

describe("settings page: the decision log", () => {
  it("says so when there are no decisions", async () => {
    const { root } = await open();
    expect(rows(root)).toHaveLength(0);
    expect(root.textContent).toContain("No decisions");
  });

  it("has a column for everything the spec lists, and the labels", async () => {
    await logged(logEntry());
    const { root } = await open();
    expect(headers(root)).toEqual([
      "Site",
      "Time",
      "Path",
      "Gate",
      "Labels",
      "Clicked",
      "Toggles",
      "Timings",
      "Model calls",
      "Verification",
      "Outcome",
    ]);
  });

  it("renders no_option, unsure and the other non-clicking outcomes as distinct text", async () => {
    const outcomes = ["no_option", "unsure", "not_consent", "failed", "working"] as const;
    await logged(...outcomes.map((outcome, i) => logEntry({ outcome, at: NOW - 10_000 + i })));
    const { root } = await open();
    const shown = rows(root).map((r) => cell(root, r, "Outcome").firstElementChild?.textContent);
    // newest first
    expect(shown).toEqual(["working", "failed", "not consent", "unsure", "no option"]);
    expect(new Set(shown).size).toBe(outcomes.length);
  });

  it("spells out the dismissed variants and a model that was unavailable", async () => {
    const outcomes = [
      "dismissed",
      "dismissed_unverified",
      "dismissed_close",
      "dismissed_agreed",
      "dismissed_late",
      "deferred",
      "model_unavailable",
    ] as const;
    await logged(...outcomes.map((outcome, i) => logEntry({ outcome, at: NOW - 10_000 + i })));
    const { root } = await open();
    expect(rows(root).map((r) => cell(root, r, "Outcome").firstElementChild?.textContent)).toEqual([
      "model unavailable",
      "deferred",
      "dismissed (late)",
      "dismissed (agreed)",
      "dismissed (close)",
      "dismissed (unverified)",
      "dismissed",
    ]);
  });

  it("shows each field of a decision", async () => {
    const found = NOW - 5000;
    await logged(
      logEntry({
        site: "news.example",
        path: "autoconsent",
        rule: "OneTrust",
        gate: "consent",
        labels: {
          1: { label: "reject", source: "rule" },
          2: { label: "accept", source: "regex", blocked: "accept_all" },
          3: { label: "settings", source: "ai", corroborated: true },
        },
        clicked: [
          { id: 1, text: "Reject all", aiOnly: false },
          { id: 4, text: "Proceed", aiOnly: true },
        ],
        toggles: [
          { text: "Analytics", to: false },
          { text: "Do not sell", to: true },
        ],
        t: { found, decided: found + 310, gone: found + 1200 },
        modelCalls: [
          { op: "isConsentDialog", ms: 9120, cold: true, result: "answer" },
          { op: "labelControls", ms: 440.4, cold: false, result: "timeout" },
        ],
        verification: "verified",
        outcome: "failed",
        reason: "model_timeout",
      }),
    );
    const { root } = await open();
    const [row] = rows(root);
    if (!row) throw new Error("no row");
    expect(cell(root, row, "Site").textContent).toBe("news.example");
    expect(cell(root, row, "Time").textContent).not.toBe("");
    expect(cell(root, row, "Path").textContent).toBe("autoconsent: OneTrust");
    expect(cell(root, row, "Gate").textContent).toBe("consent");
    expect(parts(cell(root, row, "Labels"))).toEqual([
      "#1 reject (rule)",
      "#2 accept (regex, blocked: accept_all)",
      "#3 settings (ai, corroborated)",
    ]);
    expect(parts(cell(root, row, "Clicked"))).toEqual(["Reject all (#1)", "Proceed (#4, AI-only)"]);
    expect(parts(cell(root, row, "Toggles"))).toEqual(["Analytics: off", "Do not sell: on"]);
    const timings = parts(cell(root, row, "Timings"));
    expect(timings[0]).toMatch(/^found \d{2}:\d{2}:\d{2}\.\d{3}$/);
    expect(timings.slice(1)).toEqual(["decided +310 ms", "gone +1200 ms"]);
    expect(parts(cell(root, row, "Model calls"))).toEqual([
      "isConsentDialog 9120 ms cold answer",
      "labelControls 440 ms warm timeout",
    ]);
    expect(cell(root, row, "Verification").textContent).toBe("verified");
    expect(parts(cell(root, row, "Outcome"))).toEqual(["failed", "model_timeout"]);
  });

  it("names the path of each kind of decision", async () => {
    const paths = ["heuristic", "ai", "learned", "deferred"] as const;
    await logged(...paths.map((path, i) => logEntry({ path, at: NOW - 10_000 + i })));
    const { root } = await open();
    expect(rows(root).map((r) => cell(root, r, "Path").textContent)).toEqual([
      "deferred",
      "learned rule",
      "AI",
      "heuristic",
    ]);
  });

  it("marks what a decision lacks", async () => {
    await logged(logEntry({ gate: undefined, verification: undefined }));
    const { root } = await open();
    const [row] = rows(root);
    if (!row) throw new Error("no row");
    for (const column of ["Gate", "Labels", "Clicked", "Toggles", "Model calls", "Verification"]) {
      expect(cell(root, row, column).textContent).toBe("–");
    }
    expect(cell(root, row, "Timings").textContent).toBe("–");
  });

  it("shows page text as text, never as markup", async () => {
    const hostile = `<img src=x onerror="document.title='pwned'">`;
    await logged(
      logEntry({
        site: hostile,
        clicked: [{ id: 1, text: "<b>bold</b>", aiOnly: false }],
        reason: hostile,
      }),
    );
    const { root } = await open();
    expect(root.querySelector(".log img, .log b")).toBeNull();
    const [row] = rows(root);
    if (!row) throw new Error("no row");
    expect(cell(root, row, "Site").textContent).toBe(hostile);
    expect(parts(cell(root, row, "Clicked"))).toEqual(["<b>bold</b> (#1)"]);
  });

  it("lists newest first, and leaves out what is past retention without deleting it", async () => {
    await bg.local.set("decisionLog", [
      { id: "old", ...logEntry({ site: "expired.test", at: NOW - LOG_RETENTION_MS - 60_000 }) },
      { id: "a", ...logEntry({ site: "first.test", at: NOW - 3000 }) },
      { id: "b", ...logEntry({ site: "second.test", at: NOW - 2000 }) },
    ]);
    const { root } = await open();
    expect(rows(root).map((r) => cell(root, r, "Site").textContent)).toEqual([
      "second.test",
      "first.test",
    ]);
    // Reading is not pruning: that write belongs to the background.
    expect(await bg.local.get<LogEntry[]>("decisionLog")).toHaveLength(3);
  });

  it("a decision the background logs while the page reads is not lost", async () => {
    const background = new DecisionLog(bg.local);
    await bg.local.set("decisionLog", [
      { id: "old", ...logEntry({ site: "expired.test", at: NOW - LOG_RETENTION_MS - 60_000 }) },
      { id: "a", ...logEntry({ site: "first.test" }) },
    ]);
    startBackground(bg, new StatusProvider(ready));

    // The page's read of the log is held until the background has logged a new decision.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writes: string[] = [];
    const page = fakePage(bg);
    const slow: KV = {
      async get<T>(k: string) {
        const found = await bg.local.get<T>(k);
        if (k === "decisionLog") await held;
        return found;
      },
      set: async (k, v) => {
        writes.push(k);
        await bg.local.set(k, v);
      },
      remove: (k) => bg.local.remove(k),
    };
    const root = mount("");
    const rendering = renderSettings(
      root,
      { ...page, local: slow },
      { download: async () => ready },
    );

    await background.add(logEntry({ site: "second.test" }));
    release();
    await rendering;

    expect(writes).not.toContain("decisionLog");
    expect((await bg.local.get<LogEntry[]>("decisionLog"))?.map((e) => e.site)).toEqual([
      "first.test",
      "second.test",
    ]);
  });
});

const activity = (root: ParentNode) =>
  [...root.querySelectorAll(".activity tr")].map((tr) =>
    [...tr.querySelectorAll("td")].map((td) => td.textContent),
  );

describe("settings page: activity", () => {
  it("says how far back the log goes when it is empty", async () => {
    const { root } = await open();
    expect(root.textContent).toContain("No decisions in the last 24 hours.");
    expect(root.querySelector(".activity")).toBeNull();
  });

  it("lists each decision, newest first: site, chip, result in the popup's words, time", async () => {
    await logged(
      logEntry({ site: "bbc.co.uk", path: "learned", outcome: "dismissed", at: NOW - 3000 }),
      logEntry({ site: "shop.example", path: "heuristic", outcome: "no_option", at: NOW - 2000 }),
      logEntry({ site: "nytimes.com", path: "ai", outcome: "dismissed_late", at: NOW - 1000 }),
    );
    const { root } = await open();
    const lines = activity(root);
    expect(lines.map(([site, chip, result]) => [site, chip, result])).toEqual([
      ["nytimes.com", "AI", "Refused ✓"],
      ["shop.example", "Rule", "Couldn't refuse: no way to say no"],
      ["bbc.co.uk", "Rule", "Refused ✓"],
    ]);
    for (const line of lines) expect(line[3]).toMatch(/^\d{2}:\d{2}$/);
    const chips = [...root.querySelectorAll(".activity .chip")];
    expect(chips.map((c) => c.className)).toEqual(["chip ai", "chip w", "chip"]);
    expect(chips.map((c) => c.getAttribute("title"))).toEqual([
      "On-device AI",
      "Bouncer's rules",
      "Learned rule",
    ]);
  });

  it("hides the full table until Show details, and hides it again", async () => {
    await logged(logEntry());
    const { root } = await open();
    const table = root.querySelector<HTMLElement>("#log-details");
    const toggle = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === "Show details",
    );
    if (!table || !toggle) throw new Error("no details");
    expect(table.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    expect(table.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toBe("Hide details");
    toggle.click();
    expect(table.hidden).toBe(true);
  });

  it("shows an outcome or path this build doesn't know as it is stored, in both views", async () => {
    await logged(
      logEntry({
        outcome: "from_the_future" as LogEntry["outcome"],
        path: "teleport" as LogEntry["path"],
      }),
    );
    const { root } = await open();
    expect(activity(root)[0]?.[2]).toBe("from_the_future");
    const [row] = rows(root);
    if (!row) throw new Error("no row");
    expect(cell(root, row, "Outcome").textContent).toBe("from_the_future");
    expect(cell(root, row, "Path").textContent).toBe("teleport");
    expect(root.textContent).not.toContain("undefined");
  });
});

describe("settings page: one failing section", () => {
  it("leaves the rest of the page rendered", async () => {
    startBackground(bg, new StatusProvider(ready));
    const page = fakePage(bg);
    const broken: KV = {
      async get<T>(k: string) {
        if (k === "decisionLog" || k === "learnedRuleSites") throw new Error("corrupt");
        return bg.local.get<T>(k);
      },
      set: (k, v) => bg.local.set(k, v),
      remove: (k) => bg.local.remove(k),
    };
    const root = mount("");
    await renderSettings(root, { ...page, local: broken }, { download: async () => ready });
    const failed = [...root.querySelectorAll("section .failed")].map((p) => p.textContent);
    expect(failed).toHaveLength(2);
    for (const text of failed) expect(text).toContain("couldn't load this: corrupt");
    expect(onOff(root).isOn()).toBe(true);
    expect(picked(choice(root, "only"))).toBe("Click Close");
    expect(root.querySelector(".model")?.textContent).toContain("Ready");
  });
});

describe("settings page: Export JSON", () => {
  async function exported(root: ParentNode) {
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    const button = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === "Export JSON",
    );
    if (!button) throw new Error("no Export JSON button");
    button.click();
    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    const [link] = clicked;
    if (!link) throw new Error("no download link");
    return { name: link.download, text: await (await fetch(link.href)).text() };
  }

  it("downloads the log as valid JSON of exactly what list() returns", async () => {
    const log = await logged(
      logEntry({ site: "a.test", path: "autoconsent", rule: "r" }),
      logEntry({
        site: "b.test",
        outcome: "no_option",
        clicked: [{ id: 1, text: "OK", aiOnly: false }],
        labels: { 1: { label: "acknowledge", source: "regex" } },
      }),
    );
    const { root } = await open();
    const { name, text } = await exported(root);
    expect(name).toMatch(/\.json$/);
    expect(JSON.parse(text)).toEqual(await log.list());
    expect(JSON.parse(text)).toHaveLength(2);
  });

  it("exports an empty log as an empty list", async () => {
    const { root } = await open();
    expect(JSON.parse((await exported(root)).text)).toEqual([]);
  });
});

describe("settings page: the model", () => {
  it("shows its state and whether it runs on this device", async () => {
    const { root } = await open({ status: { state: "available", onDevice: true } });
    expect(root.querySelector(".model")?.textContent).toContain("available");
    expect(root.querySelector(".model")?.textContent).toContain("Runs on this device: yes");
  });

  it("offers the download when the model is downloadable", async () => {
    const download = vi.fn(async (): Promise<AiStatus> => ready);
    startBackground(bg, new StatusProvider({ state: "downloadable", onDevice: true }));
    const root = mount("");
    await renderSettings(root, fakePage(bg), { download });
    expect(download).not.toHaveBeenCalled();
    const button = root.querySelector<HTMLButtonElement>(".model button");
    expect(button?.textContent).toContain("Download");
    button?.click();
    await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(root.querySelector(".model button")).toBeNull());
  });

  it("says plainly when the background could not answer", async () => {
    // No background is listening: the message rejects.
    const root = mount("");
    await renderSettings(root, fakePage(bg), { download: async () => ready });
    expect(root.querySelector(".model")?.textContent).toContain("couldn't read");
    expect(onOff(root).isOn()).toBe(true); // the rest of the page still renders
  });
});
