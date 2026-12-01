---
type: change
created: 2026-11-24
---

# Apply the spec amendments for handing an unfinished autoconsent opt-out back to the own path

The owner approved it: when autoconsent's opt-out ends `failed opt_out_unfinished` (TrustArc-top's
intermediate opt-out, which opens the preference centre and leaves it), the page goes back to
Bouncer's own path, which finishes the refusal in the centre now open. It is built (see
`backlog/open/fall-back-to-own-path-when-autoconsent-cannot-refuse.md`). The implementer doesn't
edit the spec (`docs/superpowers/specs/2026-10-22-bouncer-design.md`), so these amendments are for
the owner. Each gives the section, the text as it stands, and a proposed replacement.

**§2b, "autoconsent has priority".**

Old: "If `cmpDetected` has arrived *from the top frame* for this page, Bouncer's path stands down
for the whole page (`deferred`)."

New: "If `cmpDetected` has arrived *from the top frame* for this page, Bouncer's path stands down
(`deferred`), for the whole page unless autoconsent hands it back (below)."

**§2b, new bullet after "The claim lasts for the whole page".**

"**An unfinished opt-out hands the page back.** When autoconsent's top-frame opt-out ends `failed`
with reason `opt_out_unfinished` (§1: the rule is one stage of several, and nothing will run the
next), the arbiter releases the page (owner back to none) and marks it handed back: autoconsent
never takes it again: a later `popupFound` gets no `optOut` (logged `deferred`, noted
`popupFound after hand-back`), and a later top-frame `cmpDetected` sends the own path no
`acDetected`, which it would ignore anyway once handed the page. The top frame's `acOutcome { outcome: failed, handedBack: true }`
goes out after the release, so Bouncer's claim can be granted.
- The own path, which had stood down, looks at the page afresh. A run in hand when the hand-back
  arrives still ends `deferred`: autoconsent had the page when it was judged.
- It first takes autoconsent's styles (`style#autoconsent-prehide`, `style#autoconsent-css-rules`)
  off the page, so it sees the UI the rule opened. With "If dismissal fails" set to "put it back",
  they stay off, as after any autoconsent failure (§1). With "keep it hidden", the same style
  elements go back where they were unless the own path dismisses the banner: when its decision is
  anything else, or when its 20 s watch from the hand-back ends with no decision. autoconsent's
  hiding then stays, as "keep it hidden" has always meant, and the own path keeps hidden what it
  touched (§3).
- It skips the claim wait: autoconsent is done with the page.
- A candidate is judged only once nothing covers it (a click at the middle of its on-screen part
  lands in it) and it has stayed as reported for `HANDBACK_SETTLE_MS` (1 s). A banner under the
  centre's veil waits; a centre still rendering is judged once it has settled.
- Its entry is the own path's own, noted `autoconsent:handed_back`; autoconsent's entry stays
  `failed opt_out_unfinished`. If the own path fails too, its `failed` is handled as any other
  (§3). Other autoconsent failures, and an unfinished opt-out in a child frame, keep the page
  autoconsent's."

**§1, "Opt-out and verification", Results.** Add after the `failed` bullet: "An intermediate
stage's success with nothing to finish it (`optOutSucceeded` in place of `autoconsentDone`) is
`failed` with reason `opt_out_unfinished` at once, and in the top frame hands the page back to
Bouncer's own path (§2b)."

**§3, "deferred" row.** Old: "autoconsent owns the page; Bouncer stood down (§2b)". New:
"autoconsent owns the page; Bouncer stood down (§2b). If autoconsent hands the page back, the own
path's later decision is logged as its own entry."

**`docs/superpowers/specs/2026-11-20-popup-settings-icon-design.md`, the page record (the bullet
"When a decision from any frame of the tab's current top document is logged or patched").**

Old: "*My call:* if several entries land for one page, a dismissed entry beats a non-dismissed one,
ties go to the latest, and `not_consent` never wins."

New: "*My call:* if several entries land for one page, a dismissed entry beats a non-dismissed one,
a `deferred` entry never replaces one that is not in flight (`working` or `deferred`), ties go to
the latest, and `not_consent` never wins. (A deferral can be logged after the other path has
already failed: the popup keeps the failure rather than going back to "Working…".)"
