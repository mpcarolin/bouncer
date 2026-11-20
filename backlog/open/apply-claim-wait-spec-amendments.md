---
type: change
created: 2026-10-28
---

# Apply the spec amendments for the claim wait that ends at autoconsent's look

The owner asked for the claim wait to have no fixed length: Bouncer should act as soon as
autoconsent has shown it can't handle the banner and the model has answered. That is built (see
`backlog/done/replace-the-claim-wait-with-autoconsents-own-look.md` for the measurements behind
it). The implementer doesn't edit the spec, so these amendments are for the owner. Each gives the
section, the text as it stands, and a proposed replacement.

**§2b, "Bouncer waits before claiming".**

Old: "It waits up to 1.5 s after finding a candidate, and stops early if autoconsent's `report`
messages show its detection has ended (no CMP found, retries used up). Each autoconsent pass
takes at least 500 ms plus a DOM change, so in practice the wait is usually the full 1.5 s."

New: "It waits until autoconsent has looked at the page as Bouncer found it and recognised
nothing."

- **What counts as a look.** A look is one autoconsent detection pass in the top frame. It
  counts if it began at or after the candidate's `since`: the time of the last DOM change the
  watcher saw before the pass that found the candidate, or when watching began. From then on
  the page was as found, so that look saw the banner.
- **How the background knows a look has ended.** autoconsent announces a recognition
  (`cmpDetected`) but never that a look found nothing. So the background follows each look,
  from the `report` that counts it in `findCmpAttempts`. It then pings autoconsent with
  `measurePerformance`, part of its protocol, which autoconsent answers with a `report`.
  - The page runs one task at a time.
  - A look's rules run without a break, except for their `eval`s, which the background answers
    and counts.
  - So once every ping and every eval has been answered and no `cmpDetected` has come, the
    look has ended without recognising anything. The background then tells the top frame
    `acLooked`, with the time the look began.
  - autoconsent's heuristic rule is the only one that waits on a timer while detecting, and it
    is off.
- **Other ends to the wait.**
  - autoconsent's detection ending (`acDetectionEnded`) also ends the wait.
  - `acDetected` stands Bouncer down, as before.
  - `CLAIM_WAIT_MS` (1.5 s, from the start of the run) is only a safety net, for an
    autoconsent that never looks.
- **Logging.** The entry notes how the wait ended, and how long after the candidate was found:
  `claim_wait:autoconsent_looked:<ms>`, `claim_wait:autoconsent_ended:<ms>` or
  `claim_wait:timed_out:<ms>`.
- **Accepted race.** If autoconsent recognises a CMP only on a later look, for example because
  the CMP's script runs after its dialog shows, Bouncer may claim first and handle the banner.
  The atomic claim still lets only one of them act.

**§2b, "The gate and labelling run in parallel during the wait".** No change. Bouncer acts once
both the wait and the verdict are done, whichever is later.

**§2b, "Expected latency, to be measured".** Old: "the reject path: ~1.5–2 s after the banner
appears". New: "the reject path: as soon as the model answers (the gate takes ~0.44 s once the
model is loaded) or autoconsent's look ends, whichever is later". The settings path's estimate
drops by the same ~1 s.

**Implementation notes, if the spec lists messages or notes.**
- The background sends autoconsent `measurePerformance`.
- It sends Bouncer's content script `acLooked { startedAt }`.
- The `claim_wait:*` notes join the log's notes.
