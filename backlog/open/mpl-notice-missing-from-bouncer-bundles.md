---
type: bug
created: 2026-10-23
---

# No MPL-2.0 notice in Bouncer's own bundles

`background.js` and `content.js` contain code from @duckduckgo/autoconsent (MPL-2.0): `filterCompactRules`,
`evalSnippets` and the heuristics. But scripts/build.ts puts the LICENSE only beside the vendored
`vendor/autoconsent/` bundle. Before a Store release, add the MPL notice where the covered code ships: a
header in the bundles, or a notice file at the build root that names which files carry MPL code and where its
source is. Not needed for dogfooding. (Found by the phase-1 whole-branch review.)
