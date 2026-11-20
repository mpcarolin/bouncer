import type { AiStatus } from "../../core/ai.ts";
import type { PageEntry, PageStatus } from "../../core/page-status.ts";
import type { PagePlatform } from "../../core/platform.ts";
import { loadSettings, type Settings, sameSite, siteOf } from "../../core/settings.ts";
import { changer } from "../changer.ts";
import { errorText, h } from "../dom.ts";
import { readStatus } from "../model.ts";
import { enabledControl } from "../on-off.ts";
import { methodWording, resultWording } from "../wording.ts";

export interface PopupOptions {
  /** The tab to report on (`?tab=`, for the e2e tests); the current window's active tab if none. */
  tabId?: number;
  /** Closes the popup, once the settings page has opened. `window.close` by default. */
  close?: () => void;
}

/** The site of an http(s) page, as the settings name sites; "" for any other page. */
function webSite(url: string): string {
  return /^https?:\/\//i.test(url) ? siteOf(url) : "";
}

/** What the model note says, when the model isn't ready: only known banners are refused. */
function modelNote(ai: AiStatus | undefined): string | undefined {
  switch (ai?.state) {
    case "downloading":
      return "On-device model is still downloading. Until it's ready, only known banners are refused.";
    case "downloadable":
      return "On-device model isn't downloaded. Until it is, only known banners are refused. Download it in Settings.";
    case "unavailable":
      return "This device can't run the on-device model; only known banners are refused.";
    default:
      return undefined;
  }
}

