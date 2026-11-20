# To do

Loose ends from the popup, settings and icon work (2026-11-20), plus what still stands between Bouncer and
the Chrome Web Store. Per-issue detail for code defects lives in `backlog/open/`; this file is the checklist.

## Check by hand in real Chrome

- [ ] Load `dist/chrome` fresh and look at the install prompt. Expect one warning, "Read and change all
      your data on all websites". `webNavigation`'s "Read your browsing history" should be absorbed by
      `<all_urls>`; this was checked against Chromium's source, not in a live prompt.
- [ ] Popup on a 1x (non-Retina) display. The logo was moved to 16 px so it maps one pixel per cell.
- [ ] Popup after Back/Forward (bfcache), on `chrome://` pages and on the Web Store. It should say "Reload the
      page to let Bouncer check it" or "Bouncer can't run on this page", never the previous page's result.
- [ ] Settings page while the model is `downloading`: confirm that `create()` with a monitor attaches to the
      running download (the owner check left over from `backlog/done/settings-page-polish.md`).

## Code follow-ups

- [x] One more `/review-loop` round: round 4 PASSED on the final state (2026-11-20).
- [ ] Open minors from review round 3 (none blocking):
  - [ ] A child frame's own-path decision is recorded against "whatever page is on record now". In a narrow
        timing window it can land on the next page, or be dropped before the top frame's hello. Carry the top
        `documentId` for child-frame senders, as autoconsent does with `top`.
  - [ ] The `log`/`logPatch` handlers await the page-status write before replying. Fire it instead, as `hello`
        does; the per-tab queue already orders it.
  - [ ] Internationalised domains on the ignore-list show as punycode (`xn--…`).
- [ ] Flaky e2e: `e2e/autoconsent.spec.ts:61` (the claim-wait test) failed once under a parallel load, then
      passed alone and on rerun. Watch it; file it in `backlog/` if it happens again.
- [ ] `badge-clear-on-a-new-page-rarely-runs` now matters more. The popup's record resets on every
      navigation, but if the badge doesn't, the toolbar ✓ and the popup can disagree.

## Before publishing to the Chrome Web Store

- [ ] `mpl-notice-missing-from-bouncer-bundles`: licence compliance for the bundled autoconsent code.
- [ ] Permission justifications for the Privacy practices tab:
  - `storage`: settings, learned rules and the 24 h decision log, kept on the device.
  - `scripting`: inject the banner handling into pages.
  - `webNavigation`: detect top-frame navigations so the popup's per-tab result resets, including
    Back/Forward restores and pages where content scripts can't run.
  - Host permission `<all_urls>`: cookie banners appear on any site.
- [ ] Single-purpose statement ("Refuses cookie consent banners") and the data-use disclosures. Nothing
      leaves the device, and the model is Chrome's on-device one.
- [ ] Privacy policy URL, if the dashboard requires one for the host permission.
- [ ] Listing assets: description, at least one 1280×800 screenshot (popup + settings), a 440×280 small
      promo tile, and a category.
- [ ] Bump `version` in `package.json` for the first upload, and decide on the minimum Chrome version shown
      to users (currently 138, for the Prompt API).

## Existing backlog

There are 22 open items in `backlog/open/`. Worth triaging before release: `keep-hidden-can-leave-a-page-blocked`,
`fall-back-to-own-path-when-autoconsent-cannot-refuse`, `termly-opt-out-times-out-intermittently`,
`decision-log-non-object-entry-wedges-the-log`, and the three `apply-*-spec-amendments` items.
