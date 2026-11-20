---
type: change
created: 2026-10-23
---

# A newsletter modal could pass as the settings panel

The settings hop (Task 15) takes a new element as the settings panel when it has toggles *or* consent wording.
Consider a OneTrust-style banner that vanishes on its "Settings" click while a GDPR newsletter modal appears
with an "I consent…" checkbox and "No thanks" (a regex reject). That modal could be treated as the panel and
refused. The final review rated this low risk. Excluding panels that contain text inputs was considered and
rejected, because OneTrust vendor lists carry a search input. A narrower test might be one of these:
- the panel appears within the hop's window, *and* shares a CMP container or prefix with the banner;
- the panel holds a toggle.
