import type { LogEntry } from "./log.ts";
import type { KV } from "./platform.ts";
import { enabledFor, type Settings } from "./settings.ts";
import { DISMISSED } from "./types.ts";

/**
 * - `working`: the page's decision is in flight (its entry is `working` or `deferred`).
 * - `none_found`: no cookie banner so far; a late one still changes it.
 * - `handled`: a decision was made; `entry` says which.
 * - `off_site` / `off_global`: Bouncer was switched off for this site, or everywhere, at `hello`.
 * - `unsupported`: the page has no site Bouncer can act on (not http(s)).
 */
export type PageState =
  | "working"
  | "none_found"
  | "handled"
  | "off_site"
  | "off_global"
  | "unsupported";

/** The fields of a page's chosen log entry that the popup shows; `id` follows its patches. */
export type PageEntry = Pick<
  LogEntry,
  "id" | "path" | "rule" | "outcome" | "reason" | "clicked" | "t"
>;

/** What Bouncer did on the page a tab shows: one record per tab, for its current top document. */
export interface PageStatus {
  /** The tab's top document this record is for. */
  documentId: string;
  /** As `siteOf`: "" for a page with no site. */
  site: string;
  state: PageState;
  entry?: PageEntry;
}

const key = (tabId: number) => `page:${tabId}`;

const dismissed = (e: Pick<LogEntry, "outcome">) =>
  e.outcome !== "working" && DISMISSED.has(e.outcome);

const inFlight = (e: Pick<LogEntry, "outcome">) =>
  e.outcome === "working" || e.outcome === "deferred";

const pick = (e: PageEntry): PageEntry => ({
  id: e.id,
  path: e.path,
  rule: e.rule,
  outcome: e.outcome,
  reason: e.reason,
  clicked: e.clicked,
  t: e.t,
});

/** The state a new page starts in, from the settings its `hello` read. */
export function initialState(settings: Settings, site: string, url: string): PageState {
  if (!site) return "unsupported";
  if (!settings.enabled) return "off_global";
  return enabledFor(settings, url) ? "none_found" : "off_site";
}

/**
 * The decision a page shows, of the one it showed (`cur`) and one just logged or patched (`next`).
 * A patch of the shown entry replaces it. Otherwise a dismissed entry beats a non-dismissed one,
 * a `deferred` one never replaces a settled one (one not in flight), ties go to the latest, and
 * `not_consent` never wins. A deferral says only that the other path has the page: it may come
 * after that path has already failed. autoconsent's `deferred` is never patched, so any later entry
 * ends it, a `not_consent` one with nothing to show. `undefined`: nothing to show.
 */
export function chooseEntry(cur: PageEntry | undefined, next: PageEntry): PageEntry | undefined {
  if (cur && cur.id === next.id) return next.outcome === "not_consent" ? undefined : pick(next);
  if (next.outcome === "not_consent") return cur?.outcome === "deferred" ? undefined : cur;
  if (cur && dismissed(cur) && !dismissed(next)) return cur;
  if (cur && next.outcome === "deferred" && !inFlight(cur)) return cur;
  return pick(next);
}

/**
 * Per-tab page records (`PageStatus`) in session storage, so a restarted service worker keeps
 * them. Each tab's read-modify-writes are serialised; one instance per background, as for the
 * arbiter.
 */
export class PageStatuses {
  private chains = new Map<number, Promise<unknown>>();

  constructor(private readonly kv: KV) {}

  private serial<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(tabId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => undefined);
    this.chains.set(tabId, tail);
    void tail.then(() => {
      if (this.chains.get(tabId) === tail) this.chains.delete(tabId);
    });
    return run;
  }

  get(tabId: number): Promise<PageStatus | null> {
    return this.serial(tabId, async () => (await this.kv.get<PageStatus>(key(tabId))) ?? null);
  }

  /**
   * The tab's top frame said hello from `documentId`. A document other than the one on record
   * starts a fresh record in `state`; the same one (a repeated hello) changes nothing.
   */
  page(tabId: number, documentId: string, site: string, state: PageState): Promise<void> {
    return this.serial(tabId, async () => {
      const cur = await this.kv.get<PageStatus>(key(tabId));
      if (cur?.documentId === documentId) return;
      await this.kv.set(key(tabId), { documentId, site, state } satisfies PageStatus);
    });
  }

  /**
   * A decision from a frame of the tab's page was logged or patched (`e`, as it now stands).
   * `documentId` is that page's top document: an entry for any other page is dropped, and so is
   * one for a tab with no record (no hello yet, or closed). `undefined` means the current page.
   */
  decided(tabId: number, documentId: string | undefined, e: PageEntry): Promise<void> {
    return this.serial(tabId, async () => {
      const cur = await this.kv.get<PageStatus>(key(tabId));
      if (!cur || (documentId !== undefined && cur.documentId !== documentId)) return;
      const entry = chooseEntry(cur.entry, e);
      if (entry === cur.entry) return;
      const next: PageStatus = { documentId: cur.documentId, site: cur.site, state: "none_found" };
      if (entry) {
        next.entry = entry;
        next.state = inFlight(entry) ? "working" : "handled";
      } else if (cur.state !== "handled" && cur.state !== "working") {
        next.state = cur.state; // an off or unsupported page keeps its state
      }
      await this.kv.set(key(tabId), next);
    });
  }

  /**
   * The tab's top frame committed `documentId`. A record for any other document is the last
   * page's, and goes; one for this document (its hello came first) stays.
   */
  committed(tabId: number, documentId: string): Promise<void> {
    return this.serial(tabId, async () => {
      const cur = await this.kv.get<PageStatus>(key(tabId));
      if (cur && cur.documentId !== documentId) await this.kv.remove(key(tabId));
    });
  }

  /** The tab closed. */
  forget(tabId: number): Promise<void> {
    return this.serial(tabId, () => this.kv.remove(key(tabId)));
  }
}
