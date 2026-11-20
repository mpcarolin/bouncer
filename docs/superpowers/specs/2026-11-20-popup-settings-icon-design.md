# Popup, settings redesign, and icon

Date: 2026-11-20. Status: approved design, ready to plan.

## Why

Bouncer works well in daily use and is heading for the Chrome Web Store. Three things stand between
it and a public listing: it has no icon at all; clicking the toolbar button throws you straight into
a utilitarian settings tab; and there is no quick way to see what Bouncer did on the page in front of
you, or to switch it off there.

## Goals

1. **Icon.** Ship the chosen icon (`.superpowers/icons/icon-10.svg`, "cookie in shades", the original
   smiling version) as the extension's toolbar and store icon at 16, 32, 48, and 128 px.
2. **Popup.** Clicking the toolbar button opens a popup (not the settings tab) that shows this tab's
   page result and holds the on/off controls.
3. **Settings.** Restyle the settings page to the approved mockup. Keep it utilitarian, and add an
   ignore-list editor.

## Non-goals

- New detection or refusal behaviour. The pipeline is untouched apart from reporting.
- A lifetime "banners refused" counter or a "didn't work here, retry" button: the owner left both out.
- A greyed toolbar icon when Bouncer is off: not asked for; a possible follow-up.
- A framework. The pages stay plain DOM via `src/pages/dom.ts`'s `h()`.
- Store listing copy, screenshots, or promo tiles.

## Anti-goals

- **Never overclaim.** The popup must not say "refused" or "banner gone" when Bouncer could not verify
  it. `dismissed_unverified` reads "Refused (not confirmed)", never "Refused ✓".
- No network loads from extension pages. That means system fonts and no CDN, as today.
- No "AI-generated website" look: no gradients, glassmorphism, emoji headings, or hero copy.
- No scary bouncer. The icon and copy stay playful.

## Constraints

- MV3, Chrome ≥ 138. `src/core` stays platform-free (`scripts/check-core-imports.ts`); Chrome calls go
  through `src/platform/chrome/*`.
- Settings are read-modify-written via the queued `changer` in `src/pages/settings/controls.ts`. The
  popup becomes a second writer, so the changer moves to a shared module and both pages use it. Each
  change still reloads from storage, so the two pages can't clobber each other's fields.
- Existing tests (vitest unit and browser, Playwright e2e) keep passing. New behaviour gets tests in the
  same style.

## Approaches considered: where the popup's per-page result comes from

- **A. The background keeps a per-tab record (chosen).** The background already sees every decision
  per tab (it sets the ✓/AI badge in `marked()` and resets the tab in `hello()` via
  `arbiter.topDocument`). It keeps a small record per tab in `chrome.storage.session` so the record
  survives a service-worker restart. The popup asks for it with one new message. This is exact for this
  tab and this page load, and it can tell "none found" apart from "off here" and "working".
- **B. The popup searches the 24 h decision log by URL.** Rejected. It's wrong with the same URL in two
  tabs or after in-page navigation. It also can't say "no banner", because pages without a banner are
  never logged.
- **C. The popup asks the page's content script.** Rejected. It fails on pages without the content
  script and races in-flight work.

## Design

### Icon

