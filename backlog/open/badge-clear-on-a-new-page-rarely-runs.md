---
type: bug
created: 2026-10-28
---

# The badge's clear on a new page rarely runs

`hello` clears the tab's toolbar mark when `arbiter.topDocument` resolves true, meaning this call
was the one that recorded the new top document (`src/core/background-app.ts`, "A new page starts
unmarked"). But autoconsent's `init` records the same document through `AutoconsentHost.newDocument`
(`src/core/autoconsent-bg.ts`, `this.arb.topDocument(...)`), and discards the answer.

- Whichever of the two reaches the background first gets `true`.
- autoconsent's content script is listed first in the manifest and sends `init` from its
  constructor, so it usually wins.
- Then `hello` gets `false`, and the clear never runs.

The e2e test "the toolbar badge: … gone when the tab loads another page" still passes, because
Chrome drops tab-specific action values when the tab navigates. That is not documented, but it holds
in Chrome 156, and `setBadge`'s comment already says so. The unit test covers only the order where
`hello` comes first. Found by the /simplify altitude review of 425ecbe..4397df5.

What should happen: decide which one the mark relies on.

- **Rely on Chrome's reset.** Delete the clear, and `topDocument` goes back to `Promise<void>`. The
  arbiter's API was widened only for this.
- **Keep a working backup.** Clear wherever the new top document is first recorded: in
  `newDocument` too, or in the arbiter's caller, whichever comes first. A repeated `hello` must still
  not clear a mark this page earned.