/** How long a decision took, from finding the banner to its going (or the decision). */
function took(t: PageEntry["t"]): string | undefined {
  const end = t.gone ?? t.decided;
  if (t.found === undefined || end === undefined || end < t.found) return undefined;
  const ms = end - t.found;
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** One row: a label on the left, its value on the right. */
function line(label: string, value: string, cls?: string): HTMLElement {
  return h(
    "div",
    { class: "line" },
    h("span", {}, label),
    h("span", cls ? { class: cls } : {}, value),
  );
}

/** The rows for what Bouncer did on this page load. */
function rows(status: PageStatus | null, url: string): HTMLElement[] {
  if (!status) {
    const why = webSite(url)
      ? "Reload the page to let Bouncer check it"
      : "Bouncer can't run on this page";
    return [h("p", { class: "msg" }, why)];
  }
  switch (status.state) {
    case "unsupported":
      return [h("p", { class: "msg" }, "Bouncer can't run on this page")];
    case "off_site":
    case "off_global":
      return [line("Cookie banner", "Not checked")];
    case "none_found":
      return [line("Cookie banner", "None found")];
    case "working":
      return [line("Cookie banner", "Working…")];
    case "handled": {
      const e = status.entry;
      if (!e) return [line("Cookie banner", "Found")];
      const result = resultWording(e.outcome);
      const out = [
        line("Cookie banner", "Found"),
        line("Result", result.text, `result${result.tone ? ` ${result.tone}` : ""}`),
        line("Method", methodWording(e)),
      ];
      const clicked = e.clicked[0]?.text;
      if (clicked) out.push(line("Clicked", `"${clicked}"`, "clicked"));
      const time = took(e.t);
      if (time) out.push(line("Time", time));
      return out;
    }
  }
}

/**
 * The toolbar popup: the site button (this tab's site on or off) and the global On | Off, then
 * what Bouncer did on this page load, a note when the model isn't ready, and a link to the
 * settings. A toggle saves at once and re-renders from storage; the page itself keeps what it
 * read at load, so the popup then says to reload it.
 */
export async function renderPopup(
  root: HTMLElement,
  p: PagePlatform,
  opts: PopupOptions = {},
): Promise<void> {
  const tab = await p.tab(opts.tabId).catch(() => null);
  const url = tab?.url ?? "";
  const site = webSite(url);
  const [record, ai] = await Promise.all([
    tab ? p.pageStatus(tab.id).catch(() => null) : null,
    readStatus(p),
  ]);
  // A record for another site is an earlier page's, whatever kept it: none for this one.
  const status = record && record.site === site ? record : null;
  const close = opts.close ?? (() => window.close());

  const failure = h("p", { class: "failed", role: "status" });
  const change = changer(p.local, (e) => {
    failure.textContent = `Couldn't save: ${errorText(e)}`;
  });
  let toggled = false;
  const after = () => {
    toggled = true;
    void draw();
  };

  const openSettings = (event: Event) => {
    event.preventDefault();
    p.openPage("settings", site ? { site } : undefined).then(close, (e: unknown) => {
      failure.textContent = `Couldn't open the settings: ${errorText(e)}`;
    });
  };
  const settingsLink = (text: string) => {
    const link = h("a", { href: `settings.html${site ? `?site=${site}` : ""}` }, text);
    link.addEventListener("click", openSettings);
    return link;
  };

  const siteButton = (settings: Settings): HTMLElement => {
    if (!site) {
      return h("button", { type: "button", class: "site", disabled: "" }, "Not a website");
    }
    const on = !settings.disabledSites.some((d) => sameSite(d, site));
    const button = h(
      "button",
      {
        type: "button",
        class: `site ${on ? "on" : "off"}${settings.enabled ? "" : " dimmed"}`,
        "aria-pressed": String(on),
        "aria-describedby": "site-hint",
        title: on ? `Turn Bouncer off for ${site}` : `Turn Bouncer on for ${site}`,
      },
      h("span", { class: "mark", "aria-hidden": "true" }, on ? "✓" : "✕"),
      " ",
      h("span", { class: "host" }, site),
    );
    button.addEventListener("click", () => {
      button.disabled = true;
      void change((s) => {
        if (s.disabledSites.some((d) => sameSite(d, site))) {
          s.disabledSites = s.disabledSites.filter((d) => !sameSite(d, site));
        } else {
          s.disabledSites.push(site);
        }
      }).then(after);
    });
    return button;
  };

  const siteHint = (settings: Settings): string => {
    if (!settings.enabled || !site) return "";
    return settings.disabledSites.some((d) => sameSite(d, site))
      ? "Off for this site, click to turn on"
      : "Click to turn off for this site";
  };

  /** The global On | Off, described by the hint under it: it covers every site, not this one. */
  const globalControl = (enabled: boolean): HTMLElement => {
    const control = enabledControl(enabled, change, after);
    control.setAttribute("aria-describedby", "global-hint");
    return control;
  };

  async function draw(): Promise<void> {
    let settings: Settings;
    try {
      settings = await loadSettings(p.local);
    } catch (e) {
      root.replaceChildren(
        h("p", { class: "failed" }, `Bouncer couldn't load its settings: ${errorText(e)}.`),
      );
      return;
    }
    const onHere =
      settings.enabled && !!site && !settings.disabledSites.some((d) => sameSite(d, site));
    const note = modelNote(ai);
    root.classList.toggle("muted", !onHere);
    root.replaceChildren(
      h(
        "header",
        { class: "brand" },
        h("img", { class: "logo", src: "icon.svg", alt: "", width: "16", height: "16" }),
        h("h1", {}, "Bouncer"),
      ),
      h("div", { class: "top" }, siteButton(settings), globalControl(settings.enabled)),
      h(
        "div",
        { class: "hints" },
        h("span", { id: "site-hint" }, siteHint(settings)),
        h("span", { id: "global-hint" }, settings.enabled ? "All sites" : "Off on all sites"),
      ),
      h("div", { class: "rows" }, ...rows(status, url)),
      ...(toggled ? [h("p", { class: "reload", role: "status" }, "Reload the page to apply")] : []),
      failure,
      ...(note ? [h("p", { class: "note" }, note, " ", settingsLink("Settings →"))] : []),
      h("footer", {}, settingsLink("Settings →")),
    );
  }

  await draw();
}
