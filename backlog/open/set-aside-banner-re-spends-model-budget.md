---
type: bug
created: 2026-10-23
---

# A banner set aside for autoconsent's prehide spends the model budget twice

When autoconsent's prehide hides a banner before Bouncer has judged it, own-path sets it aside and judges it
again once it shows (Task 22, `autoconsentHides`). The second run calls the gate, the labeller and
corroboration again, on the same per-page budget (MAX_MODEL_CALLS_PER_PAGE). On a busy page, with several
non-consent overlays before the banner, that can end a later run `unsure budget_exhausted`. Reuse the first
run's model answers for an unchanged banner (same text hash), or don't charge the budget for a re-run.
