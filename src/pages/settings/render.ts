import { createDownloader, type Downloader } from "../../ai/compose.ts";
import { LearnedRules } from "../../core/learned.ts";
import { DecisionLog } from "../../core/log.ts";
import type { PagePlatform } from "../../core/platform.ts";
import { siteFromInput } from "../../core/settings.ts";
import { changer } from "../changer.ts";
import { errorText, h } from "../dom.ts";
import { mountModel } from "../model.ts";
import { retentionWording } from "../wording.ts";
import { mountBehaviour, mountEnabled, mountKeepWarm } from "./controls.ts";
import { mountLog } from "./log-table.ts";
import { mountRules } from "./rules.ts";
import { mountSites } from "./sites.ts";

export interface SettingsOptions {
  /** The hostname the page was opened for (`?site=`): the active tab's. Nothing when none. */
  site?: string;
  /** Downloads the model. Injected by tests; the Chrome build's by default. */
  download?: Downloader;
}

/** A section: its small label above a card. */
function section(title: string, card: HTMLElement): HTMLElement {
  return h("section", {}, h("h2", {}, title), card);
}

/** Runs one section's mount; if it fails, the section says so and the rest of the page renders. */
async function guarded(box: HTMLElement, mount: () => Promise<void>): Promise<void> {
  try {
    await mount();
  } catch (e) {
    box.replaceChildren(
      h("p", { class: "failed" }, `Bouncer couldn't load this: ${errorText(e)}. Reload this page.`),
    );
  }
}

/**
 * The settings page: the global switch, what to do with banners that can't simply be refused,
 * the ignored sites, the model, the learned rules, and the decision log.
 */
export async function renderSettings(
  root: HTMLElement,
  p: PagePlatform,
  opts: SettingsOptions = {},
): Promise<void> {
  const saveError = h("p", { class: "failed card", role: "status" });
  const change = changer(p.local, (e) => {
    saveError.textContent = `Couldn't save: ${errorText(e)}`;
  });
  // Only the background names this page's site, but a hand-typed query is refused all the same.
  const site = siteFromInput(opts.site ?? "");

  const enabled = h("div", { class: "enabled" });
  const behaviour = h("div", { class: "card" });
  const sites = h("div", { class: "card sites" });
  const model = h("div", { class: "model" });
  const keepWarm = h("div", { class: "item" });
  const rules = h("div", { class: "card" });
  const log = h("div", { class: "card" });

  root.replaceChildren(
    h(
      "header",
      { class: "hdr" },
      h("img", { class: "logo", src: "icon.svg", alt: "", width: "32", height: "32" }),
      h("h1", {}, "Bouncer"),
      enabled,
    ),
    saveError,
    section("When a banner…", behaviour),
    section("Ignored sites", sites),
    section(
      "On-device model",
      h(
        "div",
        { class: "card" },
        h("div", { class: "item" }, h("div", { class: "t" }, "Status"), model),
        keepWarm,
      ),
    ),
    section("Learned rules", rules),
    section(`Activity, last ${retentionWording()}`, log),
  );
  await Promise.all([
    guarded(enabled, () => mountEnabled(enabled, p.local, change)),
    guarded(behaviour, () => mountBehaviour(behaviour, p.local, change)),
    guarded(sites, () => mountSites(sites, p.local, change, site)),
    guarded(model, () => mountModel(model, p, opts.download ?? createDownloader())),
    guarded(keepWarm, () => mountKeepWarm(keepWarm, p.local, change)),
    guarded(rules, () => mountRules(rules, new LearnedRules(p.local))),
    guarded(log, () => mountLog(log, new DecisionLog(p.local))),
  ]);
}
