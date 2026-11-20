---
type: bug
created: 2026-10-23
---

# Settings and onboarding pages: small fixes

From the Task 21 review and the final review. None of them affects dogfooding much:

- The log table renders "undefined" for an entry whose outcome isn't in `OUTCOMES` (a malformed or future
  entry). Show the raw value instead.
- A `?site=` value that parses but isn't a hostname can be stored (src/pages/settings/controls.ts, around line
  74). Validate it with a URL round-trip. Today only the background's `siteQuery` produces the value.
- Attaching to a running download that Chrome refuses shows "download_error:NotAllowedError" under "still
  downloading". A rejected download shows "couldn't read status".
- The click handlers in rules.ts and log-table.ts have no error handling, and one failing section in
  render.ts's `Promise.all` leaves the page empty with an uncaught error.
- The empty-log text hard-codes "24 hours"; derive it from `LOG_RETENTION_MS`.
- onboarding links ../settings/style.css. Share one pages stylesheet.
- Owner check: in real Chrome, open the settings page while the model is `downloading` and confirm that
  `create()` with a monitor attaches to the running download.
