---
type: bug
created: 2026-10-23
---

# The prerender hold cap evicts the prerendered page's own init first

AutoconsentHost holds at most `PRERENDER_HOLDS_PER_TAB` (8) autoconsent inits from prerendered documents per
tab, and drops the oldest when more arrive (src/core/autoconsent-bg.ts, `hold`). The prerendered page's top
frame always inits first, so on a prerendered page with 8 or more frames sending `init`, the top's hold is the
one evicted. autoconsent then stays idle on that page once it is shown. That's safe, because Bouncer's own
path still runs, but autoconsent's coverage is lost.

A hold can't tell a prerendered top from its children: every prerendered frame has a non-zero frameId, and
Chrome's MessageSender names no parent. A fix needs another signal, for example "the first hold per
initiating page". Rare in practice, because CMP iframes are mostly cross-origin, and Chrome doesn't load those
until activation.
