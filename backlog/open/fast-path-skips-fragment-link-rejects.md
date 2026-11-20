---
type: change
created: 2026-10-23
---

# Without the model, a reject that is a `#` link is never clicked

Le Monde (lemonde.fr/en) shows a full-screen consent wall. Its "Reject all cookies" is `<a href="#">`, placed
above the modal at about −27 px. Without Chrome's on-device model, the fast path (spec §2d.2, fast-path.ts)
accepts only a *button* with a regex reject label, so the outcome is `model_unavailable` and the wall stays.
safeClick already clicks `#` links behind its hash guard. Consider letting the fast path take a fragment link,
under that guard, when it carries a regex reject label. That would change §2d.2.

With the model, the AI path wasn't checked: the e2e mock gate calls the wall `other`, a mock artefact. Check
Le Monde in real Chrome with the model available, and see whether the chooser clicks the off-screen link.
