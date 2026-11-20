import type { AiMeta, AiProvider, AiResult } from "./ai.ts";
import { serveAi } from "./ai-remote.ts";
import { Arbiter } from "./arbiter.ts";
import { type AcLib, AutoconsentHost } from "./autoconsent-bg.ts";
import { badgeFor, markTab } from "./badge.ts";
import { ModelBudget } from "./budget.ts";
import { KeepWarm } from "./keep-warm.ts";
import { isLearnedRule, LearnedRules } from "./learned.ts";
import { DecisionLog, type LogEntry } from "./log.ts";
import { type AiRequest, isAcMessage, isToBackground, type ToBackground } from "./messages.ts";
import { initialState, PageStatuses } from "./page-status.ts";
import type { BackgroundPlatform, Sender } from "./platform.ts";
import { report } from "./report.ts";
import { enabledFor, loadSettings, SETTINGS_KEY, siteOf } from "./settings.ts";

export interface BackgroundOptions {
  /**
   * autoconsent's library, built by the browser side. Without it there is no autoconsent host,
   * and autoconsent's messages are acknowledged and ignored.
   */
  acLib?: AcLib;
}

export interface BackgroundApp {
  /** The one arbiter for this background's lifetime (its atomicity is per instance). */
  readonly arbiter: Arbiter;
  /** The one decision log for this background's lifetime (its write queue is per instance). */
  readonly log: DecisionLog;
  /** The learned rules (§2h), in local storage; one instance, as for the log. */
  readonly rules: LearnedRules;
  /** Each tab's page record, which the popup reads; one instance, as for the arbiter. */
  readonly pages: PageStatuses;
  /** autoconsent's host, over the same arbiter and log; absent without `acLib`. */
  readonly autoconsent?: AutoconsentHost;
}

const refuse = (error: string): Promise<AiResult<never>> =>
  Promise.resolve({
    kind: "error",
    error,
    meta: { ms: 0, cold: false, onDevice: true } satisfies AiMeta,
  });

/**
 * Composes the background: routes Bouncer's messages to the arbiter, the AI provider (through a
 * per-page budget), the decision log, the learned rules and the settings, routes autoconsent's to
 * its host (which shares the arbiter and the log), and registers the browser events. All
 * registration happens before this returns, with nothing awaited first, as a service worker needs.
 *
 * Per-tab state that must outlive a worker restart (the arbiter's claims, autoconsent's opt-outs)
 * lives in `p.session`. The AI budgets are kept in memory only: a restarted worker gives each page
 * a fresh budget, which is acceptable because the budget only guards against a runaway page.
 */
