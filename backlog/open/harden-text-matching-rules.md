---
type: change
created: 2026-10-22
---

# Harden the §0 text-matching rules

The design spec (`docs/superpowers/specs/2026-10-22-bouncer-design.md`, §0 and §2e step 3)
defines which button wording counts as accept-all, refusal, save or settings. Rounds 6–10 of
the adversarial spec review found a new edge in these rules nearly every round. On 2026-10-22
the owner decided to stop refining them in the spec and to settle them with unit tests during
the build instead. Start from the spec's test-case lists. autoconsent ships
`data/labelled-button-texts.csv` (about 7,000 labelled button texts), a ready-made corpus to
test against.

Open cases from round 10, not yet reflected in the spec:

- **The "everything" rule lives in the wrong place.** §2e step 3 treats a save candidate with a
  whole word meaning "all" as accept-all, but only on panels with toggles. §0's own accept-all
  definition doesn't catch "Confirm all", "Apply all", "Select all and save" or "Alle auswählen
  und speichern", although §0 lists them as accept-all test cases. Move the rule into §0 so it
  covers every button and link.
- **That rule strips real refusals.** "Alle ablehnen und speichern", "Tout refuser et
  enregistrer", "Rechazar todo y guardar" and "Reject all and save" become accept-all. Because
  they don't count as a vetoed reject, the flow can fall through to Close. Exempt text with a
  refusal or negation term, or that the regex classes as reject. Say explicitly that the
  allow-list beats this rule, so "Save all my choices" works.
- **Two §0 sentences disagree.** One says a regex reject or settings label stands unless an
  *anchored* `ACCEPT_PATTERNS` entry matches; the other says any accept-all list hit counts.
  Examples:
  - "i accept only necessary cookies" (regex reject) matches the unanchored
    `/i (accept|allow)( all)?/`.
  - "Cookies auswählen" and "Auswählen" (regex settings) match the anchored German accept
    pattern.

  Both fail safe, but cost coverage. Let the veto-lifting terms (groups 1 and 3) override
  unanchored hits. Add "cookies auswählen" to the allow-list, or accept the loss.
- **Diacritic folding.** NFD doesn't fold ø or ß, so keep "nødvendig" in the term list as it
  is, and fold both the terms and the text.
