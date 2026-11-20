---
type: bug
created: 2026-10-23
---

# Benchmark page: small fixes

From the Task 23 review (src/core/bench.ts, src/pages/bench/):

- A non-boolean gate answer scores as consent, and an unchecked label map is accepted. The pipeline treats both
  as `model_error` (bench.ts around lines 117 and 127). Score them the same way.
- p90 is tested only where it equals the max. The "n of total" progress text isn't asserted.
- A run with no calls reports 0 where null ("no data") is meant.
- The bench times the gate and the labeller one after the other, but the pipeline runs them together. Say so
  in the page header, or run them in parallel.
- The model status isn't refreshed after a run.
