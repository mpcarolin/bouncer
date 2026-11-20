---
type: change
created: 2026-10-27
---

# Apply the spec amendments from the live-site fixes (Task 24)

Task 24 (commits 1330e9d..b83e252) changed behaviour the spec
(`docs/superpowers/specs/2026-10-22-bouncer-design.md`) still describes the old way. The
implementer doesn't edit the spec, so these are for the owner to apply. Each one gives the
section, the sentence as it stands, and a proposed replacement.

**§0, "Absent" list (submit controls).**
Old: "any submit-type control with a non-null `.form`, with or without an `action`: a `<button>`
with no `type`, `type=submit`, and `<input type=submit>` or `type=image`. Submitting reloads or
navigates."
New: move it to "Clickable, with a guard": "a submit-type control with a non-null `.form`. Bouncer
cancels the form's native submission. A `submit` listener, registered last at the end of the
event's path, calls `preventDefault()` if nothing else did, so the page's own submit handlers run
first and see `defaultPrevented` false. A cancelable `navigate` backstop covers a handler that
stops propagation, and stays armed for `SUBMIT_GUARD_MS` (500 ms). When the guard had to cancel,
the log notes `submit_guard:cancelled`. `type=reset` stays absent."
Also in §0: "the control is absent if any ancestor is a link that would navigate (by these same
rules) or a submit control" should become "…is a link that would navigate, or a reset control. A
submit ancestor makes the click guarded, not absent."
And in Known limitations: "Banners whose buttons are form submits are left alone (§0), and logged
with that reason" should be deleted.

**§0, "Never interfere with the user" → Focus.**
Add: "Bouncer focuses the control for its click, as a user's click does, and puts focus back
straight after, in the same task. It blurs the control if nothing had focus. Some pages tell their
buttons apart by `document.activeElement` (ons.gov.uk). It never moves focus away from a field
someone may be typing in."

**§1, Opt-out and verification.**
Old: "When `optOutResult` has `scheduleSelfTest: true`, the background sends `selfTest`."
New: "When `optOutResult` succeeds, the background waits, under the same deadline, for the
document's `autoconsentDone`. It then sends `selfTest` (if `scheduleSelfTest` was set) or logs
`dismissed (unverified)`. A stage that reports `optOutSucceeded` instead is intermediate, which
in autoconsent 16.59 only TrustArc-top can be, and nothing finishes it. It is `failed`
(`opt_out_unfinished`) at once, and put back."

**§2a, Find a candidate.**
Add after the first paragraph: "In-flow banners (GOV.UK style) also qualify. These are elements in
the normal flow whose own `id`, `class` or `aria-label` names a cookie, consent or gdpr banner.
Their text must carry consent wording, not privacy wording alone. They must sit outside `main` and
`article` (and those roles) and contain none of them. And they must be within a viewport's height
of the top or the bottom of the document."

**§2e, labelling, between steps 3 and 4.**
Add: "A button or link that autoconsent's regex leaves unclassified, whose text pairs a necessary
term with an "only" word ("Proceed with necessary cookies only", "Nur notwendige Cookies"), is
`reject`, from a rule. It doesn't qualify if the necessary term is negated ("non-essential"), or
if any of its texts names everything or is accept-all."

**§2e step 2, Close pattern.**
Add `hide` beside close and dismiss, in the same anchored form. "Hide", "Hide this message" and
"Hide the cookie message" are close; "Hide details" isn't.

**§2g, Verified dismissed.**
Add: "After a refusal, a banner that stays and now shows a close control it didn't have just
before the refusal's click (GOV.UK's "You've rejected additional cookies… Hide") is a
confirmation. With Close set to click, that control is clicked once and verification carries on
from that click. With "leave it", the outcome is `dismissed (unverified)`, noted
`confirmation:left`."
