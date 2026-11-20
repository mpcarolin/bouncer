# Bouncer — design (phase 1: cookie consent)

Date: 2026-10-22. Status: draft for approval.

Bouncer is a Chrome extension that deals with cookie consent banners the moment they appear,
always choosing the option that gives the site the least data about you. It does as much as
possible with fixed rules and uses Chrome's built-in on-device model (the Prompt API, Gemini
Nano) only where judgment is needed.

Everything in this document was decided by the owner unless it is marked **(builder's call)**
(a call made during design that the owner hasn't explicitly confirmed) or listed under "Left to
the builder". Evidence comes from three throwaway spikes in `spike/` (see "Evidence" at the end).

## Why

Cookie banners interrupt every first visit, and the least-invasive choice is often buried
behind "Manage settings". The owner wants a tool they rely on every day, published on their
public GitHub and in the Chrome Web Store. Existing extensions in this space get poor reviews
for two reasons: they miss banners (false negatives), and they act on things that are not
cookie banners, such as hiding a chat widget (false positives). Bouncer has to be good at both.

Prior art (`spike/prior-art.md`): Gemini Nano has been pointed at cookie banners before (a
thesis project, CookieExtension; a Built-in AI Challenge entry, Agent Papaya). In both, the AI
picks the button, and both projects are unreleased or dormant. DuckDuckGo and Brave run LLMs on
consent popups only on their servers, to generate rules. Bouncer's distinguishing combination:
a mature rule engine first, then an on-device AI used as a *gatekeeper and labeller* (never the
decider), and silently working through settings panels to turn everything off.

## Goals

1. **Least data, actually recorded.** Bouncer refuses: it clicks reject, or opens settings,
   switches off every optional category and saves. Hiding a banner without answering it is
   not a success, because many US sites track by default until told no.
2. **Fast.** The goal is a banner gone **under 3 seconds** after it appears; faster is
   better. People landing on a page are usually reading before they get to the banner, and
   in the owner's POC testing most banners went in 0–2 s.
3. **No false positives.** Bouncer never hides or clicks anything that is not a cookie
   consent dialog. A missed banner is acceptable; touching a chat widget is not.
4. **Never get in the way.** Bouncer never interferes with scrolling, focus, typing or clicking.
5. **Private.** Nothing about the pages you visit leaves your machine. No server, no analytics,
   no network calls by the extension.

## Non-goals (phase 1)

- Newsletter modals, "get our app" banners, notification prompts, surveys, login walls,
  paywalls, age gates. These are later phases. In phase 1 the gatekeeper exists precisely
  to *leave these alone*.
- US "Do not sell or share my personal information" notices (for example theguardian.com/us).
  These are left alone in phase 1 (stretch goal below).
- Full function without the on-device model. The model is a hard requirement (see Constraints).
  Without it, only the paths listed in §2d under "Paths that act without the AI gate" run.
- Browsers other than desktop Chrome.

## Anti-goals (failure even if it "works")

- Hiding or clicking a non-consent element: chat widgets, login walls, age gates, site
  announcement bars.
- Ever clicking "Accept"/"Agree" on the user's behalf unless the user has turned that on.
- Any visible interference: scroll jumps, stolen focus, swallowed clicks or keys.
- Too slow to matter: a banner that sits there longer than a human would take to dismiss it.
- Sending page content anywhere.

## Constraints

- **Chrome's on-device model is required.** Documented requirements (checked 2026-10-22):
  Chrome 138+, macOS 13+, 22 GB free on the profile's volume (the model is deleted below
  10 GB), and a GPU with >4 GB VRAM or 16 GB RAM with 4+ cores. The first model download needs
  a user click on an extension page (a service worker cannot trigger it).
- **The README stays minimal during the build** (what it is, how to load it unpacked). The
  owner writes the real README at the end.
- **Do not publish hardware or performance costs in the README until they have been
  benchmarked by the project itself.** The numbers above are Chrome's, not ours.
- **Nothing is submitted to the Chrome Web Store** until the owner has used the extension in
  their own browser (loaded unpacked) for a while and is satisfied.
- Manifest V3. Content scripts on all URLs are unavoidable for this job; keep every other
  permission to the minimum.
- `@duckduckgo/autoconsent` is MPL-2.0: Bouncer can use any licence for its own code, but
  changes to autoconsent's files must be shared. Don't fork its files; wrap them.

## Stack

TypeScript, Vite, pnpm (same as the owner's `astragent` project). Manifest V3.
`@duckduckgo/autoconsent` (16.x) for the rule engine and the text heuristics.
Project licence: MIT **(builder's call)**.

## Architecture: two boundaries

**Owner's decisions:** from the start, the core of Bouncer is decoupled from
1. **the particular AI**, so that other providers, or other kinds of AI, can be swapped in
   later through interfaces; and
2. **the particular browser's extension APIs**, so that a later Firefox port is easier.

Phase 1 still ships Chrome and the Prompt API only. Nothing here asks for a second
implementation now; it asks that the first one sit behind the boundaries.

### The AI boundary

**The shape (builder's call, within that decision):**
- **The core never imports a provider.** Detection, the guards (§0), labelling order (§2e), the
  chooser (§2f), act-and-verify (§2g), learned rules (§2h), outcomes and the decision log
  depend only on an AI interface. The Chrome Prompt API appears only inside its provider.
- **The interface is task-level, not "send a prompt".** A different kind of AI (a small
  classifier, say) wouldn't take prompts at all. So the interface names the jobs the pipeline
  needs:
  - `status()`: available, needs download, downloading or unavailable, with a reason, and
    whether the provider runs on the device. The provider time-boxes it.
  - `isConsentDialog(banner)`: the gate (§2d).
  - `labelControls(banner, controlIds)`: §2e step 5, buttons and links only.
  - `corroborate(banner, control, label)`: the yes/no check (§2e).
- **Inputs and outputs are Bouncer's own types.** Inputs are the serialised banner (§2c) and
  control ids. Outputs are Bouncer's labels and booleans, wrapped in a result that is either
  an answer, a time-out or an error. The result also carries timing and cold/warm metadata for
  the decision log. No provider type crosses the boundary.
- **Prompts, schemas, sessions, cloning and warm-up live inside the provider.** They are
  specific to one model. LLM-based providers may share a small prompt-model helper
  (**builder's call**).
- **The rules that limit trust in the AI stay in the core, so they bind every provider:** the
  AI never labels toggles; AI-only `close` is never acted on; AI-only reject, save and settings
  need corroboration; no learning from AI-only clicks; every §0 guard runs on every click.
- **Phase 1 ships one provider:** Chrome's Prompt API, running in the service worker as
  described in "The on-device model". A mock provider exists for tests and is excluded from
  the Store build. One composition point picks the provider. There is no setting for it in
  phase 1.
- **The fixture benchmark runs against the interface,** so any future provider is scored on
  the same fixtures: gate accuracy, labeller accuracy and latency.
- **Privacy still applies.** A provider that sends page content off the device would break
  the "Sending page content anywhere" anti-goal. The interface doesn't prevent one, so adding
  one needs an explicit owner decision. `status()` reports on-device or not, and the settings
  page shows it.

### The browser boundary

**The shape (builder's call, within that decision):**
- **The core is plain TypeScript over the DOM and Bouncer's own interfaces.** Detection,
  serialisation, the guards, labelling, the chooser, hiding, verification, scroll handling,
  learned-rule replay and the arbiter's logic use web standards and never touch `chrome.*`
  directly.
- **A platform interface wraps the extension APIs the core needs:**
  - **messaging** between content scripts and the background, including replies to one
    specific frame (`tabs.sendMessage` with `frameId`, §1);
  - **storage** for settings, learned rules and the decision log;
  - **tab and page-lifecycle events**: navigation, so a claim lasts one page load (§2b), and
    tab close;
  - **opening extension pages**: onboarding and settings.

  Phase 1 has one implementation, for Chrome. Whether it uses `chrome.*` directly or the
  `browser.*` namespace through `webextension-polyfill` is a **builder's call**.
- **The background is written to survive being stopped.** Chrome runs it as a service worker,
  and Firefox's MV3 background is a non-persistent event page (unverified for current
  Firefox). Keep per-tab state (claims, pending results) somewhere that survives a restart, or
  make it safe to lose; don't depend on a long-lived global. This is needed in Chrome anyway,
  because the service worker is killed after ~30 s idle.
- **The manifest is generated per browser target by the build.** Phase 1 has only the Chrome
  target.
- **autoconsent is already cross-browser**: DuckDuckGo ships it in its own extensions. Only
  Bouncer's wiring around it goes through the platform interface.
- **The Prompt API is Chrome-only**, so it already sits behind the AI boundary. A Firefox port
  would need its own AI provider, and the AI is a hard requirement. Which provider is an open
  question for that port, not for phase 1.
- **Phase 1 does no Firefox work**: no Firefox build, no Firefox testing. Keeping
  `chrome.*` out of the core is the whole requirement.

## How a page visit works

### 0. Rules that apply to every click Bouncer makes

These apply to every click *Bouncer itself* makes: the no-model fast path, AI-labelled controls,
the settings hop, learned rules and "agree to dismiss". They do **not** cover autoconsent's own
clicks in §1. autoconsent clicks internally and reports no element, so its vendor rules are
trusted as they are (see §2d, "Paths that act without the AI gate").

**Every check reads each of a control's text sources separately:** visible text,
`aria-label` and `title`. A hit on any one source counts. Don't join the sources into one
string first: autoconsent's patterns are anchored (`^…$`), so a joined string such as
"Accept all Accept all cookies" matches nothing.

- **Never click an accept-all control.** Bouncer keeps two lists of patterns:
  - An **accept-all list.** It starts from autoconsent's `ACCEPT_PATTERNS` and adds
    accept-all phrasing in other languages, which autoconsent's regex misses ("Tillad alle",
    "Accepter alle", "Godkänn alla", "Hyväksy kaikki", "Acceptă toate", …), plus informal
    English ("Sounds good", "Yes, I'm happy").
  - The list also includes an **unanchored detector** for longer wording such as "Accept
    cookies and continue to site". It fires when a control has an accept, agree or allow verb
    (in any inflection), **and none** of these:
    - necessary, essential, only, selection, selected;
    - manage, settings, preferences, customi[sz]e;
    - not, don't, do not, without, no, refuse, deny, decline, reject, withdraw, disagree.

    "Consent" on its own is a noun ("Manage consent", "Consent settings") and doesn't trigger
    it.
  - **The detector never overrides a deterministic label.** It runs only on controls that
    §2e step 4 (autoconsent's regex) did *not* label reject or settings. A regex reject or
    settings label stands, unless an anchored `ACCEPT_PATTERNS` entry matches the same text.
  - **Accept-verb veto on regex reject and settings labels.** autoconsent's regex sometimes
    puts accept wording into those classes (checked with 16.59 under node): "Customise and
    accept all", "Allow all cookies and customise", "Accept and customize" and "Agree and
    customise" come out as `settings`, and "Doorgaan met aanvaarden" as `reject`. So a regex
    reject or settings control whose text contains an accept, agree or allow verb, or a
    translation of one (accepter, aanvaard, akzeptier, accetta, acepta, …), is vetoed
    (§2f removes it from the pool). The veto lifts only if the same text also contains a
    term from the detector's first or third exclusion group above (necessary-only, or
    negation/refusal). "Continue without accepting" and "Accept only necessary" still pass.
  - **Both exclusion groups need the same language coverage as the verb list,** or the veto
    blocks the most common "necessary only" buttons outside English. Add at least: nur,
    notwendig, essenziell, nécessaire, uniquement, sans, ohne, senza, solo, sin, alleen,
    noodzakelijk, zonder, endast, kun, nødvendig, required, minimal.
  - **Which text each check reads.**
    - The `ACCEPT_PATTERNS` part of the accept-all list runs on both the raw text and
      autoconsent's `cleanButtonText` output, since the patterns are written for cleaned text
      ("im ok with that"). A hit on either counts.
    - The verb, exclusion and negation checks run on raw text, lower-cased, with curly
      apostrophes normalised (’ → ') and whitespace collapsed. `cleanButtonText` strips
      apostrophes, so "don't" would become "dont" and miss.
  - **How terms match.** Short words and negations (no, not, don't, sin, sans, solo, nur, kun,
    ohne, senza, only, without, …) match as **whole words only**: as substrings, "no" would hit
    "now", and "sin" would hit "advertising" and "browsing", falsely lifting the veto or
    switching off the detector. Stems (notwendig, noodzakelijk, nécessaire, essenziell, and
    the verb stems such as akzeptier, aanvaard, accett) match at the **start of a word**.
    - Boundaries must be Unicode-aware. JavaScript's `\b` and `\w` are ASCII-only even with
      the `u` flag, so `\bsolo\b` misses "sólo". Use `(?<![\p{L}\p{N}])term(?![\p{L}\p{N}])`
      for whole words, and `(?<![\p{L}\p{N}])stem\p{L}*` for stems, with the `u` flag.
    - Fold diacritics before matching, so "sólo" matches "solo" (**builder's call** if
      Unicode boundaries alone prove enough). Group 1 includes "necesari" and "necessari"
      stems.
  - A **selection-saving allow-list:** "Save settings", "Save choices", "Accept selection",
    "Allow selection", "Accept selected", "Confirm my choices", "Save and accept" (OneTrust's
    preference-centre save, as in the nvidia-settings fixture), and similar.

  A control is accept-all if it matches the accept-all list **and does not** match the
  allow-list.
  - **Override:** if a control *already matches the accept-all list* and also contains a
    whole word meaning *everything* ("all", "everything", "alle", "tout", "todo", "alla",
    "kaikki", …), it is accept-all even if the allow-list matches too. "Accept all and save"
    and "Save & accept all" are accept-all.
  - "Reject all" and "Alle ablehnen" don't match the accept-all list, so the override doesn't
    apply to them. Whole-word matching keeps "Allow selection" from counting as "all".
  - Test cases:
    - **Accept-all:** "Accept all and save", "Save & accept all", "Accept cookies and continue
      to site", "Accept and continue browsing", "Accept all now", "Confirm all", "Select all
      and save", "Alle auswählen und speichern", "Apply all", and a control whose visible
      text is "Accept all" with `aria-label` "Accept all cookies". Also an icon-only "×" whose
      `aria-label` is "Accept and continue browsing": it is never clicked as Close.
    - **Vetoed (never clicked, though the regex says reject or settings):** "Customise and
      accept all", "Allow all cookies and customise", "Accept and customize", "Agree and
      customise", "Doorgaan met aanvaarden", "Doorgaan en aanvaarden", "Customize and accept
      now", "Customise advertising and accept".
    - **Not vetoed (regex reject, veto lifted):** "Nur notwendige Cookies akzeptieren",
      "Continuer sans accepter", "Alleen noodzakelijke cookies accepteren", "Accepteer alleen
      noodzakelijke", "Accetta solo necessari", "Aceptar solo necesarias", "Accepter
      uniquement les cookies nécessaires", "Nur essenzielle Cookies erlauben", "Accept
      required cookies", "Accept minimal".
    - **Not accept-all:** "Reject all", "Allow selection", "Save and accept", "Continue
      without accepting", "I do not accept", "I don't accept", "I don’t accept", "Do not accept cookies", "Continue without
      consent", "I do not agree", "Refuse consent", "Manage consent", "Consent settings",
      "Manage Consent Preferences".
  - **The accept-all guard applies to buttons and links only, never to toggles.** A toggle
    labelled "Allow analytics cookies" is still switched off in §2f.2.
  - Never click an accept-all control, or a control labelled `accept`. The one exception is
    "agree to dismiss" (§3).
  - An allow-list control may be clicked only as the save control in §2f.2, after the toggle
    re-read has passed.
- **Never click a "do not sell / share" button or link in phase 1** (see Non-goals).
  autoconsent's regex classes "Do not sell or share my personal information" as `reject`, so
  exclude it explicitly. **This doesn't apply to toggles:** a toggle-optout is switched *on* in
  §2f.2.
- **Never navigate the user away.** A control that would navigate is treated as absent.
  - **Clickable:**
    - a `<button type="button">`;
    - any other button whose `.form` is null. Use the `.form` property, not DOM ancestry,
      because the `form=` attribute can tie a button to a form elsewhere on the page;
    - a link with no `href`, or a `javascript:` href;
    - a non-button element with a click role.

    In every case, the control is absent if **any** ancestor is a link that would navigate
    (by these same rules) or a submit control, whatever sits in between. A `div role=button`
    inside `<a href="/privacy">` has no activation behaviour of its own, so `.click()`
    follows the ancestor link.
  - **Clickable, with a guard:** a link whose `href` is `#…`. At click time Bouncer adds a
    one-time listener **on the target element itself**. It calls only `preventDefault()`, and
    only on Bouncer's own click.
    - Because it's registered last on the target, the site's own listeners on that element
      run first, and see `defaultPrevented` as false. Delegated handlers (on `document` or a
      framework root) run after it and see `defaultPrevented` as true, so hash routers that
      check it there won't act. Log the guard's use, so dogfooding can attribute those
      failures.
    - Ancestors calling `stopPropagation()` can't skip it.
    - A target handler that calls `stopImmediatePropagation()` defeats this, and no listener
      can catch it. So the guard listener sets a flag when it runs. **Only if the flag is
      unset** after `.click()` returns does Bouncer compare `location.hash` and the scroll
      position, recorded before the click. It compares them synchronously, since a fragment
      jump happens during the click. If either changed, the outcome is `failed` (the backstop
      below). When the flag is set, `preventDefault` has already ruled out a jump. Scroll-lock
      libraries (`position: fixed; top: -Y`) restore the scroll position in the site's own
      click handler, so comparing unconditionally would turn a good dismissal into `failed`.
  - **Absent:**
    - any other link, or one with `target=_blank`;
    - any submit-type control with a non-null `.form`, with or without an `action`: a
      `<button>` with no `type`, `type=submit`, and `<input type=submit>` or `type=image`.
      Submitting reloads or navigates.
    - any `type=reset` control. It isn't a consent action.

      This may miss some home-grown banners, which is a known limitation. Log it as the
      decision's reason, so dogfooding shows how often it happens.
  - **Backstop:** if a click still starts navigation (a button that navigates via script),
    the outcome is `failed`. Never learn from it.
- **Types must match.** Reject, save, settings, close, acknowledge and accept labels are valid
  only on buttons and links. Toggle labels are valid only on toggles.
- **Never interfere with the user.**
  - Only call `.click()` on the chosen targets. No scrolling, and no event capture beyond the
    `#` guard.
  - **Focus:** record `document.activeElement` before the first click. If the flow moved focus
    into the banner or panel (focus traps are common), restore it afterwards with
    `focus({ preventScroll: true })`. autoconsent does the same around its opt-outs.

### 1. Known consent vendors: autoconsent's rule engine

autoconsent recognises the big consent platforms (OneTrust, Cookiebot, TrustArc, HubSpot,
Ketch, Termly, Cookie Information, Usercentrics, Didomi, …) and many specific sites.

**Configuration**
- `autoAction: null`. This is a change from the POC, which used `'optOut'`. autoconsent
  detects the banner and reports `popupFound` to the background; it does not act on its own.
  The background is the single arbiter for the tab (§2b). It sends `optOut` only if Bouncer's
  own path hasn't claimed the page. This closes the race in which both paths clicked on Vestas.
- `enablePrehide: true`: known vendors' banners are hidden immediately.
- `enablePopupMutationObserver: true` (as in the POC). With it, `waitForPopup` waits for DOM
  changes between retries, so late banners are still caught. It also makes `popupFound`
  possible up to ~100 s after load (§2b).
- `heuristicMode: 'off'`: unknown banners belong to Bouncer's own path.
- `enableCosmeticRules: false`: cosmetic rules hide without refusing, which breaks Goal 1.
  Those banners fall through to Bouncer's path.
- `enableGeneratedRules: true` **(builder's call)**: the generated `auto_*` site rules cover
  some home-grown banners, such as Dropbox and Deezer.
- If config is ever pushed again for a tab, it must keep `autoAction: null`.

**Opt-out and verification**
- autoconsent performs the opt-out, including multi-step settings flows.
- When `optOutResult` has `scheduleSelfTest: true`, the background sends `selfTest`.
  autoconsent never runs it unprompted.
- Results:
  - `optOutResult` succeeded and `selfTestResult` passed: `dismissed`.
  - `optOutResult` succeeded and the rule has no self-test: `dismissed (unverified)`. Bouncer
    doesn't try to check the banner itself. autoconsent's messages don't name the element, and
    its own hiding styles would fool a "gone" check.
  - `optOutResult` failed, `selfTestResult` failed, or Bouncer's own opt-out timeout expired:
    `failed`.

**Restoring after a failure.** autoconsent has no "un-hide" message. It un-hides its pre-hide
style only when an opt-out *finishes*, and its own safety timer skips un-hiding while an
opt-out is running. So on `failed`, if the user's setting is "put it back", Bouncer removes
`style#autoconsent-prehide` and `style#autoconsent-css-rules` itself.
- Do this in the frame that sent the messages, since autoconsent also runs in iframes. Send
  `chrome.tabs.sendMessage(tabId, msg, { frameId })` to Bouncer's content script there, and
  remove the styles from inside it. No `scripting` permission is needed for this.
- If autoconsent is still mid-opt-out when that happens, it may finish its clicks visibly.
  That's acceptable: it is still refusing.
- **A late `optOutResult` after a `failed` outcome:**
  - If it reports success, the log entry becomes `dismissed (late)`.
  - Bouncer itself doesn't re-hide anything. But autoconsent can: its `hide` steps re-create
    `style#autoconsent-css-rules`, and 131 of its 696 rules use `hide`.
  - So after a put-it-back, Bouncer keeps watching autoconsent's `report` messages until they
    show `optOutFailed` or `done`. If the result isn't a success, it removes both style
    elements again.

In the spike this path dismissed every real vendor banner that was tried, with the opt-out
confirmed in the stored consent. For example, Stack Overflow was gone 0.5 s after the banner
appeared, with every optional group refused.

### 2. Everything else: Bouncer's own path ("hybrid safe" in the spikes)

**a. Find a candidate.** Look for a visible fixed or sticky element, a high-z-index element,
or a dialog (`role=dialog` or `aria-modal`). Its text must mention cookies, consent or privacy,
and it must contain at least one button. Search inside open shadow roots. Then apply two
borrowed refinements:
- Skip elements with more than ~10 first-party links. These are headers and footers. (Brave's
  approach; their exact threshold.)
- Ignore the text of `<select>`/`<option>`, so a country list doesn't drown the real text.

Banners usually appear 1.4–3 s after navigation, after the page's load event, so detection
keeps watching (the spike watched for 20 s).
- **Keep watching after a `not_consent` verdict.** Announcement bars, headers and login walls
  often render before the real banner. The POC stopped at the first candidate; don't copy that.
- **Remember rejected candidates** by element identity plus a hash of their text, so they
  aren't gated again on every DOM change.
- **Cap model calls per page.** The exact cap is left to the builder.

**Scroll-state snapshot (for §2g).** From `document_start`, record the inline `overflow` of
`html` and `body`, and whether the page is scrollable. Refresh the record on every detection
pass until the candidate Bouncer actually acts on appears, or until autoconsent reports
`cmpDetected`. Candidates judged `not_consent` don't stop the refresh, but while a *modal*
one is visible (`aria-modal`, or covering most of the viewport) the record isn't refreshed,
so a login wall's scroll lock never becomes the "before" state. Small bars and chat widgets
don't pause it. The last record taken before the acted-on banner appeared is the one that gets
restored.

**b. One owner per page: the background arbitrates.** autoconsent's messages (`cmpDetected`,
`popupFound`) name a vendor, not an element, so Bouncer can't match "the same banner". The
background therefore keeps one claim per tab and page load, and claiming is a single atomic
check-and-set there:
- **autoconsent has priority.** If `cmpDetected` has arrived *from the top frame* for this
  page, Bouncer's path stands down for the whole page (`deferred`). A `cmpDetected` from a
  child frame doesn't stop Bouncer's top-frame path. The arbiter still makes sure only one of
  the two acts on the page.
- **Bouncer waits before claiming.** It waits up to 1.5 s after finding a candidate, and stops
  early if autoconsent's `report` messages show its detection has ended (no CMP found, retries
  used up). Each autoconsent pass takes at least 500 ms plus a DOM change, so in practice the
  wait is usually the full 1.5 s.
- **The gate and labelling run in parallel during the wait.** Model calls on the one
  on-device model may in practice run one after another. Corroboration (§2e) can only run
  after choosing.
- **Expected latency, to be measured:**
  - the reject path: ~1.5–2 s after the banner appears;
  - the settings path, which adds stage-2 labelling and possibly corroboration after the
    click: roughly 2.5–3 s.

  The 3 s goal applies to both. The labeller's and corroboration's latency is unmeasured, and
  must be benchmarked.
- **Bouncer claims before it hides or clicks anything.** If the claim fails because autoconsent
  got there first, Bouncer stands down.
- **A `popupFound` after Bouncer has claimed is not acted on.** The background doesn't send
  `optOut`, and the log notes it.
- **The claim lasts for the whole page.** With the popup mutation observer on, autoconsent's
  `waitForPopup` makes 10 retries, each waiting for 500 ms *and* a DOM mutation, with a 10 s
  timeout per retry. So `popupFound` can arrive up to about 100 s after load.
- This is what causes the TikTok limitation (see Known limitations). It is accepted for
  phase 1.

**c. Serialise.** Produce a compact description of the candidate: its text, and a numbered list
of controls with role, visible label (including `aria-label`), toggle state
(on/off/disabled) and id. Detection takes under 7 ms and serialisation about 1 ms.

**d. Gatekeeper (AI): "is this a cookie/tracking consent dialog?"** On Bouncer's own path,
nothing is hidden or clicked until the gate says yes.
- **Starting prompt: the spike's `g-def-short`.** It gives a definition plus explicit
  counterexamples, the first 150 characters of text plus the controls, and asks for a
  constrained yes/no answer.
- **Spike results.** `g-def-short`, `g-def` and `g-bare` each scored 81/81 with 0 false
  positives across 16 consent banners and 11 non-consent overlays (login walls, chat widgets,
  newsletters, promos, age gates, paywalls, announcement bars). Each answered the same way
  every time. `g-def-short` was fastest: median 0.44 s, p90 0.58 s.
- **The fixtures can't yet tell the prompts apart.** Before freezing the prompt, add the
  negative overlays still missing from the fixtures (notification prompts, app-install
  banners, surveys, "we updated our privacy policy" notices) and re-run the benchmark.
- **Benchmark the exact shipped pipeline.** The spike's `h-safe` hybrid used `g-def`, not
  `g-def-short`. Its labelling rules also differ from §2e below.
- **Few-shot examples made it worse** (7 false positives). Don't add them.
- **DuckDuckGo's gatekeeper prompt** (tracker-radar-collector `post-processing/`) has useful
  negative examples. Compare it against ours.

**The gate's counterexamples include US "Do not sell or share" notices.** Phase 1 leaves those
alone (Non-goals). Without this, the gate would say yes, and §2f could click their Close or
switch their toggles. Add one or more as negative fixtures.

**Paths that act without the AI gate.** These are the only ones:
1. **autoconsent's vendor rules** (§1).
2. **The no-model fast path, only when the model is unavailable** **(builder's call)**. It runs
   only when all of these hold:
   - autoconsent's text patterns match the candidate;
   - `isExcludedPopup` is false;
   - a *button* (not a link) classifies as reject by regex;
   - every §0 guard passes.

   When the model *is* available, the gate runs first, even on candidates the fast path would
   accept. The gate costs ~0.44 s and protects Goal 3. In the spike, the regex half of this
   path matched TikTok's login wall.
3. **Learned rules** (§2h), which carry their own guards.

**e. Label the controls.** Labels: accept, reject, settings, save, close, acknowledge
("OK", "Got it", "Confirm" without toggles), link, toggle-optional, toggle-necessary,
toggle-optout, other. They are applied in this order, and the first rule that matches wins:

1. **Toggles: deterministic only. The AI never labels a toggle.**
   - **toggle-necessary:** the toggle is disabled, or its label matches a necessary pattern
     (spike: `necessar|required|essential|strictly|always active|…`).
   - **toggle-optout:** its label matches an opt-out pattern (spike: `do not sell|don't
     sell|do not share|opt out|limit the use`).
   - **toggle-optional:** everything else.
   - Only toggle-optout is ever switched *on*.
2. **Close:** a Close-like label or `aria-label`, or an icon-only "×"/"✕" control. Spike
   pattern: `^(×|x|✕|close|close banner|close dialog|dismiss|…)$`. This step runs *before*
   autoconsent's regex, which would otherwise class Close and X as `acknowledge`.
3. **Save, when the panel has toggles:** "save", "confirm", "submit", "apply", "allow
   selection", "accept selection", "update" and their translations. Accept-all wording (§0)
   is excluded, so "Accept all and save" is *not* save.
   - **A save candidate containing a whole word meaning *everything*** ("all", "alle",
     "alles", "tout", "todo", "tutti", "alla", "kaikki", "everything", …) **is not save,
     whatever its verb.** It is treated as accept-all and never clicked. "Confirm all",
     "Select all and save", "Alle auswählen und speichern", "Activate all and save", "Apply
     all" and "Save all" switch everything on; autoconsent itself lists "Alle bestätigen" and
     "Alle auswählen" as accept. Phrases that name the user's own choices ("Save all my
     choices") go on the §0 allow-list explicitly if needed.
   - If more than one save candidate remains when §2f actually reaches the save path,
     prefer one on the §0 allow-list. If that still leaves more than one, the outcome is
     `unsure`. This never pre-empts a valid reject.
   This was the spike's override: autoconsent's regex classes "Save settings" as accept and
   "Confirm my choices" as acknowledge.
4. **autoconsent's `classifyButtonTextRegex`** labels the remaining buttons and links. Its
   `reject` excludes "do not sell/share" (§0).
5. **The AI** labels only buttons and links still unclassified, from accept, reject,
   settings, save, close, acknowledge, link and other.

**AI labels are untrusted.** In the spike, the AI labeller alone scored only 35/48. It
labelled "Allow selection" as reject, an Advertising toggle as reject, and a toggle as save.
Step 1 removes toggles from its reach, and the §0 guards check every AI label before any
click. But §0's accept-all list can't know every phrasing, so:
- **AI-only `close` is never acted on.** Close has a deterministic rule (step 2). An AI
  `close` label becomes `other`. Unknown wordings like "Continue to site", "Proceed" or
  "同意する" would otherwise be one mistake away from a Close click that accepts.
- **Corroboration for AI-only `reject`, `save` and `settings`.** Before such a control is
  clicked, a second constrained yes/no prompt must confirm it. The question depends on the
  label:
  - reject: "Does clicking «label» refuse optional cookies?"
  - save: "Does clicking «label» save the choices shown, without accepting everything?"
  - settings: "Does clicking «label» open cookie choices without accepting?"

  A "no" turns the label into `other`. This costs some coverage, but never safety.
- **No learning from AI-only decisions.** A flow in which any click relied on an AI-only label
  is never learned (§2h). It is re-decided on every visit.
- **Residual risk, accepted:** an accept control in wording that no list knows, which the AI
  mislabels as reject, save or settings *and* the corroborating prompt then confirms. That is
  two model errors on the same control. The decision log marks every AI-only click so
  dogfooding can catch this.
- Report the labeller's own accuracy on the fixtures alongside the gate's. Measure it only on
  controls that reach step 5.

**f. Choose (deterministic code, never the AI).** Controls that §0 treats as absent are ignored
throughout. **Vetoes:** controls a §0 guard blocks are removed from the pool *before*
choosing. A banner with "Weigeren" and "Doorgaan met aanvaarden" (both regex `reject`)
still clicks "Weigeren". If the only reject or settings controls were vetoed, the outcome is
`unsure`, unless step 2 (save with toggles) applies. Don't fall through to Close (step 4): a refusal-looking route existed, and the
owner prefers settings to Close. A vetoed control of any other kind is simply ignored.
**The accept-all guard blocks clicks, not classification:** accept controls stay visible to
step 5, so an Agree-only banner is still `no_option` (not `unsure`), and "agree to dismiss"
can still find them. In order of preference:

1. **Reject.** A reject-equivalent ("Reject all", "Necessary only", "Decline", "Continue
   without accepting"). Prefer a button over a link. Without this preference, TrustArc's
   "Do Not Sell" link was picked; §0 now excludes it anyway.
2. **Save with toggles.** This applies only if the panel exposes **at least one optional or
   opt-out toggle** and a save control (§2e step 3).
   1. Switch every on toggle-optional off, and switch every off toggle-optout on.
   2. Re-read every toggle the panel exposes, including ones in collapsed sections or tabs.
   3. Click save only if every toggle-optional is off and every toggle-optout is on.
      Otherwise the outcome is `failed`, since toggles have already been touched.
3. **Settings.** Open settings in place, then go to the second stage on the panel that
   appears. No gate is needed there, but §0 and §2e apply.
   - **Finding the panel:** within 3 s of the settings click, either of these:
     - the original banner container, if it gained toggles or new controls (it may become
       the panel);
     - an element in the top frame that was **not rendered or not visible at click time** and
       now is, and that contains toggles or cookie/consent wording. "Privacy" alone isn't
       enough: a timed newsletter modal ("…see our Privacy Policy", "No thanks") would
       qualify. Pre-rendered hidden panels count; OneTrust's `#onetrust-pc-sdk` works this
       way.

     Candidates already judged `not_consent` are excluded. Count only the outermost
     qualifying elements: a qualifier's descendants (OneTrust's inner containers) don't count
     separately. If none appears, or more than one outermost element qualifies, the outcome
     is `failed`.
   - **Hiding:** the panel is hidden the same way as the banner (§2g).
   - This includes the owner's rule: **if "Close" sits next to an in-place settings route, go
     through settings rather than clicking Close.**
   - **At most one settings hop.** If the panel offers neither reject nor save-with-toggles,
     the outcome is `failed`, since the settings click has already happened.
4. **Close**, when nothing above applies. **Click Close by default**, and log it as
   `dismissed (close)`. A setting changes this to "leave it" (`no_option`).
   - Some vendors (Axeptio, Complianz, Osano) store Close as a refusal. On others, Close may
     count as implied consent, which is why it's last and why it's configurable.
   - A settings link that would navigate counts as absent, so Close next to it is clicked.
5. **No way to refuse:** only accept and/or acknowledge controls remain. The outcome is
   `no_option`. By default nothing is clicked.
   - With "agree to dismiss" on, Bouncer clicks an acknowledge control if there is one,
     otherwise an accept control. The outcome is `dismissed (agreed)`. It is verified like any
     dismissal (§2g) and never learned.
6. **Can't tell** what the controls do: the outcome is `unsure`.

**g. Act and verify.**
- Hide the banner once the claim (§2b) succeeds and the decision is made, then click. Stage-1
  corroboration (§2e) is part of the decision, so it runs before hiding: a time-out there is
  `unsure`. Stage-2 labelling and corroboration run after the settings click, so a time-out
  there is `failed`.
- **Hide only with `clip-path: inset(100%)` and `pointer-events: none`**, applied through
  Bouncer's own attribute-keyed style rule. This leaves `display`, `visibility`, `opacity`,
  `transform`, attachment and size for the site to change, which is what verification checks.
- **Banners in open shadow roots:** inject the rule into the banner's own shadow root. A
  document stylesheet doesn't reach inside. Hide a shadow host only if the banner is all it
  contains; never hide an ancestor host that holds anything else (on web-component sites the
  outermost host can be the whole app).
- **Remove the hiding once it's no longer needed.** After a verified dismissal, the site has
  already removed or hidden both elements, so Bouncer removes its attribute and style rule.
  Many banners reuse the same element for a footer "Cookie settings" link; left in place, the
  rule would keep it invisible and unclickable when the user reopens it on purpose. On
  `failed`, the "put it back" setting decides (§3).
- **One decision per page.** After a terminal outcome (any `dismissed` variant, `failed`,
  `no_option` or `unsure`), Bouncer doesn't act on new candidates on that page. Otherwise it
  could auto-refuse a consent dialog the user just opened on purpose. Detection after a
  `not_consent` verdict continues as in §2a.
- The spike's chooser never had to bring an off-screen control (Le Monde's reject link starts
  above the modal) into view. `.click()` works off-screen, so don't scroll.
- **Verified `dismissed`** on this path means all of these hold:
  - within 3 s of the last click, the site itself removed or hid **both** of the elements
    below. "Removed or hid" means any of: detached, `display: none`, `visibility: hidden`,
    computed `opacity: 0`, zero size, or, for `position: fixed` elements only, entirely
    outside the viewport (slide-out animations). Elements in normal flow leave the viewport
    when the user scrolls, so that test doesn't apply to them.
    - **Hiding caused by autoconsent doesn't count.** Its `style#autoconsent-prehide`
      (`opacity: 0 !important`) and `style#autoconsent-css-rules` can apply late, if its
      `popupFound` arrives after Bouncer has claimed the page. If either of autoconsent's style
      rules matches either verified element during verification, the outcome can't be
      verified and is `failed`. Don't disable autoconsent's styles to check: the banner would
      flash.

    The two elements:
    - the original banner;
    - the element that contained the last clicked control (the settings panel, after a hop).

    In OneTrust-style flows the first banner vanishes as soon as settings opens, so checking it
    alone would pass while the panel is still open.
  - it stays gone for 2 s;
  - no navigation started;
  - on the save path, the §2f.2 re-read passed.

  If the vendor exposes a stored choice, check that too. Anything short of this is `failed`.
- **Scroll unlock is narrow.** Unlock only if all of these hold:
  - the snapshot (§2a) shows the page was scrollable;
  - it is locked now;
  - the outcome is a `dismissed` variant, including `dismissed (unverified)` from
    autoconsent. 262 of autoconsent's 696 rules have no self-test.

  - no modal `not_consent` candidate (same test as §2a), and no other visible full-viewport
    overlay, is still showing.
    Otherwise the lock may be a login wall's or paywall's, and Bouncer leaves it;
  - the current inline values on `html` and `body` are exactly the ones recorded at the
    moment of the first click (or, on autoconsent's path, at `popupFound`). If anything changed
    them since, such as a newsletter modal opening during verification, leave them alone.

  Unlock by restoring the snapshot's inline values; never force `auto`. Never unlock on
  `failed`. The same rule applies after autoconsent's path, using the snapshot taken before
  `cmpDetected`.

**h. Remember.** When the AI path ends in a verified `dismissed`, save what worked as a local
per-site rule, so the next visit needs no model call. Learned rules stay on the user's machine
only.
- **Bouncer runs learned rules itself, never through autoconsent.** If autoconsent ran them,
  none of Bouncer's guards would apply and they would raise `cmpDetected`.
- **Bouncer's own format** records:
  - each target control, by selector plus expected text and label;
  - the *target state* of each toggle (off, or on for opt-out), never a click;
  - which save or reject control to use.

  Design the format so it can be exported to autoconsent's rule format later (stretch goal).
- **Replaying a rule happens stage by stage:**
  - **Click targets** (reject, settings, save) must be visible, have the expected text, and
    pass every §0 guard.
  - **Toggles** must exist, have the expected label, and have a readable state. They need not
    be visible: §2f.2 works on toggles in collapsed sections and tabs too.

  1. **Before any action**, check stage 1's targets. If this fails, discard the rule and run
     the full pipeline. Nothing has been touched yet.
  2. **After a settings click**, wait up to 3 s (the §2f.3 window) for stage 2's targets, then
     check them. From this point, any failed check makes the outcome `failed`, and the rule is
     discarded. Don't run the full pipeline again; the page has already been clicked.
  3. **Set toggles to their target state:** click a toggle only if its current state
     differs.
  4. Run the §2f.2 re-read before saving.
  5. Run the §2g verification afterwards.

  A `failed` outcome discards the rule.
- **Never learn from:**
  - `dismissed (close)` or `dismissed (agreed)`;
  - any `failed` outcome;
  - a flow in which *any* click relied on an AI-only label (§2e).

### 3. Outcomes and defaults

| Outcome | What Bouncer does | Setting? |
|---|---|---|
| dismissed | banner gone, refusal verified (§1 self-test, or §2g on Bouncer's path) | — |
| dismissed (unverified) | autoconsent opt-out succeeded but the rule has no self-test | — |
| dismissed (close) | only Close was available; clicked it and verified per §2g | yes: "click Close" (default) or "leave it" |
| dismissed (agreed) | no refusal possible; the user's setting clicked acknowledge, or accept if there was none (§2f.5), verified per §2g | the "agree to dismiss" setting on the no_option row |
| dismissed (late) | autoconsent reported success after Bouncer's timeout had already marked it failed (§1) | — |
| deferred | autoconsent owns the page; Bouncer stood down (§2b) | — |
| not_consent | the gate said no; nothing touched | — |
| no_option | only accept/acknowledge controls (Agree-only, OK-only) | yes: "leave it" (default) or "agree to dismiss" |
| unsure / unparseable | decided before acting; nothing was touched. Includes a `create`, `clone` or `prompt` call that hit its time-box *before any action*, after `availability()` had reported `available` (reason `model_timeout`). The fast path does not then apply, because the model is available, just slow. (If `availability()` itself times out or reports anything but `available`, that is "model unavailable", not `model_timeout`.) A time-out *after* an action (stage-2 labelling, corroboration) is `failed` with reason `model_timeout`. | — |
| failed | something was hidden, clicked or toggled, and the result isn't a verified dismissal | yes: "put it back" (default) or "keep it hidden" |
| model unavailable | autoconsent, learned rules and the fast path (§2d) still run; nothing else is touched | — |

- `no_option` and `unsure` must stay distinct all the way through the code and the log.
- Any outcome reached *after* Bouncer has hidden, clicked or toggled anything, other than a
  `dismissed` variant, is `failed`.

**Restoring after `failed`** (when the setting is "put it back"):
- Un-hide everything Bouncer hid.
- If a site settings panel is open, leave it visible to the user.
- Don't try to undo clicks or toggle changes.
- For autoconsent's path, see §1.

## The on-device model

**Measured** on the owner's Mac (Apple Silicon, 16 GB, Chrome 155):

| Operation | Time |
|---|---|
| Cold start (load model + create session) | 9.1–9.6 s; 10.3 s to the first answer |
| Creating a session from scratch while the model is loaded | ~0.43 s |
| Cloning a primed session (system prompt already loaded) | ~0 ms |
| Gate answer | ~0.44 s median |

Sources:
- 9.1 s: `firstCreateMs` in `spike/prompt-latency-2026-10-22T19-39-11-793Z.json`.
- 9.6 s and 10.3 s: `spike/cold-start-2026-10-22T20-52-51Z.json`.

The model appears to unload as soon as no session holds it: in that cold-start run, a cold
start after a zero-second wait still took 9.6 s. That is one observation, not a certainty.

That cold start comes from a deliberately harsh test: every session was destroyed and a new
one started at once. In real browsing with the POC, AI-handled banners felt fast to the owner.

Decisions (phase 1):
- **Do what the POC did.** The service worker creates one primed session on first need and
  clones it for each decision (~0 ms). The service worker stays alive while the user browses,
  because each page load sends it a message. It is killed after ~30 s with no activity, and the
  next AI decision then pays a cold start.
- **The decision log records cold vs warm for every AI decision,** so real cold-start
  frequency and cost can be measured during dogfooding.
- **No keep-loaded mechanism and no setting for it in phase 1.** Holding the model in an
  offscreen document, and "warm up when a page starts loading", are follow-ups (see Stretch
  goals). Revisit them only if the log shows cold starts hurting.
- **Time-box every Prompt API call.** `availability()` hung indefinitely in a browser without
  the model. A time-out on `availability()`, or any answer other than `available`, means
  "model unavailable" (§3), so the fast path runs. Set the `create` time-box well above the
  measured cold start (~10 s). Otherwise every cold start would end as `unsure`, and "one
  decision per page" (§2g) would make that final.
- **First run:** an onboarding page checks availability and offers the (user-clicked) model
  download with progress. If the device can't run the model, it says so plainly.
- Languages: the model documents en/ja/es/de/fr only. A Danish banner worked in the spike.
  Treat other languages as best effort.

## What the user sees

- **While browsing: nothing (phase 1 is silent).** No badge, toasts or icons change. The
  spike's toolbar badge was a measuring tool; drop it **(builder's call)**.
- **Settings page** (opened from the toolbar icon):
  - global on/off
  - disable on this site
  - the two defaults in the table above
  - learned-rules list with delete **(builder's call)**
  - model status and download.
- **Decision log** on the settings page. It ships in the Store build too. Per decision: site, time,
  path (autoconsent rule name / heuristic / AI / learned rule / deferred), gate result, labels,
  what was clicked and which toggles changed, timings (found, decided, gone), model calls, cold
  vs warm, verification result, and outcome. Keep it local and exportable as JSON.
  **Retention: the last 24 hours. Discard older entries.** The retention period is a
  configurable value in code, but there's no settings UI for it in phase 1.

## Testing and release

- **Fixtures need extending before they can test this design.** Today they hold only an
  expected action per banner. Add:
  - expected per-control labels, so the labeller can be scored;
  - adversarial accept-wording controls that no list knows ("Continue to site", "Proceed",
    "Fine by me", "同意する", "Hyväksy", "Elfogadom", "Sounds good"), to benchmark the §0
    lists and corroboration;
  - US "Do not sell" notices as negatives.
- **Development fixtures:** `spike/prompt-variants/fixtures/` (27: 16 consent, 11 non-consent).
  Use them as unit tests for the gate, labeller and chooser, and as the AI benchmark. They hold
  serialised banners, not page markup, so testing the detector and serialiser needs new page
  captures. Take those from sites outside the held-out set.
- **Held-out set: `spike/test-sites.md`** (41 live sites, none used for tuning). It includes 10
  home-grown banners autoconsent doesn't know, about 12 with no reject button, and adversarial
  cases (Le Monde's off-screen reject link, Bank of England's "necessary only" wording, the
  iubenda banner in a closed shadow root). Freeze the rules, then measure against this set
  once. Never tune against it. If it gets tuned on, capture a new held-out set.
  - **Caveat:** this set has been looked at. The design's mentions of Axeptio, Complianz and
    Osano treating Close as a refusal, and of its adversarial cases, come from it. No rule or
    prompt was tuned on it. The Close default is the owner's policy choice, not a fit to these
    sites.
  - Treat results on those sites (mistral.ai, complianz.io, ieee.org, lemonde.fr,
    bankofengland.co.uk, iubenda.com, theguardian.com/us) as indicative only, and report them
    separately. theguardian.com/us shaped the "do not sell" non-goal.
- **DuckDuckGo's labelled button-text CSV** (in the autoconsent repo) is a free multilingual
  test for the labeller.
- **Automated** (Puppeteer/Playwright with the extension loaded): test browsers don't ship the
  on-device model.
  - The autoconsent path and the no-model fast path run on live sites.
  - The AI path's page mechanics (claim, hide, click, settings hop, toggles, save, verify,
    restore, scroll) run on local test pages, with a deterministic mock provider behind the AI
    interface (see "Architecture"), in the spirit of `spike/bouncer-poc/mock-model.js`. The
    mock must be excluded from the Store build. The Prompt API provider's own code is tested
    separately against a fake `LanguageModel`.
  - The real model's accuracy and latency are tested by hand in real Chrome, using the fixture
    benchmark and the decision log.
- **Latency target:** a banner gone under 3 s after it appears, measured from the decision
  log on the held-out set with the model warm. Report these separately:
  - the reject path;
  - the settings path;
  - the cold-start case.
- **Benchmarks** feed the README's statement of costs (latency, memory, disk). Publish none
  before measuring.
- **Release gate:** dogfooding in the owner's Chrome (loaded unpacked) until the owner is
  satisfied. Then the Store.

## Known limitations (found in the spikes)

- **Closed shadow roots** (iubenda's new banner) are invisible to page scripts. The spike
  could see inside only through the accessibility tree.
- **The AI path runs in the top frame only.** autoconsent covers its known iframe banners;
  unknown banners in cross-origin iframes are missed.
- **When autoconsent reports a vendor but no popup** (TikTok), Bouncer stands down for the
  whole page and may miss another overlay on it.
- **The generic detector misses** banners whose markup doesn't mention cookies or consent and
  that have no dialog role.
- **Sites that reload after consent** (Huel) work, but the reload restarts detection.
- **Banners whose buttons are form submits** are left alone (§0), and logged with that reason.
- **Accept wording that no list knows,** mislabelled by the AI twice, could be clicked (§2e
  residual risk). The decision log marks AI-only deciding clicks.

## Follow-up during the build

- **Text-matching rules (§0, §2e step 3) are settled by unit tests, not by this spec.** The
  review loop stopped refining them after round 10, at the owner's call. The known open cases
  are in `backlog/open/harden-text-matching-rules.md`. Test against the spec's case lists and
  autoconsent's `data/labelled-button-texts.csv`.

## Stretch goals (not phase 1)

- **Shareable rules:** an open path for contributing site rules as pull requests. Learned rules
  are designed to be exportable to autoconsent's format. The reject-cookies project's report → screenshot → LLM
  pull request loop is a working template.
- **Opting out of US data sale** on "Do not sell or share" notices.
- **Keeping the model warm,** if dogfooding logs show cold starts hurting. The owner's
  preferred shape is configurable: keep the model loaded by default, with a setting for "warm up
  when a page starts loading", which hides ~2 s of the cold start.
  - The keep-loaded mechanism would be an offscreen document holding a primed session.
  - Unverified: that `LanguageModel` works in an offscreen document, which offscreen reason
    would pass Store review, and the memory cost.
- **A Firefox port,** made easier by the browser boundary (see "Architecture"). It needs its
  own AI provider.
- **Later phases:** newsletters, app-install prompts, notification prompts, and possibly other
  overlays. The name "Bouncer" was chosen to cover these.

## Left to the builder

- Module layout, message passing, and what runs in the content script versus the service
  worker (the model session lives in the service worker; see "The on-device model"). The AI
  and browser boundaries in "Architecture" are fixed; the rest of the layout is open.
- Exact timeouts and wait windows (the spike's values are starting points), prompt wording
  improvements measured against the fixtures, log size, the settings page design, and the
  onboarding page design.
- Whether to lift code from `spike/bouncer-poc/`. It is throwaway, written without tests, so
  treat it as a reference, not a base.

## Evidence

- `spike/prompt-latency/`: first latency benchmark.
  `spike/prompt-latency-*.json` holds the owner's results.
- `spike/prompt-variants/`: gatekeeper and decider prompt comparison, the rules-only baseline
  and the hybrids. `spike/prompt-variants-*.json` holds the results.
- `spike/bouncer-poc/`: working POC that dismisses banners. Its `README.md` lists what was
  verified.
- `spike/test-sites.md`: held-out live sites.
- `spike/prior-art.md`: prior art, with sources.
