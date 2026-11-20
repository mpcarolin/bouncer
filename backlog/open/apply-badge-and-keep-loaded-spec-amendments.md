---
type: change
created: 2026-10-28
---

# Apply the spec amendments for the toolbar badge and "keep the model loaded"

The owner asked for two things the spec (`docs/superpowers/specs/2026-10-22-bouncer-design.md`)
leaves out of phase 1: a toolbar mark when a banner is handled, one for a rule and another for
the AI, and a setting, off by default, that keeps the on-device model loaded. Both are built.
The implementer doesn't edit the spec, so these amendments are for the owner. Each gives the
section, the sentence as it stands, and a proposed replacement.

**What the user sees, first bullet.**
Old: "**While browsing: nothing (phase 1 is silent).** No badge, toasts or icons change. The
spike's toolbar badge was a measuring tool; drop it **(builder's call)**."
New: "**While browsing: only the toolbar icon.** When a page's banner is dismissed (any
`dismissed` outcome), the icon gets a badge for that tab: a green ✓ when a rule handled it
(autoconsent's, a learned rule, or the fast path without the model), a purple "AI" when the
model judged it. Its tooltip says which. A new page in the tab starts with no badge; nothing
else changes while browsing, and there are no toasts."

**What the user sees, Settings page list.**
Add after "model status and download": "keep the on-device model loaded (off by default)".

**The on-device model, Decisions (phase 1), first bullet.**
Old: "It is killed after ~30 s with no activity, and the next AI decision then pays a cold start."
New: "It is killed after ~30 s with no activity, and the next AI decision then pays a cold start,
unless "Keep the on-device model loaded" is on (below)."

**The on-device model, Decisions (phase 1), third bullet.**
Old: "**No keep-loaded mechanism and no setting for it in phase 1.** Holding the model in an
offscreen document, and "warm up when a page starts loading", are follow-ups (see Stretch goals).
Revisit them only if the log shows cold starts hurting."
New: "**Keep the on-device model loaded: a setting, off by default.** While it is on, and Bouncer
is on, the service worker keeps itself running: every 20 s it makes one cheap extension API call
(`runtime.getPlatformInfo`), which resets Chrome's 30 s idle timer (Chrome 110+). It also primes
a base session for each kind of question at once and again on every tick, so the model is never
unloaded. It starts when the worker starts, with the browser (`runtime.onStartup`), and when the
setting changes. A base session that can no longer be cloned is dropped and created afresh.
Measured in Chromium: with it on, the worker was still running 80 s after its last event; with
it off, it stopped at about 35 s. Not measured: the memory the loaded model holds. "Warm up when a
page starts loading" remains a follow-up."

**Stretch goals, "Keeping the model warm".**
Delete the bullet and its two sub-bullets: it is built, as above. The owner's earlier preferred
shape (loaded by default) gave way to off by default, at the owner's request. The keep-loaded
mechanism is the kept-running service worker, not an offscreen document.

**Architecture, "The background is written to survive being stopped".**
No change: the worker can still be stopped (an update, Chrome's own limits), and every piece of
per-tab state still survives it. Keeping it running is an optimisation, never relied on.
