---
type: bug
created: 2026-10-23
---

# Small defects and test gaps the phase-1 task reviews left

Each per-task review in the phase-1 build (2026-10-22/23) deferred minor findings. The whole-branch review
triaged them: the ones that mattered for dogfooding were fixed in the final fix wave, and those with their own
issue are filed separately. What's left is below, grouped by area. Each one is fail-safe, rare, or a test gap.
Split any of them into its own issue when you pick it up.

**Build and tooling**
- `import.meta.main` needs Node ≥24.2, but `engines` says >=24.0.0, so `pnpm check` could silently do
  nothing on 24.0 or 24.1.
- check-core-imports' `chrome.*` regex can be bypassed (`chrome?.x`, `globalThis.chrome`).
- No test pins `content.js`'s `match_origin_as_fallback: true`. Minification is off for the Store build.

**Text matching** (see also harden-text-matching-rules)
- `fold` strips \p{M} in non-Latin scripts (が→か, Devanagari matras). That's an over-match risk if CJK or
  Indic term lists are ever added.
- `stemRe([""])` matches every word start; empty terms aren't filtered out.
- The allow-list is exact-match only, so "Save & accept" and "Accept selected cookies" become accept-all. That
  fails safe but loses coverage.
- `SAVE_VERBS` lacks store, enable, turn on and keep. `DO_NOT_SELL` is narrow. `OPTOUT_RE` has no word
  boundaries.
- Test gaps: an accented `wordRe` term, ø/ß inside a matcher, a digit boundary, a settings veto, a title-only
  label, the extended close forms.

**Fixtures and choosing**
- A fixtures.test do-not-sell test's name contradicts its assertion.
- Missing fixtures: a negative with an opt-out toggle, and positives expecting close, unsure or a vetoed reject.
- The fixture test skips null labels; count them as the base for §2e's accuracy.
- `withBlocks` drops `corroborated`.
- A blocked close (× with an accept aria-label) ends `unsure` where `no_option` is meant.
- The decision `reason` is an untyped string.

**Storage and background**
- `DecisionLog`'s chain `.then(fn, fn)` has a dead handler, and a patch carrying `undefined` erases a
  field.
- The fake KV's structuredClone is more permissive than Chrome's JSON storage.
- `popupFound`/`cmpDetected` arriving after `forget` recreate a removed tab's session keys.
- A `working` entry can stay unpatched if the worker stops between persist steps or the browser restarts.
  The log viewer renders it as working.
- A late `selfTestResult` after its deadline is discarded. There is no arbiter rollback when a persist fails.
- Straggler and bfcache documents get fresh lazy model budgets. No test pins the per-message settings read.

**AI provider**
- `labelControls` is typed `Record<number, never>`, and its reply is cast without a kind check.
- There are no tests for prompt or clone timeouts destroying clones.
- The `available` cache is never invalidated when a create fails.
- A label retry can take two prompt boxes.
- The provider doesn't filter out toggle ids.

**Detection, clicking, hiding, verifying**
- The watcher's `stop()` drops a trailing pass.
- An `attachShadow` on an existing host that populates the root synchronously triggers no pass until
  another mutation happens.
- `aria-label` and `title` are uncapped, with a possible surrogate split.
- `<a role=button>` is treated as a link, and `textOf` counts slotted content twice.
- Ticking text (a countdown) re-keys the candidate on every pass; the model cap bounds it.
- Subdomain links count as third-party in the link threshold.
- The Task 11 shell-suppression filter (a rejected shell stays hidden while a nested candidate is pending)
  deviates from §2a and only delays a re-report. Its re-reviewer recommended removing it.
- Slotted content under a shadow `<a href>` is missed. Focus isn't restored when the banner was removed.
- A target such as " _self" is trimmed and treated as self. about:blank and srcdoc frames refuse every `#` link.
- The hide rule's specificity (0,1,0) loses to a site's `!important`, and the style isn't re-asserted if the
  site removes it.
- A throwing `reappeared` rejects `verifyDismissed`.
- The `overflow` shorthand clears an overflow-x-only inline style. `isScrollable` is false before `body`
  exists, and a banner that locks scrolling before the first pass gives `no_snapshot`.
- The settings hop's `hidden` includes zero-size and `display: contents` elements, so on truncated pages
  their unvisited descendants count as new.
- Hidden-label edge cases:
  - a nested `visibility: hidden` tooltip inside a hidden tab is read;
  - toggles switched before an `applySave` throw aren't logged;
  - toggles revealed by requestAnimationFrame are unseen by the re-read.

**Own path**
- A gate answer of false that arrives with `acDetected` during the gate ends `deferred`, not
  `not_consent`.
- `model_unavailable` candidates stay rejected for the page even if the model becomes available later.
- A replay that stands down during the claim wait logs `deferred` without `gate: "skipped"` or labels.
- Dynamic control text fails the learned-rule fingerprint on every visit. That's safe: the pipeline runs.

From Task 24's review (2026-10-27):
- Without `NavigateEvent.sourceElement`, the submit guard's `navigate` backstop cancels *any*
  cancelable, non-traverse navigation for 500 ms after Bouncer's submit click, so a user's own link
  click in that window would be swallowed. With `sourceElement` (current Chrome), it matches
  exactly.
- `NAMES_A_BANNER` (detect.ts) matches any id or class containing cookie|consent|gdpr, so a
  site's own consent-preferences widget at a page edge, outside `main`, gets gated. The gate and
  the fast path still decide.
- The confirmation check (S3) serialises the banner on every verification tick while it stays
  visible, about 30 times at most. That's cheap, but it could be throttled like `reappeared()`.

From the toolbar badge and keep-loaded work (2026-10-28):
- A page restored by Back or Forward (the back/forward cache) shows no badge, though its banner
  was handled: Chrome clears the tab's badge on the navigation, and Bouncer doesn't run again on
  a restored page. It shows correctly on a fresh load.
- How much memory the loaded model holds while "Keep the on-device model loaded" is on was never
  measured (Chromium in the tests has no model). The settings text says only that it stays in memory.
