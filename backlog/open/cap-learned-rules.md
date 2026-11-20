---
type: feature
created: 2026-10-23
---

# Cap the number of learned rules

Learned rules (`learnedRule:<site>` plus the `learnedRuleSites` index) are never capped or aged out. They
share the 10 MB `chrome.storage.local` quota with the decision log. A long-lived profile keeps adding one rule
per site with a verified refusal. Add a cap, with least-recently-replayed eviction, or an age limit, and keep
the index a superset of the stored rules as it is documented. (Phase-1 whole-branch review.)
