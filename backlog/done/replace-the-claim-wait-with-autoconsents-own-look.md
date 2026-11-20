---
type: change
created: 2026-10-28
---

# Replace the 1.5 s claim wait with autoconsent's own look

Before Bouncer's own path claims a page, it waits up to `CLAIM_WAIT_MS` (1.5 s) after finding
its candidate, so autoconsent has priority (spec §2b). The wait ends early only when autoconsent
detects a CMP (`acDetected`) or reports that its detection has ended (`acDetectionEnded`). The
owner wants no fixed wait: Bouncer should act as soon as autoconsent has shown it can't handle
the banner, and the model has answered.

## What was measured (2026-10-28)

Measurement setup: the 41 live sites from the phase-1 survey, one headless Chromium run each
from the US, on the e2e build (mock model). The background timestamped every top-frame
autoconsent message: each detection pass ("look") starts with a `report` whose
`findCmpAttempts` goes up, and each recognition is a `cmpDetected`. It also logged when Bouncer
found its candidate. All times below are relative to that find.

- **autoconsent handled 30 sites.** On 25 it recognised the banner before Bouncer had found
  anything. On the other 5 it recognised it on the first look that began after Bouncer found
  the banner:

  | Site | ms after the find |
  |---|---|
  | cmu.edu | 12 |
  | deezer.com | 281 |
  | arduino.cc | 372 |
  | sparkfun.com | 460 |
  | redis.io | 534 |

- **The AI handled 8 sites:** monzo, bankofengland, iubenda, ons, ovhcloud, parliament,
  revolut and scaleway.
  - autoconsent's first look after the find began 2–512 ms after it and recognised nothing.
  - Bouncer waited the full wait on every one (1504–1515 ms).
  - autoconsent's detection had not ended on any of them 9 s after load. It retries up to 20
    times (`detectRetries`), at least 500 ms apart.
  - So waiting for "autoconsent is done" would cost 10 s or more.
- **A look recognises fast.** From a look's start to its `cmpDetected`:
  - 28 of 30 took 16 ms or less;
  - britishmuseum.org took 236 ms;
  - ieee.org took 1504 ms (Bouncer had found no candidate there).

The probe is `probe-timing.mjs` in that session's scratchpad. It is not kept.

## Proposed change

autoconsent, unmodified, announces a recognition at once and announces each look's start, but
never "this look found nothing". Its next look's start proves that, but comes 0.7–1.5 s after
the find, which barely beats the wait. So:

- Bouncer acts when both have happened, whichever is last:
  - autoconsent has started a look in the top frame since the candidate was found, with no
    `cmpDetected` from it;
  - the verdict is ready: the model's answers, the fast path's or a learned rule's.
- `acDetected` still stands Bouncer down, and `acDetectionEnded` still counts as autoconsent
  having looked.
- The background relays look starts to the top frame (from the `report` it already receives),
  as it relays `acDetectionEnded` now.
- **One safety net.** If autoconsent never looks (its script failed to start, or isn't in the
  frame), something must end the wait. The background sees autoconsent's `init` from each
  frame:
  - no `init` means don't wait for autoconsent at all;
  - after an `init`, a cap applies, which only fires if no look follows.

  Every measured site looked within 0.52 s of the find.
- **The race this accepts.** If the verdict lands while a slow look is still running (the
  236 ms and 1504 ms cases), Bouncer claims first and handles a banner autoconsent knows. The
  background's atomic claim still lets only one of them act.

On the 8 AI sites this would have Bouncer act as soon as the model answers once the model is
loaded, instead of 1.5 s after the find. The gate question takes about 0.44 s (spec); the
labeller's latency is unmeasured. Learned-rule replays and the fast path need no model, so they
would act at autoconsent's look: 2–512 ms after the find.

## Spec amendments for the owner

§2b, "Bouncer waits before claiming", and the "Expected latency" bullet below it, would change
to the rule above. `CLAIM_WAIT_MS` would become the safety-net cap only.

## Built (2026-10-28, uncommitted at the time of writing)

Built as proposed, with two refinements:

- **How the end of a look is learned.** The background pings autoconsent with
  `measurePerformance` when a look starts and after answering each of its evals. A look has
  ended recognising nothing once every ping and every eval has been answered and no
  `cmpDetected` has come. The background then sends the top frame
  `acLooked { startedAt }`.
- **Which looks count.** A look counts if it began at or after the candidate's `since`, not
  only after the find. `since` is the last DOM change the watcher saw before the pass that
  found the candidate, or when watching began. On a page that has stopped changing, autoconsent
  never looks again, so a look that came just before Bouncer found an unchanged banner has to
  count.
- **The safety net.** `CLAIM_WAIT_MS` remains as the safety net.
- **Logging.** Each entry notes `claim_wait:<how>:<ms after the find>`.

The same 41 live sites after the change (mock model, so the wait alone):

- **The 8 AI sites.** Bouncer claimed 11–550 ms after the find, against 1504–1515 ms before:

  | Site | ms |
  |---|---|
  | ons | 11 |
  | bankofengland | 19 |
  | scaleway | 24 |
  | parliament | 42 |
  | revolut | 209 |
  | ovhcloud | 313 |
  | monzo | 316 |
  | iubenda | 550 |

- **The 30 autoconsent sites.** All stayed autoconsent's: Bouncer took none of them.

Spec amendments: `backlog/open/apply-claim-wait-spec-amendments.md`.
