// What the popup and the settings page's activity list call a decision's result and its method.
import { LOG_RETENTION_MS } from "../core/config.ts";
import type { LogEntry } from "../core/log.ts";

/** How a result reads: `ok` green (refused), `warn` amber (accepted cookies, or couldn't refuse). */
export type Tone = "ok" | "warn" | "dim";

export interface Wording {
  text: string;
  tone?: Tone;
}

/**
 * The result of a decision in the user's words. Never overclaims: only a verified dismissal says
 * "Refused ✓". `working` and `deferred` are still in flight. `not_consent` is never shown as a
 * popup result (the banner wasn't a consent banner); the activity list says so plainly. A value
 * this build doesn't know (a malformed or future entry) is shown as it is stored.
 */
export function resultWording(outcome: LogEntry["outcome"] | string): Wording {
  switch (outcome) {
    case "dismissed":
    case "dismissed_late":
      return { text: "Refused ✓", tone: "ok" };
    case "dismissed_unverified":
      return { text: "Refused (not confirmed)" };
    case "dismissed_close":
      return { text: "Closed it" };
    case "dismissed_agreed":
      return { text: "Agreed to dismiss", tone: "warn" };
    case "no_option":
      return { text: "Couldn't refuse: no way to say no", tone: "warn" };
    case "unsure":
      return { text: "Couldn't refuse: unsure", tone: "warn" };
    case "failed":
      return { text: "Couldn't dismiss it", tone: "warn" };
    case "model_unavailable":
      return { text: "Needs the on-device model", tone: "warn" };
    case "working":
    case "deferred":
      return { text: "Working…", tone: "dim" };
    case "not_consent":
      return { text: "Not a cookie banner", tone: "dim" };
    default:
      return { text: String(outcome) };
  }
}

/** How a decision was made, in the user's words. An unknown path is shown as it is stored. */
export function methodWording(e: Pick<LogEntry, "path" | "rule">): string {
  switch (e.path) {
    case "autoconsent":
      return e.rule ? `Known banner (autoconsent: ${e.rule})` : "Known banner (autoconsent)";
    case "learned":
      return "Learned rule";
    case "heuristic":
      return "Bouncer's rules";
    case "ai":
      return "On-device AI";
    case "deferred":
      return "Working…";
    default:
      return String(e.path);
  }
}

/** How long the decision log keeps entries, in words: "24 hours". */
export function retentionWording(ms: number = LOG_RETENTION_MS): string {
  const hours = Math.round(ms / 3_600_000);
  if (hours >= 48 && hours % 24 === 0) return `${hours / 24} days`;
  return hours === 1 ? "hour" : `${hours} hours`;
}
