---
type: change
created: 2026-10-23
---

# A trailing negation hides accept-all wording

"Accept all (not recommended)", "Accept all and don't ask again" and "Accept all cookies without restrictions"
classify as regex `other` and aren't blocked as accept-all. A group 3 negation or refusal term switches the
accept-all detector off (spec §0). Only AI labelling plus corroboration stands between them and a click. This
belongs with [harden-text-matching-rules](harden-text-matching-rules.md): a negation should lift the veto only
when it governs the accept verb, not when it trails the phrase. (Task 3 review.)
