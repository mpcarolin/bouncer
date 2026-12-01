---
type: bug
created: 2026-11-24
---

# The chooser clicks a category's "No" instead of "Decline all" in twilio.com's TrustArc centre

Seen 2026-11-24 (US IP, e2e build with the mock model) after autoconsent handed twilio.com back
(`opt_out_unfinished`). The centre lists each category with a Yes/No pair, then "Submit
preferences", "Accept all" and "Decline all". The deterministic labels make every "No" a `reject`,
as well as "Decline all", and the chooser took the first: the Functional category's "No". The
centre stayed, so the run ended `failed not_gone` and was put back, leaving TrustArc's veil over the
page as before the hand-back.

A per-category "No" is a toggle in all but markup. Either label a Yes/No pair inside a category as
`toggle-optional`, or prefer a reject whose text covers everything ("Decline all") over one inside a
category. Check what the real model labels them first.
