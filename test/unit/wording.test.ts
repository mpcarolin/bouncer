import { describe, expect, it } from "vitest";
import { LOG_RETENTION_MS } from "../../src/core/config.ts";
import type { LogEntry } from "../../src/core/log.ts";
import type { Outcome } from "../../src/core/types.ts";
import { methodWording, resultWording, retentionWording } from "../../src/pages/wording.ts";

describe("result wording", () => {
  it("says each outcome as the design words it", () => {
    const shown: Record<Outcome | "working", ReturnType<typeof resultWording>> = {
      dismissed: { text: "Refused ✓", tone: "ok" },
      dismissed_late: { text: "Refused ✓", tone: "ok" },
      dismissed_unverified: { text: "Refused (not confirmed)" },
      dismissed_close: { text: "Closed it" },
      dismissed_agreed: { text: "Agreed to dismiss", tone: "warn" },
      no_option: { text: "Couldn't refuse: no way to say no", tone: "warn" },
      unsure: { text: "Couldn't refuse: unsure", tone: "warn" },
      failed: { text: "Couldn't dismiss it", tone: "warn" },
      model_unavailable: { text: "Needs the on-device model", tone: "warn" },
      working: { text: "Working…", tone: "dim" },
      deferred: { text: "Working…", tone: "dim" },
      not_consent: { text: "Not a cookie banner", tone: "dim" },
    };
    for (const [outcome, wording] of Object.entries(shown)) {
      expect(resultWording(outcome as Outcome), outcome).toEqual(wording);
    }
  });

  it("never claims a confirmed refusal for an unverified one", () => {
    expect(resultWording("dismissed_unverified").text).not.toContain("✓");
    expect(resultWording("dismissed_unverified").tone).toBeUndefined();
  });

  it("shows an outcome it doesn't know as it is stored", () => {
    expect(resultWording("from_the_future")).toEqual({ text: "from_the_future" });
  });
});

describe("method wording", () => {
  const method = (path: string, rule?: string) =>
    methodWording({ path: path as LogEntry["path"], rule });

  it("names each path as the design words it", () => {
    expect(method("autoconsent", "Sourcepoint")).toBe("Known banner (autoconsent: Sourcepoint)");
    expect(method("autoconsent")).toBe("Known banner (autoconsent)");
    expect(method("learned")).toBe("Learned rule");
    expect(method("heuristic")).toBe("Bouncer's rules");
    expect(method("ai")).toBe("On-device AI");
    expect(method("deferred")).toBe("Working…");
  });

  it("shows a path it doesn't know as it is stored", () => {
    expect(method("teleport")).toBe("teleport");
  });
});

describe("retention wording", () => {
  it("derives the log's window from its retention", () => {
    expect(retentionWording(LOG_RETENTION_MS)).toBe("24 hours");
    expect(retentionWording()).toBe("24 hours");
    expect(retentionWording(3_600_000)).toBe("hour");
    expect(retentionWording(7 * 86_400_000)).toBe("7 days");
  });
});
