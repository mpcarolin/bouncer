---
type: refactor
created: 2026-10-23
---

# Code-health items left after phase 1

No behaviour changes. The phase-1 reviews kept deferring these:

- `serial` (a keyed promise queue) is duplicated verbatim in arbiter.ts and autoconsent-bg.ts, plus a
  hand-rolled `setPending` queue. Extract one helper.
- `NO_CALL_META` (zero model-call metadata) has several copies, one of which says `onDevice: true` on a
  refusal.
- src/core/pipeline/own-path.ts is about 870 lines. Candidates to extract are `verdict()`, the model-call
  bookkeeping, and the keep-rules policy.
- `NOT_THE_BANNER` (replay.ts) repeats `checkBanner`'s reason literals; share a union or constant.
- The toggle wanted-state mapping is duplicated: settings-hop's `wantedStates` and choose's `toggleChanges`.
- `clicked[].id` mixes stage-1 and stage-2 id spaces in the settings flow, and per-control stage-2 labels
  aren't logged.
- The define/provider mapping is duplicated across vite.config.ts, vite.content.config.ts and scripts/build.ts.
- The port listener is registered inside `onMessage()` (src/platform/chrome/background.ts). Give it its own
  registration.
- Test-output noise:
  - "Bouncer: candidate handler threw [Error: boom]" in detect.test.ts (spy on `console.error`);
  - the service worker's "failed to forget tab … browser is shutting down" when e2e contexts close.
- e2e/fixtures.ts: the comment on when guards attach overclaims ("before anything of the extension's runs").
  `prehideAtClaimWait` keys on the literal 1500.
