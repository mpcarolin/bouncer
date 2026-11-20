import type { KV } from "./platform.ts";

export interface Settings {
  enabled: boolean;
  disabledSites: string[];
  closeAction: "click" | "leave";
  agreeToDismiss: boolean;
  onFailed: "restore" | "keep_hidden";
  /** Keep the on-device model loaded while the browser runs, so no decision waits on loading it. */
  keepModelWarm: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  disabledSites: [],
  closeAction: "click",
  agreeToDismiss: false,
  onFailed: "restore",
  keepModelWarm: false,
};

/** Where the settings are kept in local storage. */
export const SETTINGS_KEY = "settings";

/**
 * Stored values are merged over the defaults, so older or partial records stay valid. A stored
 * `disabledSites` that isn't a list is dropped, and so is any entry in it that isn't a string:
 * every page's `hello` reads it, so a bad value must never make the read throw.
 */
export async function loadSettings(kv: KV): Promise<Settings> {
  const stored = await kv.get<Partial<Settings>>(SETTINGS_KEY);
  const sites: unknown = stored?.disabledSites;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    disabledSites: Array.isArray(sites)
      ? sites.filter((d): d is string => typeof d === "string")
      : [...DEFAULT_SETTINGS.disabledSites],
  };
}

export async function saveSettings(kv: KV, s: Settings): Promise<void> {
  await kv.set(SETTINGS_KEY, s);
}

function bareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

/** The site a URL is on, as the settings name sites: its hostname without `www.`. "" if none. */
export function siteOf(url: string): string {
  try {
    return bareHost(new URL(url).hostname);
  } catch {
    return "";
  }
}

/**
 * The site someone typed or a query named, as the settings name sites: `https://www.x.com/path`,
 * `www.x.com` and `X.com` are all `x.com`. "" when it isn't a hostname: it must survive a URL
 * round-trip unchanged apart from case, scheme, `www.`, port and path, with no credentials, and
 * be a dotted name, an IP address or `localhost`.
 */
export function siteFromInput(input: string): string {
  const text = input.trim();
  if (!text || /\s/.test(text)) return "";
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  if (url.username || url.password) return "";
  const host = bareHost(url.hostname);
  if (!/^(\[[0-9a-f:.]+\]|[a-z0-9-]+(\.[a-z0-9-]+)*)$/.test(host)) return "";
  if (host.split(".").some((label) => label.startsWith("-") || label.endsWith("-"))) return "";
  return host.includes(".") || host.startsWith("[") || host === "localhost" ? host : "";
}

/** Whether two stored or typed sites name the same site (either may carry `www.`). */
export function sameSite(a: string, b: string): boolean {
  return bareHost(a) === bareHost(b);
}

/** Matches on the hostname without `www.`. An unparseable URL is treated as not enabled. */
export function enabledFor(s: Settings, url: string): boolean {
  if (!s.enabled) return false;
  let host: string;
  try {
    host = bareHost(new URL(url).hostname);
  } catch {
    return false;
  }
  return !s.disabledSites.some((d) => bareHost(d) === host);
}
