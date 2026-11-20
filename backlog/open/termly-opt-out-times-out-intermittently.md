---
type: bug
created: 2026-10-23
---

# Termly opt-out sometimes times out

The live survey on 2026-10-23 visited termly.io twice. One visit logged three autoconsent entries for the
Termly rule: `dismissed_unverified`, `dismissed_unverified` and then `failed opt_out_timeout`. The second
visit logged `dismissed_unverified` and then `failed opt_out_timeout`. The rule seems to fire more than once
per page (the page re-renders its banner?), and the last opt-out never reports.

To reproduce, visit https://termly.io with the Store build and read `decisionLog`. Expected: one entry per
banner, ending dismissed or dismissed_unverified. Find out whether the repeated `popupFound` comes from one
document or several, and whether the host should treat it as the same opt-out.
