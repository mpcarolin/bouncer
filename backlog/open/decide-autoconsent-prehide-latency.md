---
type: change
created: 2026-10-23
---

# Decide autoconsent's prehide timeout

Bouncer runs autoconsent with `enablePrehide: true` and `prehideTimeout` 2000. When autoconsent's prehide
selectors hide a banner that autoconsent then doesn't handle, Bouncer's own path sets the banner aside until it
shows again (Task 22). In the e2e late-prehide page, the banner was found at about 2.1 s and refused at about
1.5 s after it appeared. The delay counts from the banner's appearance, so it isn't a breach of Goal 2, but the
user sees no banner and then a late refusal. Options:
- a shorter `prehideTimeout`;
- no prehide;
- leave it.

Decide during dogfooding, with real sites in mind.
