---
type: bug
created: 2026-10-23
---

# A stored log entry that isn't an object wedges the decision log

`DecisionLog.read()` (src/core/log.ts) now treats a stored non-array as empty, but a stored *array* with a
non-object element, such as `[null]`, still throws on `e.at` for every read and write. The log then stops
recording until storage is cleared. Only a bug or manual tampering can store such a value, because the pages
never write the log. Fix it the same way: drop elements that aren't entries when reading, and let the next
write repair the array.
