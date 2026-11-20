---
type: change
created: 2026-10-23
---

# "Keep it hidden" can leave a page dimmed and unclickable

With `onFailed: keep_hidden`, a refusal that fails keeps the banner hidden (own-path.ts, around the failure
branch). When the site's backdrop is a *sibling* of the banner, not an ancestor, the backdrop stays: the page is
dimmed and scroll-locked, and nothing on it can be clicked. The same setting also keeps a failed settings hop's
panel hidden (a Task 19 ruling), and that panel may be modal. The setting isn't the default.

Consider a hint beside the setting on the settings page, or hiding a full-viewport sibling overlay that
appeared together with the banner. (Phase-1 whole-branch review.)
