---
type: change
created: 2026-10-23
---

# Let Bouncer's own path refuse when autoconsent's opt-out didn't

On cmu.edu, expedia.com, irishtimes.com and decathlon.com, seen from a US IP on 2026-10-23, autoconsent's
unmodified rule (OneTrust, Shopify) closes the banner. Its self-test then fails, and Bouncer logs
`failed self_test_failed`. On cmu.edu, after the opt-out, `OptanonConsent` had `groups=C0001:1,C0003:1,C0002:1,
C0004:1`: every category was still on. The banner is gone, so this looks like success to the user, but nothing
was refused. On a US OneTrust *notice*, autoconsent's opt-out ends with a close, and in an opt-out regime that
leaves the defaults on.

Spec §2b gives autoconsent priority, and once it has claimed the page Bouncer's own path stands down. Bouncer's
own path would have opened "Review Cookie Settings", switched the optional toggles off, and saved.

This is a decision for the owner: whether a failed autoconsent self-test should hand the page back to the own
path, for example to re-open the CMP's settings through its persistent "Cookie settings" link. It would change
§2b. Until then the `failed` log entry is truthful.

Also redis.io and twilio.com (2026-10-27): their TrustArc banner has no reject button, so
autoconsent's TrustArc-top runs its intermediate opt-out. It hides the banner, opens the
preference centre, and reports success, but nothing in autoconsent 16.59 finishes it. Bouncer
now logs `failed opt_out_unfinished` at once and puts both back on show (commit 7e2f214). Bouncer's own
path could finish it in the open centre ("Required Only"), if this change is made.

**The TrustArc part is done (2026-11-24).** The owner approved it: a top-frame `opt_out_unfinished`
hands the page back to the own path, which refuses in the open centre (ibm.com/consulting/neudesic:
"Accept required", verified live). The spec change is in
`backlog/open/apply-hand-back-spec-amendments.md`. On twilio.com the hand-back happens, but the own
path clicks a category's "No" rather than "Decline all" (see
`backlog/open/chooser-picks-a-category-no-over-decline-all.md`). redis.io no longer shows the
intermediate case from this IP: TrustArc-top now refuses there itself.

**Still open: the `self_test_failed` case** (OneTrust and Shopify closing a US notice, above). It
is not handed back; that needs its own decision.