export function startBackground(
  p: BackgroundPlatform,
  provider: AiProvider,
  opts: BackgroundOptions = {},
): BackgroundApp {
  const arbiter = new Arbiter(p.session);
  const log = new DecisionLog(p.local);
  const rules = new LearnedRules(p.local);
  const pages = new PageStatuses(p.session);
  const autoconsent =
    opts.acLib &&
    new AutoconsentHost(p, arbiter, log, opts.acLib, () => loadSettings(p.local), undefined, pages);

  /** The budgeted provider per top document, keyed `${tabId}:${documentId}`. */
  const budgets = new Map<string, AiProvider>();
  const budgetKey = (tabId: number, documentId: string) => `${tabId}:${documentId}`;

  function budgetFor(tabId: number, documentId: string): AiProvider {
    const key = budgetKey(tabId, documentId);
    let budgeted = budgets.get(key);
    if (!budgeted) {
      budgeted = new ModelBudget().wrap(provider);
      budgets.set(key, budgeted);
    }
    return budgeted;
  }

  /** Drops the tab's budgets, except the one for `keepDocumentId` when given. */
  function dropBudgets(tabId: number, keepDocumentId?: string): void {
    const keep = keepDocumentId === undefined ? undefined : budgetKey(tabId, keepDocumentId);
    for (const key of [...budgets.keys()]) {
      if (key.startsWith(`${tabId}:`) && key !== keep) budgets.delete(key);
    }
  }

  /**
   * The site whose learned rule a sender may read and change: the page's, for its top frame.
   * Only the top frame runs Bouncer's own path; any other sender gets "".
   */
  function ruleSite(from: Sender): string {
    return from.tabId >= 0 && from.frameId === 0 ? siteOf(from.tabUrl || from.url) : "";
  }

  /**
   * Marks the sender's tab when its page's banner was dismissed, and records the decision as its
   * page's. A top frame names its page; another frame's decision is taken as the current page's.
   */
  async function marked(e: LogEntry, from: Sender): Promise<void> {
    if (from.tabId < 0) return;
    const b = badgeFor(e);
    if (b) markTab(p, from.tabId, b);
    const page = from.frameId === 0 ? from.documentId : undefined;
    await pages
      .decided(from.tabId, page, e)
      .catch((err) => report(`failed to record tab ${from.tabId}'s page status`, err));
  }

  async function hello(from: Sender) {
    const hasTab = from.tabId >= 0;
    if (hasTab && from.frameId === 0) {
      // A new page starts unmarked: the mark was the last page's.
      if (await arbiter.topDocument(from.tabId, from.documentId)) markTab(p, from.tabId, null);
      dropBudgets(from.tabId, from.documentId); // the earlier documents are gone
      // A prerendered page is shown: autoconsent's held inits there may now be answered. Not
      // awaited, as for autoconsent's own messages: a failure there is no reason to stand down.
      autoconsent
        ?.shown(from)
        .catch((e) => report(`autoconsent failed to release tab ${from.tabId}'s held inits`, e));
    }
    const settings = await loadSettings(p.local);
    // `enabledFor` includes the global switch. A sender with no tab is not a page to act on.
    // The verdict is the page's: a child frame (a CMP's iframe, about:blank) is judged by the
    // tab's site, not its own.
    const enabled = hasTab && enabledFor(settings, from.tabUrl || from.url);
    const site = ruleSite(from);
    if (hasTab && from.frameId === 0) {
      // A cosmetic record, as the badge is: not awaited, and a failure there must not stop the
      // page's work. It is queued on the tab's page-status chain before the reply goes out, so
      // the page's later `log` and `logPatch` land on this document's record.
      pages
        .page(
          from.tabId,
          from.documentId,
          site,
          initialState(settings, site, from.tabUrl || from.url),
        )
        .catch((e) => report(`failed to reset tab ${from.tabId}'s page status`, e));
    }
    return {
      enabled,
      settings,
      learnedRule: enabled && site ? await rules.get(site) : undefined,
    };
  }

  /** Stores a well-formed rule for the sender's own site only; anything else is refused. */
  async function saveRule(rule: unknown, from: Sender): Promise<{ stored: boolean }> {
    const site = ruleSite(from);
    if (!site || !isLearnedRule(rule) || rule.site !== site) return { stored: false };
    await rules.put(rule);
    return { stored: true };
  }

  /** Removes the rule of the sender's own site only. */
  async function discardRule(site: unknown, from: Sender): Promise<{ stored: boolean }> {
    if (site === "" || site !== ruleSite(from)) return { stored: false };
    await rules.remove(site);
    return { stored: true };
  }

  function claim(from: Sender) {
    // Without a tab there is no page on record, which is exactly what `stale` means.
    if (from.tabId < 0) return Promise.resolve({ granted: false, reason: "stale" as const });
    return arbiter.claimForBouncer(from.tabId, from.documentId);
  }

  function ai(msg: AiRequest, from: Sender) {
    // `status` costs nothing and holds no page content, so any sender may ask (the settings
    // page does). Model calls need a page: the budget is per top document.
    if (msg.op === "status") return serveAi(provider, msg.op, msg.args);
    if (from.tabId < 0) return refuse("no_tab");
    // Child frames don't run the AI path, and a child's documentId isn't the top document's.
    if (from.frameId !== 0) return refuse("not_top_frame");
    return serveAi(budgetFor(from.tabId, from.documentId), msg.op, msg.args);
  }

  /** Answers a Bouncer message. A failure is logged and the reply is nothing. */
  async function answer(msg: ToBackground, from: Sender): Promise<unknown> {
    try {
      switch (msg.type) {
        case "hello":
          return await hello(from);
        case "claim":
          return await claim(from);
        case "ai":
          return await ai(msg, from);
        case "log": {
          const id = await log.add(msg.entry);
          await marked({ ...msg.entry, id }, from);
          return { id };
        }
        case "logPatch": {
          const patched = await log.patch(msg.id, msg.patch);
          if (patched) await marked(patched, from);
          return undefined;
        }
        case "pageStatus":
          // The popup's question: a web page has no business reading another tab's.
          return from.extensionPage && typeof msg.tabId === "number"
            ? await pages.get(msg.tabId)
            : null;
        case "saveRule":
          return await saveRule(msg.rule, from);
        case "discardRule":
          return await discardRule(msg.site, from);
      }
    } catch (e) {
      report(`failed to handle ${msg.type}`, e);
      return undefined;
    }
  }

  p.onMessage((msg, from) => {
    if (!isToBackground(msg)) {
      // autoconsent's protocol: acknowledge at once; its replies go out through `sendToFrame`.
      if (autoconsent && isAcMessage(msg)) {
        void (async () => autoconsent.handle(msg, from))().catch((e) =>
          report(`autoconsent failed to handle ${msg.type}`, e),
        );
      }
      return undefined;
    }
    return answer(msg, from);
  });

  p.onTabRemoved((tabId) => {
    dropBudgets(tabId);
    // Only here, never on navigation: `topDocument` handles a new page within the tab.
    arbiter.forget(tabId).catch((e) => report(`failed to forget tab ${tabId}`, e));
    autoconsent?.forget(tabId).catch((e) => report(`autoconsent failed to forget tab ${tabId}`, e));
    // After autoconsent's `forget` has queued its last patches, which then find no record.
    pages.forget(tabId).catch((e) => report(`failed to forget tab ${tabId}'s page status`, e));
  });

  // A page with no hello (a `chrome://` page, the Web Store) or a back/forward restore (no new
  // hello) would otherwise leave the last page's record showing.
  p.onTopNavigated((tabId, documentId) => {
    pages
      .committed(tabId, documentId)
      .catch((e) => report(`failed to clear tab ${tabId}'s page status`, e));
  });

  p.onInstalled((reason) => {
    if (reason !== "install") return;
    p.openPage("onboarding").catch((e) => report("failed to open onboarding", e));
  });

  // Each time the worker starts, and as the setting changes. Listening for the browser's start is
  // what starts the worker with it; the call below then does the work.
  const warmth = new KeepWarm(p, provider);
  const keepWarm = () =>
    void warmth.sync().catch((e) => report("failed to apply keepModelWarm", e));
  p.onStartup(() => {});
  p.onLocalChanged((keys) => {
    if (keys.includes(SETTINGS_KEY)) keepWarm();
  });
  keepWarm();

  return { arbiter, log, rules, pages, autoconsent };
}
