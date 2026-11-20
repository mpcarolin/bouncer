---
type: bug
created: 2026-10-28
---

# A look's `startedAt` is when the background heard of it, not when it began

The claim wait ends when a top-frame look of autoconsent's, begun at or after the candidate's
`since`, ended recognising nothing (§2b). The two times come from different places:

- **`since`** is stamped in the page, when the watcher saw the page's last change
  (`src/core/page/detect.ts`).
- **`startedAt`** is stamped in the background, when the `report` that began the look arrived
  (`AutoconsentHost.follow`, `src/core/autoconsent-bg.ts`).

So `startedAt` is an upper bound on when the look really began. The docs on `acLooked`
(`src/core/messages.ts`) and `lookedAt` (`src/core/pipeline/own-path.ts`) say "when it began",
which overstates it.

The hole:

1. A look begins at T0. Its rules run without a break, apart from evals, and see no banner.
2. The page then adds the banner at T1. The report has not yet reached the background.
3. The report arrives at R0, with T0 < T1 < R0, so the look counts as having seen the banner, which
   it never did.
4. Bouncer may then claim before autoconsent's next look, the one that would have recognised the
   CMP.

The atomic claim still lets only one of them act, but autoconsent loses the priority §2b gives it.
The window is the page-to-worker delay: about a millisecond usually, more when the worker is waking
up. Found by the /simplify altitude review of 425ecbe..4397df5.

What should happen: the look's start and `since` should be compared on the same side. The options:

- **Follow the looks in the page.** Bouncer's content script shares autoconsent's isolated world.
  This needs autoconsent's outgoing messages, which means wrapping the shared
  `chrome.runtime.sendMessage` that autoconsent's bundle looks up on every send. That works with
  autoconsent unmodified, but depends on how the bundle calls it.
- **At least,** document `startedAt` as "when the background heard the look begin" and record the
  accepted race in the spec amendment (`apply-claim-wait-spec-amendments.md`), beside the race it
  already accepts.