- Copy `icon-10.svg` into the repo (`assets/icon.svg`; the path is the builder's call) as the single
  source.
- Generate `icon-16/32/48/128.png` from it with a small script that uses the repo's Playwright Chromium
  (a render script already exists at the scratchpad path in the brainstorm. Rewrite it as
  `scripts/icons.ts`). Commit the PNGs; the build copies them. *My call:* commit the outputs rather
  than rasterise during every build, so builds don't need a browser.
- Manifest: `icons` {16, 32, 48, 128} and `action.default_icon` {16, 32}.
- The popup and settings header show the same SVG.

### Per-tab page status (background)

A `PageStatus` record per tab, keyed by tabId, in session storage:

```
{ documentId, site, state, entry? }
state: "working" | "none_found" | "handled" | "off_site" | "off_global" | "unsupported"
entry: the latest LogEntry fields the popup shows: path, rule, outcome, reason, clicked, t.
```

- `hello()` from a tab's top frame resets the record whenever its `documentId` differs from the stored
  one. *My call:* compare documentIds directly rather than rely on `arbiter.topDocument()`'s return,
  which is false when autoconsent's init reached the arbiter first. It sets `off_global`/`off_site` from `enabledFor`, otherwise `none_found`. *My call:*
  "none found" is a live state meaning "none so far". Late banners update it, so the popup's wording is
  "No cookie banner found" with no claim of finality.
- When a decision from **any frame of the tab's current top document** is logged or patched, the record
  takes that entry and `state: "handled"`. Child frames count because autoconsent refuses CMPs that
  live in iframes (Sourcepoint, TrustArc) and already badges the whole tab for them (`succeed()` in
  `autoconsent-bg.ts`). The popup must never contradict the badge. There are two hook points:
  `marked()` and the log calls in `background-app.ts` for the own path, and `logAdd`/`logPatch`/`succeed`
  in `autoconsent-bg.ts` for autoconsent. *My call:* if several entries land for one page, a
  dismissed entry beats a non-dismissed one, ties go to the latest, and `not_consent` never wins. *My call:* entries with outcome `working`/`deferred` show
  as "Working…".
- `onTabRemoved` deletes the record.
- A top-frame commit (`webNavigation.onCommitted`, frame 0, not a prerender; the `webNavigation`
  permission) deletes a record for any other `documentId`, queued with the tab's hello and log
  updates. Pages with no hello (`chrome://`, the Web Store) and back/forward-cache restores (no new
  hello) then read as `null`, not as the last page's result. A commit for the document on record is
  a no-op, so a hello may come before or after its commit.
- New message from extension pages: `{ type: "pageStatus", tabId }` → `PageStatus | null`. Any
  other sender gets `null`. The popup also treats a record whose `site` isn't the tab's as `null`.
  `null` (no hello ever came: `chrome://`, the Web Store, a page loaded before install) renders as
  "Bouncer can't run on this page" when the URL isn't http(s), and otherwise as "Reload the page to let
  Bouncer check it".

### Popup

`manifest.action.default_popup = "popup.html"`. The `onActionClicked` → open settings handler is
removed, because Chrome does not fire `onClicked` when a popup is set. The new page goes in
`PAGE_SOURCES`, with its source in `src/pages/popup/`. It's about 320 px wide.

Layout (approved mockup "B with Dark Reader's top row"):

```
[logo] Bouncer
[ ✓ nytimes.com          ] [ On | Off ]
  Click to turn off for this site
Cookie banner      Found
Result             Refused ✓
Method             On-device AI
Clicked            "Reject all"
Time               1.2 s
(model note, only when needed)
                         Settings →
```

- **Site button**, top left: toggles the active tab's site in `disabledSites`. It shows `✓ host` when
  on, and the host struck through with `✕` when off. A hint underneath says what a click does.
  Disabled when the tab has no site (non-http).
- **On | Off** segmented control, top right: `settings.enabled`. When it's Off, the site button is
  dimmed but still clickable, and the hint reads "Off everywhere".
- **Rows**, by state:
  - `handled`: Cookie banner "Found"; Result; Method; Clicked (first clicked text, if any); Time
    (`t.gone - t.found` or `t.decided - t.found`, omitted if unknown).
  - `none_found`: Cookie banner "None found".
  - `working`: "Working…".
  - `off_site`/`off_global`: Cookie banner "Not checked".
- **Result wording** from `Outcome`: `dismissed`/`dismissed_late` → "Refused ✓" (green);
  `dismissed_unverified` → "Refused (not confirmed)"; `dismissed_close` → "Closed it" ;
  `dismissed_agreed` → "Agreed to dismiss" (amber: it accepted cookies); `no_option` → "Couldn't
  refuse: no way to say no"; `unsure` → "Couldn't refuse: unsure"; `failed` → "Couldn't dismiss it";
  `model_unavailable` → "Needs the on-device model". `not_consent` never appears as a result.
- **Method** from `path`: `autoconsent` → "Known banner (autoconsent: <rule>)"; `learned` → "Learned
  rule"; `heuristic` → "Bouncer's rules"; `ai` → "On-device AI".
- **Model note** (amber strip): shown only when `AiStatus.state` is downloading, downloadable, or
  unavailable, with a "Settings →" link. *My call:* no percentage. `AiStatus` carries none, and
  attaching a download monitor from a popup that lives for seconds rests on unverified behaviour. The
  wording: downloading → "On-device model is still downloading. Until it's ready, only known banners
  are refused."; downloadable → "On-device model isn't downloaded. Until it is, only known banners are
  refused. Download it in Settings."; unavailable → "This device can't run the on-device model; only
  known banners are refused." The popup never starts a download, because it would die when the popup
  closes. Read status via the existing `status` op; don't duplicate model code.
- After a toggle, the popup re-renders from storage. The page itself is not reloaded. *My call:* show
  "Reload the page to apply" under the rows after any toggle, because settings are read at `hello`.
- **Settings →** opens the settings page with `?site=` as the old click handler did, then closes the
  popup.

### Settings page

Restyle to the approved mockup: a single 680 px column on a warm off-white background, with grouped
white cards with dividers, small uppercase section labels, and system fonts. Light and dark via
`light-dark()`/`prefers-color-scheme`. Sections in order:

1. **Header**: logo, "Bouncer", the same On | Off segmented control as the popup.
2. **When a banner…**: three rows, each a title, a one-line explanation, and a `<select>` on the right:
   offers only Close (`closeAction`), offers no way to refuse (`agreeToDismiss`; the explanation warns
   that agreeing accepts cookies), can't be dismissed (`onFailed`).
3. **Ignored sites**: a list of `disabledSites` with Remove per entry, plus an add box. Input is
   normalised with `siteOf` after a URL round-trip, so `https://www.x.com/path` → `x.com`. Invalid and
   duplicate input is rejected inline. The old "Disable on this site" checkbox goes away; the popup
   replaces it. `?site=` is still accepted, and that site's row is highlighted if present.
4. **On-device model**: the existing status/download UI, plus the `keepModelWarm` switch.
5. **Learned rules**: each rule as a readable summary with Forget (the existing `rules.ts` behaviour).
6. **Activity, last 24 hours**: a simple list (site · AI/Rule chip · result in the popup's wording ·
   time). "Show details" reveals the existing 11-column table, and Export JSON stays.

Fold in `backlog/open/settings-page-polish.md`: show raw unknown outcomes; validate `?site=`; per-section
error handling, so one failing section doesn't blank the page; derive "24 hours" from
`LOG_RETENTION_MS`; one shared stylesheet for popup, settings, and onboarding. Move that backlog item to
done when finished. The "owner check" in it stays the owner's.

Onboarding picks up the shared stylesheet and icon; its content is unchanged.

## Left to the builder

File and module names; how the per-tab record hooks into the existing log/patch paths; the exact CSS;
test split between unit and e2e; whether `PageStatus` writes are debounced.

## References

- Mockups: `.superpowers/brainstorm/47485-1795201068/content/popup-v2-icons.html` (popup) and
  `settings.html` (settings). These files are local and gitignored.
- Icon source: `.superpowers/icons/icon-10.svg`.
- Main spec: `docs/superpowers/specs/2026-10-22-bouncer-design.md`.
