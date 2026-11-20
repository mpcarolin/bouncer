---
type: bug
created: 2026-10-23
---

# autoconsent's per-tab state grows with every child frame

AutoconsentHost's `ac:<tabId>` session record gains a frame entry for every child-frame `init` and doesn't
prune it within a page. Pages that rotate ad iframes grow it for as long as the page stays open, and the whole
record is read and written on every tab step. Prune the entries of frames whose documents are gone: an `init`
for a frameId that already has an entry replaces it, and frames with no opt-out in flight can be dropped
after some idle time. (Phase-1 whole-branch review.)
