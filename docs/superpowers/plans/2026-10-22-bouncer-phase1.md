# Bouncer Phase 1 (Cookie Consent) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Manifest V3 Chrome extension that refuses cookie consent banners within 3 s: autoconsent's rule engine for known vendors, and its own path, gated by Chrome's on-device model, for everything else.

**Architecture:** A DOM-and-interfaces core (`src/core/`) holds every rule from the spec and never touches `chrome.*` or `LanguageModel`. Two boundaries wrap the outside world: `AiProvider` (`src/core/ai.ts`; the Prompt API provider and a mock live in `src/ai/`) and the platform interfaces (`src/core/platform.ts`; the Chrome implementation lives in `src/platform/chrome/`). The background service worker hosts the arbiter, the autoconsent protocol, the AI provider, storage and the log. One content script runs in every frame; in the top frame it also runs Bouncer's own path, and it reaches the AI through a messaging proxy.

**Tech Stack:** TypeScript 7.0.2, Vite 8.3.0, Vitest 4.0.6 (a `unit` project on Node and a `dom` project in browser mode with Playwright Chromium), Biome 2.5.14, pnpm 10.20.0, Node ≥24, `@duckduckgo/autoconsent` 16.59.0 (exact pin), `@types/chrome`, `@playwright/test` for e2e. The versions are the owner's `astragent` pins.

**Spec:** `docs/superpowers/specs/2026-10-22-bouncer-design.md`. Read it with this plan. Section references (§0, §2f.2, …) point into it. Where a task says "per §X", the spec's text there is the requirement.

## Global Constraints

- Manifest V3, `minimum_chrome_version: "138"`. Permissions are exactly `storage` and `scripting`, plus `host_permissions: ["<all_urls>"]`. `scripting` is needed only so autoconsent's `eval` rule steps can run in the page's main world, which is how the POC does it.
- The core never imports `chrome`, `LanguageModel`, or anything under `src/ai/` or `src/platform/`. Task 1 adds a lint check for this, and it must stay green.
- Never click an accept-all control or one labelled `accept`. The one exception is "agree to dismiss" (§2f.5).
- The AI never labels toggles. An AI-only `close` becomes `other`. AI-only `reject`, `save` and `settings` need corroboration. Nothing is learned from a flow where any click relied on an AI-only label. Every §0 guard runs on every click Bouncer makes.
- No network calls by the extension. No analytics. Nothing about visited pages leaves the machine.
- Use autoconsent's files unmodified (MPL-2.0). Wrap them, don't fork them. Ship its `LICENSE` beside the copied bundle.
- `autoAction: null`, `enablePrehide: true`, `enablePopupMutationObserver: true`, `heuristicMode: 'off'`, `enableCosmeticRules: false`, `enableGeneratedRules: true`. Every config push keeps `autoAction: null`.
- Hide only with `clip-path: inset(100%)` and `pointer-events: none`, through Bouncer's own attribute-keyed style rule.
- Phase 1 is silent while browsing: no badge, toasts or icon changes.
- Keep the README minimal: what it is and how to load it unpacked. Publish no hardware or performance numbers. Never submit to the Chrome Web Store.
- `no_option` and `unsure` stay distinct in code and in the log.
- Project licence: MIT.
- Tunable values (the builder's calls; all live in `src/core/config.ts`): `CLAIM_WAIT_MS=1500`, `PANEL_WAIT_MS=3000`, `VERIFY_GONE_MS=3000`, `VERIFY_STAY_MS=2000`, `DETECT_WATCH_MS=20000`, `DETECT_THROTTLE_MS=250`, `MAX_MODEL_CALLS_PER_PAGE=8`, `LINK_THRESHOLD=10`, `GATE_TEXT_CHARS=150`, `AVAILABILITY_TIMEOUT_MS=1500`, `CREATE_TIMEOUT_MS=30000`, `PROMPT_TIMEOUT_MS=8000`, `AC_OPTOUT_TIMEOUT_MS=15000`, `LOG_RETENTION_MS=86_400_000`.

## Review Focus

1. **The site re-renders the banner between deciding and clicking** (React or Vue replace the node, so the element is detached). Expected: a target that is no longer `isConnected` is never clicked. Before any action the outcome is `unsure` (reason `stale_target`); after one, it is `failed`. The test is in Task 18.
2. **The service worker is killed mid-page** (~30 s idle, then a late `popupFound` or a claim request). Expected: the claim and per-tab autoconsent state survive in `storage.session`, so a `popupFound` after Bouncer's claim is still refused, and a pending AI call ends as a time-out rather than hanging. The tests are in Tasks 8 and 17.
3. **Mutation storms** (infinite-scroll feeds, tickers, ad rotation). Expected: no visible jank. Detection passes are throttled to one per `DETECT_THROTTLE_MS`, and rejected candidates are never re-gated. The test is in Task 11.
4. **The provider throws or returns malformed output** (a quota error, input too long, JSON that isn't one of the enum values). Expected: an `error` result, so the outcome is `unsure` before acting or `failed` after, logged with the error text, and the pipeline never throws into the page. The tests are in Tasks 10 and 18.
5. **Bouncer is switched off globally or for the site.** Expected: neither path acts, and autoconsent gets `enabled: false`, so its prehide never hides a banner that nothing will then answer. The test is in Task 17.

---

## File map

```
manifest/                 manifest generator (per browser target; phase 1: chrome)
src/core/                 no chrome.*, no provider code
  config.ts types.ts messages.ts platform.ts ai.ts settings.ts
  text/normalise.ts text/terms.ts text/guards.ts
  label.ts choose.ts arbiter.ts log.ts learned.ts budget.ts
  page/detect.ts page/serialise.ts page/clickable.ts page/click.ts
  page/hide.ts page/verify.ts page/scroll.ts page/toggles.ts page/panel.ts
  pipeline/own-path.ts pipeline/settings-hop.ts pipeline/replay.ts
  autoconsent-bg.ts ai-remote.ts
src/ai/mock/provider.ts   src/ai/prompt-api/{provider,prompts,timebox}.ts   src/ai/compose.ts
src/platform/chrome/{background,content,page}.ts
src/entries/{background,content}.ts
src/pages/{settings,onboarding,bench}/  (bench: dev build only)
test/unit/**  test/dom/**  test/fixtures/banners/*.json  test/helpers/*
e2e/pages/*.html  e2e/*.spec.ts
```

---

### Task 1: Scaffold, build and manifest

**Files:**
- Create: `package.json`, `tsconfig.json`, `biome.json`, `vite.config.ts`, `vite.content.config.ts`, `vitest.config.ts`, `manifest/chrome.ts`, `scripts/build.ts`, `scripts/check-core-imports.ts`, `src/entries/background.ts`, `src/entries/content.ts`, `src/core/config.ts`, `LICENSE` (MIT, Michael Carolin, 2026), `README.md`
- Modify: `.gitignore` (add `dist/`, `test-results/`)
- Test: `test/unit/manifest.test.ts`, `test/unit/core-imports.test.ts`

**Interfaces:**
- Produces: `buildManifest(target: 'chrome', opts: { version: string }): chrome.runtime.ManifestV3`; the scripts `pnpm build` (Store build, mode `production`), `pnpm build:dev` (adds the bench page), `pnpm build:e2e` (mock provider), `pnpm test` (both Vitest projects), `pnpm test:e2e`, `pnpm check` (tsc and the core import check), `pnpm format:check`; the Vitest projects `unit` (`test/unit/**`, Node) and `dom` (`test/dom/**`, browser mode, Chromium); every constant in Global Constraints, exported from `src/core/config.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
// test/unit/manifest.test.ts
test('chrome manifest asks for the minimum', () => {
  const m = buildManifest('chrome', { version: '0.1.0' });
  expect(m.manifest_version).toBe(3);
  expect(m.minimum_chrome_version).toBe('138');
  expect(m.permissions).toEqual(['storage', 'scripting']);
  expect(m.host_permissions).toEqual(['<all_urls>']);
  expect(m.background).toEqual({ service_worker: 'background.js', type: 'module' });
  expect(m.action?.default_popup).toBeUndefined();          // the icon opens the settings page
  const [ac, own] = m.content_scripts!;
  expect(ac).toMatchObject({ js: ['vendor/autoconsent/content.bundle.js'], all_frames: true, match_origin_as_fallback: true, run_at: 'document_start' });
  expect(own).toMatchObject({ js: ['content.js'], all_frames: true, run_at: 'document_start' });
});
// test/unit/core-imports.test.ts
test('core imports no provider or platform code', async () => {
  expect(await findCoreViolations('src/core')).toEqual([]); // from scripts/check-core-imports.ts
});
```

- [ ] **Step 2: Run** `pnpm vitest run --project unit`. Expected: FAIL, modules missing.

- [ ] **Step 3: Implement.** Use `pnpm init` with the Tech Stack pins. `vite.config.ts` builds `src/entries/background.ts` as an ES module and the pages as HTML entries. `vite.content.config.ts` builds `src/entries/content.ts` as one IIFE, since content scripts can't be modules. `scripts/build.ts` runs both, copies `node_modules/@duckduckgo/autoconsent/dist/addon-mv3/content.bundle.js`, `rules/compact-rules.json` and `LICENSE` to `dist/chrome/vendor/autoconsent/`, and writes `manifest.json` from `buildManifest`. `findCoreViolations(dir): Promise<string[]>` returns every import under `dir` that matches `chrome`, `src/ai/`, `src/platform/` or `LanguageModel`. The README says what Bouncer is and how to load `dist/chrome` unpacked, and nothing else. Both entries just log "bouncer up" for now. `action` has `default_title: "Bouncer"`; `chrome.action.onClicked` opens the settings page (wired in Task 16).

- [ ] **Step 4: Run** `pnpm test && pnpm check && pnpm build`. Expected: PASS, and `dist/chrome/manifest.json` exists.

- [ ] **Step 5: Commit** — `git commit -m "chore: scaffold extension build, manifest and test projects"`

---

### Task 2: Core types and text normalisation

**Files:**
- Create: `src/core/types.ts`, `src/core/text/normalise.ts`
- Test: `test/unit/text/normalise.test.ts`

**Interfaces:**
- Produces:
```ts
type Role = 'button' | 'link' | 'toggle' | 'other';
type AbsentReason = 'navigates' | 'submit' | 'reset';
interface Control { id: number; role: Role; text: string; ariaLabel?: string; title?: string;
  on?: boolean; disabled?: boolean; domId?: string; absent?: AbsentReason }
interface SerialisedBanner { text: string; controls: Control[] }
type Label = 'accept'|'reject'|'settings'|'save'|'close'|'acknowledge'|'link'
  |'toggle-optional'|'toggle-necessary'|'toggle-optout'|'other';
type LabelSource = 'rule' | 'regex' | 'ai';
type BlockReason = 'accept_all' | 'accept_verb_veto' | 'do_not_sell';
interface Labelled { label: Label; source: LabelSource; blocked?: BlockReason; corroborated?: boolean }
type Outcome = 'dismissed'|'dismissed_unverified'|'dismissed_close'|'dismissed_agreed'|'dismissed_late'
  |'deferred'|'not_consent'|'no_option'|'unsure'|'failed'|'model_unavailable';
interface Clock { now(): number; setTimeout(fn: () => void, ms: number): number; clearTimeout(id: number): void }  // injected for fake timers
```
  The text helpers: `normalise(raw: string): string` (lower-case, `’`→`'`, collapse whitespace, trim); `fold(s: string): string` (NFD, then strip `\p{M}`; ø and ß stay as they are); `wordRe(terms: string[]): RegExp` and `stemRe(stems: string[]): RegExp`. Both fold and escape the terms, and use `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])` (whole word) or `(?<![\p{L}\p{N}])…\p{L}*` (stem), with the `u` flag. Callers pass `fold(normalise(text))`.

- [ ] **Step 1: Write the failing tests**

```ts
test('normalise', () => expect(normalise('  I Don’t\n Accept ')).toBe("i don't accept"));
test('fold keeps ø and ß', () => { expect(fold('sólo nécessaire')).toBe('solo necessaire'); expect(fold('nødvendig straße')).toBe('nødvendig straße'); });
test('whole words are unicode-aware', () => {
  const re = wordRe(['no', 'sin', 'solo']);
  expect(re.test(fold('aceptar sólo necesarias'))).toBe(true);
  for (const s of ['accept all now', 'advertising', 'browsing']) expect(re.test(s)).toBe(false);
});
test('stems match at word start only', () => {
  const re = stemRe(['akzeptier', 'notwendig']);
  expect(re.test('cookies akzeptieren')).toBe(true);
  expect(re.test('nicht-notwendige')).toBe(true);
  expect(re.test('unakzeptierbar')).toBe(false);
});
```

- [ ] **Step 2: Run** `pnpm vitest run test/unit/text`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): types and unicode-aware text matching"`

---

### Task 3: §0 text guards

**Files:**
- Create: `src/core/text/terms.ts`, `src/core/text/guards.ts`
- Test: `test/unit/text/guards.test.ts`, `test/unit/text/corpus.test.ts`, `test/unit/text/corpus-exceptions.json`

**Interfaces:**
- Consumes: Task 2's matchers; `ACCEPT_PATTERNS`, `cleanButtonText` and `ButtonRegexClassification` from `@duckduckgo/autoconsent/heuristics`.
- Produces:
```ts
textSources(c: Pick<Control,'text'|'ariaLabel'|'title'>): string[]      // non-empty sources, never joined
isAcceptAll(sources: string[], regexClass?: ButtonRegexClassification): boolean
isAllowListed(sources: string[]): boolean                               // selection-saving allow-list
isVetoed(sources: string[]): boolean        // accept-verb veto, for a regex reject/settings control
isDoNotSell(sources: string[]): boolean
hasEverythingWord(s: string): boolean
```

`terms.ts` holds every list from §0 as data: the extra accept-all phrases, the accept/agree/allow verbs and their stems in each language, exclusion groups 1–3 (including the extra terms from §0's "same language coverage" bullet and the `necesari`/`necessari` stems), the everything words, the allow-list, the do-not-sell phrases, and the save verbs used by Task 5. Each entry is marked `word` or `stem`, per §0 "How terms match".

`isAcceptAll` follows §0 exactly:
- Anchored `ACCEPT_PATTERNS` run on both the raw text and `cleanButtonText`.
- The unanchored detector runs only when `regexClass` is not `reject` or `settings`.
- The allow-list exempts a control, unless the control also matches the accept list and contains an everything word.
- Moved here from §2e step 3, per the backlog: a save, confirm, apply, select or activate verb plus an everything word is accept-all, unless the text has a refusal or negation term (group 3) or the regex class is `reject`. The allow-list beats this rule.

- [ ] **Step 1: Write the failing tests.** Use the spec's case lists from §0 verbatim, plus the backlog's round-10 cases:

```ts
const ACCEPT_ALL = ['Accept all and save','Save & accept all','Accept cookies and continue to site','Accept and continue browsing','Accept all now','Confirm all','Select all and save','Alle auswählen und speichern','Apply all','Tillad alle','Accepter alle','Godkänn alla','Hyväksy kaikki','Acceptă toate','Sounds good',"Yes, I'm happy"];
const VETOED = ['Customise and accept all','Allow all cookies and customise','Accept and customize','Agree and customise','Doorgaan met aanvaarden','Doorgaan en aanvaarden','Customize and accept now','Customise advertising and accept'];
const NOT_VETOED = ['Nur notwendige Cookies akzeptieren','Continuer sans accepter','Alleen noodzakelijke cookies accepteren','Accepteer alleen noodzakelijke','Accetta solo necessari','Aceptar solo necesarias','Accepter uniquement les cookies nécessaires','Nur essenzielle Cookies erlauben','Accept required cookies','Accept minimal'];
const NOT_ACCEPT_ALL = ['Reject all','Allow selection','Save and accept','Continue without accepting','I do not accept',"I don't accept",'I don’t accept','Do not accept cookies','Continue without consent','I do not agree','Refuse consent','Manage consent','Consent settings','Manage Consent Preferences',
  'Alle ablehnen und speichern','Tout refuser et enregistrer','Rechazar todo y guardar','Reject all and save','Save all my choices'];
test.each(ACCEPT_ALL)('accept-all: %s', (t) => expect(isAcceptAll([t], classifyButtonTextRegex(t))).toBe(true));
test.each(VETOED)('vetoed: %s', (t) => { expect(['reject','settings']).toContain(classifyButtonTextRegex(t)); expect(isVetoed([t])).toBe(true); });
test.each(NOT_VETOED)('veto lifted: %s', (t) => expect(isVetoed([t])).toBe(false));
test.each(NOT_ACCEPT_ALL)('not accept-all: %s', (t) => expect(isAcceptAll([t], classifyButtonTextRegex(t))).toBe(false));
test('sources are read separately', () => expect(isAcceptAll(['Accept all', 'Accept all cookies'])).toBe(true));
test('icon × with accept aria-label', () => expect(isAcceptAll(textSources({ text: '×', ariaLabel: 'Accept and continue browsing' }))).toBe(true));
test('do not sell', () => expect(isDoNotSell(['Do not sell or share my personal information'])).toBe(true));
```

A case in `VETOED` whose regex class turns out not to be `reject`/`settings` under 16.59.0 is a fact about autoconsent, not a reason to drop the case. Assert `isAcceptAll` for it instead, and add a comment.

- [ ] **Step 2: Write the corpus safety test.** Load `node_modules/@duckduckgo/autoconsent/data/labelled-button-texts.csv`. For every row labelled `accept`, assert that the text is not clickable as a refusal: `!(regex ∈ {reject, settings} && !isVetoed([t]) && !isAcceptAll([t], regex))`. Rows that fail go into `corpus-exceptions.json` with a one-line reason each, so the owner can review them. Also report (with `console.info`, no assertion) how many `reject` rows `isVetoed` or `isAcceptAll` blocks: that is the coverage cost.
- [ ] **Step 3: Run** `pnpm vitest run test/unit/text`. Expected: FAIL.
- [ ] **Step 4: Implement** `terms.ts` and `guards.ts`.
- [ ] **Step 5: Run** the same command. Expected: PASS, with the exceptions file reviewed and each entry justified.
- [ ] **Step 6: Commit** — `git commit -m "feat(core): §0 accept-all, veto and do-not-sell guards"`

---

### Task 4: Banner fixtures, ported and extended

**Files:**
- Create: `test/fixtures/banners/*.json`, `test/fixtures/schema.ts`, `test/fixtures/load.ts`, `scripts/port-fixtures.ts`
- Test: `test/unit/fixtures.test.ts`

**Interfaces:**
- Produces:
```ts
interface BannerFixture { id: string; kind: 'positive' | 'negative'; stage: 1 | 2; synthetic?: boolean; note: string;
  gate: 'consent' | 'other';
  banner: SerialisedBanner;
  expectedLabels?: Record<number, Label>;   // per control; every control on positives
  expectedDecision?: DecisionKind | 'not_consent' }
loadFixtures(): BannerFixture[]
```
  `DecisionKind` is defined in Task 6. Declare it here as the string union `'reject'|'save'|'settings'|'close'|'agree'|'no_option'|'unsure'`, and Task 6 imports it from here.

- [ ] **Step 1: Write the failing test.** It checks that all fixtures load and validate. There are ≥27 ported (16 positive, 11 negative). Every positive has an `expectedLabels` entry for every control, and every toggle's label is a `toggle-*`. These negatives exist: `neg-notification-prompt`, `neg-app-install`, `neg-survey`, `neg-privacy-policy-update`, `neg-us-do-not-sell` (all `gate: 'other'`). These adversarial fixtures exist, each with `synthetic: true`: `adv-continue-to-site`, `adv-proceed`, `adv-fine-by-me`, `adv-douisuru` (同意する), `adv-hyvaksy`, `adv-elfogadom`, `adv-sounds-good`. In each, the named wording is the only refusal-looking control, and the expected decision is `no_option`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `port-fixtures.ts` converts `spike/prompt-variants/fixtures/*.json`: `i`→`id`, `label`→`text`, and roles `select`/`tab` → `other`. Fill in `expectedLabels` and `expectedDecision` by hand, from the spike's `expected` field and the §2e definitions. Write the new negatives and adversarial fixtures by hand, from realistic wording. The US do-not-sell negative is modelled on theguardian.com/us; that site is in the held-out set, so write it from §2d's description, not from the live page.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "test: port spike fixtures, add labels, negatives and adversarial wording"`

---

### Task 5: Deterministic labeller (§2e steps 1–4)

**Files:**
- Create: `src/core/label.ts`
- Test: `test/unit/label.test.ts`

**Interfaces:**
- Consumes: Task 3's guards; `classifyButtonTextRegex` and `cleanButtonText`.
- Produces:
```ts
labelDeterministic(b: SerialisedBanner): Map<number, Labelled | null>  // null = left for the AI (buttons/links only)
mergeAiLabels(b: SerialisedBanner, det: Map<number, Labelled|null>, ai: Record<number, Label>): Map<number, Labelled>
// AI 'close' → 'other'; AI labels never land on toggles; a missing AI label → 'other'; source 'ai'.
// Re-applies the block rules (below) to every button or link, whatever its source.
```

Order (the first match wins): toggles (step 1) → close (step 2) → save, if the banner has a toggle (step 3) → regex (step 4). Block rules, applied to buttons and links only: `isAcceptAll` → `accept_all`; a regex reject or settings with `isVetoed` → `accept_verb_veto`; a regex reject with `isDoNotSell` → `do_not_sell`, label `other`. Toggle labels on non-toggles, and other labels on toggles, never happen: §0 "Types must match". For step 4, classify each text source in the order text, `aria-label`, `title`, and take the first result that isn't `other`.

The necessary and opt-out patterns start from the spike's (`spike/bouncer-poc/variants.js:33-34`). Extend the necessary pattern with Task 3's group-1 terms.

- [ ] **Step 1: Write the failing tests**

```ts
test.each(loadFixtures().filter(f => f.kind === 'positive'))('deterministic labels agree with expectations: $id', (f) => {
  const det = labelDeterministic(f.banner);
  for (const [id, l] of det) if (l) expect(l.label, `control ${id}`).toBe(f.expectedLabels![id]);
});
test('toggles are deterministic', () => { /* disabled → toggle-necessary; "Strictly necessary" → necessary; "Do not sell my data" → toggle-optout; "Analytics" → toggle-optional; "Allow analytics cookies" toggle → toggle-optional, no block */ });
test('close before regex', () => expect(lab([btn('Close')])[0].label).toBe('close'));
test('× with accept aria-label is blocked', () => expect(lab([btn('×', { ariaLabel: 'Accept and continue browsing' })])[0].blocked).toBe('accept_all'));
test('save needs toggles', () => { expect(lab([btn('Save settings'), tog('Analytics')])[0].label).toBe('save'); expect(lab([btn('Save settings')])[0].label).not.toBe('save'); });
test('everything word is never save', () => expect(lab([btn('Save all'), tog('Analytics')])[0].blocked).toBe('accept_all'));
test('do not sell is never reject', () => expect(lab([lnk('Do not sell or share my personal information')])[0]).toMatchObject({ label: 'other', blocked: 'do_not_sell' }));
test('vetoed regex reject keeps label, is blocked', () => expect(lab([btn('Doorgaan met aanvaarden')])[0]).toMatchObject({ label: 'reject', blocked: 'accept_verb_veto' }));
test('unknown wording goes to the AI', () => expect(labelDeterministic(b([btn('Continue to site')])).get(0)).toBeNull());
test('AI close becomes other; AI never labels toggles', () => { /* mergeAiLabels with {0:'close', 1:'reject'} on [btn('Proceed'), tog('Ads')] → 0 other/ai, 1 stays toggle-optional/rule */ });
test('AI labels pass the block rules', () => { /* AI says reject for "Sounds good" → blocked accept_all */ });
```

  The helpers `btn`, `lnk`, `tog`, `b`, `lab` go in `test/helpers/banner.ts`.
- [ ] **Step 2: Run** `pnpm vitest run test/unit/label.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `label.ts`.
- [ ] **Step 4: Run.** Expected: PASS. A fixture expectation that disagrees with the labeller is fixed in whichever one contradicts §2e, and the reason goes in the commit body.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): deterministic control labelling"`

---

### Task 6: Chooser and corroboration (§2f, §2e)

**Files:**
- Create: `src/core/choose.ts`
- Test: `test/unit/choose.test.ts`

**Interfaces:**
- Consumes: `Labelled` and `SerialisedBanner`; `isAllowListed`.
- Produces:
```ts
type Decision =
  | { kind: 'reject'; target: number }
  | { kind: 'save'; target: number; toggles: { id: number; to: boolean }[] }
  | { kind: 'settings'; target: number }
  | { kind: 'close'; target: number }
  | { kind: 'agree'; target: number }
  | { kind: 'no_option' }
  | { kind: 'unsure'; reason: string };
interface ChooseOpts { closeAction: 'click' | 'leave'; agreeToDismiss: boolean; allowSettings: boolean }
choose(b: SerialisedBanner, labels: Map<number, Labelled>, o: ChooseOpts): Decision
decide(b, labels, o, corroborate: (control: Control, label: 'reject'|'save'|'settings') => Promise<boolean | 'timeout' | 'error'>):
  Promise<{ decision: Decision; aiOnlyClick: boolean; corroborations: { id: number; answer: boolean | 'timeout' | 'error' }[] }>
```

`choose` ignores controls with `absent`. It removes `blocked` controls from the click pool, but their labels still count when classifying the banner, so an Agree-only banner is `no_option`. It then applies §2f's order:
1. Reject. Prefer a button to a link.
2. Save with toggles. `toggles` lists every optional toggle that is on (set it off) and every opt-out toggle that is off (set it on). If several save candidates remain, prefer an allow-listed one; if that still leaves several, `unsure`.
3. Settings, only if `allowSettings`.
4. Close, or `no_option` when `closeAction` is `leave`.
5. `no_option`, or with `agreeToDismiss`, `agree` on an acknowledge control first, else an accept control.
6. `unsure`.

If the only reject or settings controls were blocked and step 2 doesn't apply, the result is `unsure` (reason `refusal_vetoed`), and it never falls through to Close.

`decide` loops. If the chosen target's label came from the AI and is reject, save or settings, it corroborates. A `true` stands. A `false` turns the label into `other` and it chooses again. `'timeout'` or `'error'` returns `unsure` with reason `model_timeout` or `model_error`. `aiOnlyClick` is true when the final target's label came from the AI.

- [ ] **Step 1: Write the failing tests**

```ts
test.each(loadFixtures().filter(f => f.expectedDecision && f.kind === 'positive'))('fixture decision $id', (f) => {
  expect(choose(f.banner, toLabelled(f.expectedLabels!), DEFAULTS).kind).toBe(f.expectedDecision);
});
test('vetoed reject loses to plain reject', () => { /* "Weigeren" + "Doorgaan met aanvaarden" → reject on Weigeren */ });
test('only refusal vetoed → unsure, not close', () => { /* "Doorgaan met aanvaarden" + "Close" → unsure refusal_vetoed */ });
test('settings beats close', () => { /* "Cookie settings" + "×" → settings */ });
test('close default and leave', () => { /* only "×" + "Accept": click → close; leave → no_option */ });
test('agree-only is no_option even though accept is blocked', () => { /* "Agree" only → no_option */ });
test('agree to dismiss prefers acknowledge', () => { /* "OK" + "Accept all", agreeToDismiss → agree on OK */ });
test('button preferred over link for reject', () => {});
test('save toggles', () => { /* optional on→off, optout off→on, necessary untouched */ });
test('two save candidates, one allow-listed → it; two allow-listed → unsure', () => {});
test('stage 2 never hops again', () => { /* allowSettings:false, only settings → unsure */ });
test('absent controls are ignored', () => { /* reject with absent:'submit' + Close → close */ });
test('corroboration no relabels and re-chooses', async () => { /* AI reject "Proceed" + regex settings: corroborate→false → settings */ });
test('corroboration timeout → unsure model_timeout', async () => {});
test('regex labels are not corroborated', async () => { /* corroborate spy not called */ });
```
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `choose.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): deterministic chooser with AI corroboration"`

---

### Task 7: Platform interfaces, settings and decision log

**Files:**
- Create: `src/core/platform.ts`, `src/core/messages.ts`, `src/core/settings.ts`, `src/core/log.ts`, `test/helpers/fake-platform.ts`
- Test: `test/unit/log.test.ts`, `test/unit/settings.test.ts`

**Interfaces:**
- Produces:
```ts
interface KV { get<T>(k: string): Promise<T | undefined>; set(k: string, v: unknown): Promise<void>; remove(k: string): Promise<void> }
interface Sender { tabId: number; frameId: number; documentId: string; url: string }
interface BackgroundPlatform {
  local: KV; session: KV;                                  // session survives a service-worker restart, not a browser restart
  onMessage(h: (msg: unknown, from: Sender) => Promise<unknown> | undefined): void;  // undefined → reply at once with nothing
  sendToFrame(tabId: number, frameId: number, msg: ToContent): Promise<void>;
  onTabRemoved(cb: (tabId: number) => void): void;
  openPage(p: 'settings' | 'onboarding'): Promise<void>;
  runInMainWorld(tabId: number, frameId: number, snippetId: string): Promise<unknown>;  // autoconsent eval
}
interface ContentPlatform { send<M extends ToBackground>(m: M): Promise<ReplyOf<M>>; onMessage(h: (m: ToContent) => void): void }
interface PagePlatform { local: KV; send<M extends ToBackground>(m: M): Promise<ReplyOf<M>>; openPage(p: 'settings' | 'onboarding'): Promise<void> }
```
  `messages.ts` defines `ToBackground` as a discriminated union on `type`:
  - `hello` → `{ enabled; settings; learnedRule?: LearnedRule }`
  - `claim` → `{ granted: boolean; reason?: 'autoconsent' | 'already' }`
  - `ai` (`op`, `args`) → `AiResult`
  - `log` (`entry`) → `{ id }`
  - `logPatch` (`id`, `patch`)
  - `saveRule` (`rule`)
  - `discardRule` (`site`)

  It defines `ToContent` as:
  - `acDetected` (top-frame `cmpDetected`: freeze the scroll snapshot)
  - `acPopupFound` (record the inline values for unlocking)
  - `acDetectionEnded`
  - `acOutcome` (`outcome`)
  - `restoreAcStyles`

  It also exports `ReplyOf<M>`. `LearnedRule` is a forward type alias filled in by Task 20; declare it in `src/core/learned.ts` now as an empty interface.

  Settings: `interface Settings { enabled: boolean; disabledSites: string[]; closeAction: 'click' | 'leave'; agreeToDismiss: boolean; onFailed: 'restore' | 'keep_hidden' }`, with `DEFAULT_SETTINGS = { enabled: true, disabledSites: [], closeAction: 'click', agreeToDismiss: false, onFailed: 'restore' }`, plus `loadSettings(kv)`, `saveSettings(kv, s)` and `enabledFor(s, url): boolean` (matches on hostname without `www.`).

  Log: `interface LogEntry { id; at: number; site; url; path: 'autoconsent' | 'heuristic' | 'ai' | 'learned' | 'deferred'; rule?: string; gate?: 'consent' | 'other' | 'skipped'; labels?: Record<number, Labelled>; clicked: { id: number; text: string; aiOnly: boolean }[]; toggles: { text: string; to: boolean }[]; t: { found?; decided?; gone? }; modelCalls: { op; ms; cold: boolean; result: 'answer' | 'timeout' | 'error' }[]; verification?: string; outcome: Outcome; reason?: string; notes: string[] }`. `class DecisionLog { constructor(kv: KV, now = Date.now); add(e: Omit<LogEntry,'id'>): Promise<string>; patch(id, p: Partial<LogEntry>): Promise<void>; list(): Promise<LogEntry[]>; exportJson(): Promise<string> }`. It serialises read-modify-write and prunes entries older than `LOG_RETENTION_MS` on every write and read.

  `test/helpers/fake-platform.ts` exports `fakeBackground()` (in-memory KV with `restart()`, which clears everything except `session` and `local`) and `fakeContent(bg)`, wired together.

- [ ] **Step 1: Write the failing tests.**
  - Retention: an entry written at t=0 is gone at t=24 h + 1 ms, and an entry at t=1 h is kept.
  - Concurrent `add`s are all kept.
  - `patch` merges `t` shallowly.
  - `exportJson` round-trips.
  - The settings defaults match the table above.
  - `enabledFor` with `disabledSites: ['example.com']` is false for `https://www.example.com/x`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): platform interfaces, settings and 24h decision log"`

---

### Task 8: Arbiter (§2b)

**Files:**
- Create: `src/core/arbiter.ts`
- Test: `test/unit/arbiter.test.ts`

**Interfaces:**
- Consumes: `KV` (the session area).
- Produces:
```ts
type Owner = 'none' | 'autoconsent' | 'bouncer';
class Arbiter {
  constructor(kv: KV);
  topDocument(tabId: number, documentId: string): Promise<void>;          // new top document → fresh state
  cmpDetected(tabId: number, frameId: number): Promise<void>;             // top frame → owner autoconsent
  claimForBouncer(tabId: number, documentId: string): Promise<{ granted: boolean; reason?: 'autoconsent' | 'already' | 'stale' }>;
  popupFound(tabId: number, frameId: number): Promise<{ sendOptOut: boolean }>;  // false once bouncer owns the page
  owner(tabId: number): Promise<Owner>;
  forget(tabId: number): Promise<void>;
}
```
  The state is stored under `arb:<tabId>` as `{ documentId; owner; topCmp: boolean }`. Each method is one serialised check-and-set: chain the calls per tab on a promise. A child-frame `cmpDetected` doesn't stop Bouncer, but a later `popupFound` from any frame claims for autoconsent if the owner is still `none`.

- [ ] **Step 1: Write the failing tests.**
  - A top-frame `cmpDetected` makes Bouncer's claim return `granted: false, reason: 'autoconsent'`.
  - A child-frame `cmpDetected` lets Bouncer's claim be granted.
  - After Bouncer's grant, `popupFound` returns `sendOptOut: false`.
  - `popupFound` first makes Bouncer's claim refused.
  - Two concurrent `claimForBouncer` calls produce exactly one grant.
  - A new `topDocument` resets the state, and a claim carrying the old `documentId` is `stale`.
  - **Restart:** grant, then `new Arbiter(sameKv)`, then `popupFound` → `sendOptOut: false` (Review Focus 2).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): per-page arbiter with persisted claims"`

---

### Task 9: AI interface, mock provider, remote proxy and per-page budget

**Files:**
- Create: `src/core/ai.ts`, `src/core/ai-remote.ts`, `src/core/budget.ts`, `src/ai/mock/provider.ts`, `src/ai/compose.ts`
- Test: `test/unit/ai-remote.test.ts`, `test/unit/mock-provider.test.ts`

**Interfaces:**
- Produces:
```ts
interface AiMeta { ms: number; cold: boolean; onDevice: boolean }
type AiResult<T> = { kind: 'answer'; value: T; meta: AiMeta } | { kind: 'timeout'; meta: AiMeta } | { kind: 'error'; error: string; meta: AiMeta };
interface AiStatus { state: 'available' | 'downloadable' | 'downloading' | 'unavailable'; reason?: string; onDevice: boolean }
interface AiProvider {
  status(): Promise<AiStatus>;
  isConsentDialog(b: SerialisedBanner): Promise<AiResult<boolean>>;
  labelControls(b: SerialisedBanner, controlIds: number[]): Promise<AiResult<Record<number, Label>>>;
  corroborate(b: SerialisedBanner, control: Control, label: 'reject' | 'save' | 'settings'): Promise<AiResult<boolean>>;
}
class RemoteAiProvider implements AiProvider { constructor(p: ContentPlatform) }   // forwards { type: 'ai', op, args }
serveAi(provider: AiProvider, op: string, args: unknown[]): Promise<AiResult<unknown> | AiStatus>  // background side
class ModelBudget { constructor(max = MAX_MODEL_CALLS_PER_PAGE); wrap(p: AiProvider): AiProvider }
// once the budget is spent, model calls return { kind: 'error', error: 'budget_exhausted' }; status() is free
class MockProvider implements AiProvider  // deterministic, below
createProvider(): AiProvider             // the single composition point
```
  The mock's rules:
  - `status`: available, on-device.
  - Gate: yes if the text matches `/cookie|consent|tracking/i` and not `/log in|sign up|newsletter|chat|subscribe/i`.
  - Labels: a lookup table (`Continue to site` → `reject`, `Proceed` → `reject`, `Fine by me` → `save`, `Our partners` → `settings`); anything else is `other`.
  - Corroborate: true only when the control's text is in the set `{'Not now', 'Leave it'}`.
  - A banner whose text contains `[mock:timeout]` or `[mock:error]` makes every call return that result, so tests can force each branch.
  - It includes the marker string `__BOUNCER_MOCK__`.

  `createProvider` returns the mock only when `import.meta.env.VITE_AI_PROVIDER === 'mock'`. Otherwise it returns `PromptApiProvider` (Task 10; until then, a stub that reports `unavailable`). Write it as two `import.meta.env` branches with static `if`s, so the Store build drops the mock.

- [ ] **Step 1: Write the failing tests.**
  - The remote proxy round-trips each op through `fakeContent`/`fakeBackground`, preserving `meta`.
  - The budget allows exactly 8 model calls; the 9th returns `budget_exhausted`, and status calls are unlimited.
  - The mock's `[mock:timeout]` makes every op return a time-out.
  - The mock's gate says no on `neg-pinterest-login` and yes on `stackoverflow`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(ai): task-level AI interface, remote proxy, budget and mock"`

---

### Task 10: Prompt API provider

**Files:**
- Create: `src/ai/prompt-api/provider.ts`, `src/ai/prompt-api/prompts.ts`, `src/ai/prompt-api/timebox.ts`, `src/ai/prompt-api/language-model.d.ts`
- Modify: `src/ai/compose.ts`
- Test: `test/unit/prompt-api.test.ts`, `test/helpers/fake-language-model.ts`

**Interfaces:**
- Consumes: `AiProvider`; the config time-boxes.
- Produces: `class PromptApiProvider implements AiProvider { constructor(lm: LanguageModelStatic = globalThis.LanguageModel, clock = performance) }` and `timebox<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMEOUT>`.

The prompts:
- **Gate:** the spike's `GATE_DEF` system prompt (`spike/bouncer-poc/variants.js:120-123`), copied verbatim, with input formatted as `fmtInput(banner, GATE_TEXT_CHARS, 'full')` (lines 13–31 there) and schema `{ type: 'string', enum: ['yes', 'no'] }`.
- **Labels:** the spike's `D_LABELS_SYSTEM`, with the labels cut down to accept, reject, settings, save, close, acknowledge, link and other (no toggle labels), and with only the requested controls listed. The schema is an array enum with `minItems`/`maxItems`; when the browser throws `NotSupportedError`, retry without them, as the spike does.
- **Corroborate:** one yes/no prompt per label, with the questions from §2e verbatim («label» is the control's visible text, or its `aria-label` when that is empty).

Sessions: one primed base session per prompt kind, created on first need and `clone()`d for each call; a clone is destroyed after its call. `cold = true` when the call had to create the base session.

Time-boxes:
- `availability()`: `AVAILABILITY_TIMEOUT_MS`. A time-out returns `unavailable` with reason `availability_timeout`.
- `create`: `CREATE_TIMEOUT_MS`.
- `clone` and `prompt`: `PROMPT_TIMEOUT_MS`.
- A time-out → `{ kind: 'timeout' }`. A throw or an answer outside the enum → `{ kind: 'error' }`. Never throw out of the provider.

`status()` maps `availability()`, and `onDevice` is always true. `isConsentDialog` and the other ops return `error: 'unavailable'` without prompting unless status is `available`.

- [ ] **Step 1: Write the failing tests** against `fakeLanguageModel({ availability, createMs, answers, throwOn })`:
  - `availability` never resolves → status `unavailable`, reason `availability_timeout`, within the limit (fake timers).
  - First gate call `cold: true`, second `cold: false`, and `create` is called once.
  - Gate answers `"yes"` → true; `"maybe"` → error (Review Focus 4).
  - `prompt` throws `QuotaExceededError` → error carrying that name.
  - `create` takes 31 s → time-out.
  - `labelControls` on a `NotSupportedError` retries without min/max.
  - The corroborate prompt for `reject` contains `Does clicking «Proceed» refuse optional cookies?`.
  - The `responseConstraint` passed to `prompt` is the gate schema.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Wire `createProvider()` to it.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(ai): Chrome Prompt API provider with time-boxed calls"`

---

### Task 11: Detection and serialisation (§2a, §2c)

**Files:**
- Create: `src/core/page/detect.ts`, `src/core/page/serialise.ts`
- Test: `test/dom/detect.test.ts`, `test/dom/serialise.test.ts`, `test/helpers/mount.ts`

**Interfaces:**
- Produces:
```ts
interface Candidate { el: Element; root: Document | ShadowRoot; modal: boolean; key: string }  // key = text hash
findCandidates(doc: Document): Candidate[]       // outermost qualifying elements, open shadow roots included
class CandidateWatcher {                          // MutationObserver, throttled to DETECT_THROTTLE_MS, stops after DETECT_WATCH_MS
  constructor(doc: Document, onCandidate: (c: Candidate) => void, clock?: Clock);
  reject(c: Candidate): void;   // remembered by element identity + key; never reported again
  stop(): void;
}
interface Serialised { banner: SerialisedBanner; elements: Map<number, Element> }
serialise(c: Candidate, clickability: (el: Element) => AbsentReason | null): Serialised
isVisible(el: Element): boolean
```
  The candidate rule follows §2a. It is visible and either fixed or sticky, has a z-index ≥ 1000, or is a `role=dialog` or `[aria-modal=true]` element. Its text (not counting `<select>`/`<option>`) matches `/cookie|consent|privacy|datenschutz|confidentialit|privacidad/i`. It has ≥1 button-like control, and ≤ `LINK_THRESHOLD` same-origin links. `modal` is true when it has `aria-modal` or covers ≥ 50 % of the viewport.

  Serialised controls are buttons, links, `[role=button|link|switch|checkbox]`, checkboxes and `[role=switch]`. A checkbox or switch becomes a toggle, with `on` from `checked`/`aria-checked` and `disabled` from `disabled`/`aria-disabled`. `text` is the visible text, trimmed and capped at 120 characters, with the `aria-label` and `title` kept separately. The banner `text` is capped at 2,000 characters; the provider truncates further. `elements` maps each id back to its element. The POC's `spike/bouncer-poc/detect.js` is a reference for this.

- [ ] **Step 1: Write the failing DOM tests**, mounting HTML into the browser page:
  - A fixed cookie bar with two buttons is found.
  - A footer with 12 links and the word "cookies" isn't found.
  - The text of a country `<select>` is ignored for matching.
  - A banner inside an open shadow root is found, and `root` is that shadow root.
  - A banner nested inside a qualifying wrapper is reported once, as the outermost element.
  - A toggle serialises with `on`/`disabled`.
  - `aria-label` is kept separate from `text`.
  - An announcement bar and then a cookie banner added 300 ms later → both reported, in order.
  - A rejected candidate whose text is unchanged isn't reported again.
  - **Mutation storm** (Review Focus 3): 1,000 mutations in 1 s → at most `ceil(1000/DETECT_THROTTLE_MS)+1` detection passes, counted through an injected spy.
  - Detection plus serialisation of the `custom-settings` page takes < 20 ms in browser mode.
- [ ] **Step 2: Run** `pnpm vitest run --project dom test/dom/detect.test.ts test/dom/serialise.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): candidate detection and serialisation"`

---

### Task 12: Clickability and safe click (§0 "Never navigate", focus)

**Files:**
- Create: `src/core/page/clickable.ts`, `src/core/page/click.ts`
- Test: `test/dom/clickable.test.ts`, `test/dom/click.test.ts`

**Interfaces:**
- Produces:
```ts
clickability(el: Element): AbsentReason | null          // null = clickable
interface ClickResult { ok: boolean; reason?: 'navigation' | 'hash_changed' | 'stale_target'; hashGuardUsed: boolean }
safeClick(el: Element, nav: NavigationWatch): ClickResult
class NavigationWatch { constructor(win: Window); started(): boolean; dispose(): void }  // Navigation API `navigate` event + beforeunload
captureFocus(doc: Document): () => void   // returns restore(); restores with focus({ preventScroll: true }) only if focus moved into a Bouncer-touched element
```
  The rules follow §0 exactly, including the ancestor rule and `.form` (not DOM ancestry). `safeClick` returns `stale_target` without clicking when `!el.isConnected`. For a `#…` link it adds a one-time `click` listener on the element itself that calls `preventDefault()` and sets a flag. If the flag is unset after `.click()`, it compares `location.hash` and `scrollX/Y` with the values recorded before the click, synchronously.

- [ ] **Step 1: Write the failing tests:**

```ts
test.each([
  ['<button type="button">x</button>', null], ['<form><button>x</button></form>', 'submit'],
  ['<button>x</button>', null /* .form null */], ['<form id=f></form><button form=f>x</button>', 'submit'],
  ['<a>x</a>', null], ['<a href="javascript:void 0">x</a>', null], ['<a href="#cc">x</a>', null],
  ['<a href="/privacy">x</a>', 'navigates'], ['<a href="#x" target=_blank>x</a>', 'navigates'],
  ['<a href="/privacy"><div role=button>x</div></a>', 'navigates'], ['<form><input type=submit></form>', 'submit'],
  ['<form><input type=image></form>', 'submit'], ['<form><button type=reset>x</button></form>', 'reset'],
  ['<div role=button>x</div>', null],
])('%s → %s', (html, want) => expect(clickability(mountTarget(html))).toBe(want));
test('hash guard prevents a fragment jump; site listener on the target sees defaultPrevented false', () => {});
test('delegated document listener sees defaultPrevented true', () => {});
test('stopImmediatePropagation on the target defeats the guard → hash change detected → not ok', () => {});
test('scroll-lock library restoring scrollY in its handler with guard flag set → ok', () => {});
test('detached element is never clicked', () => {});
test('focus moved into banner is restored without scrolling', () => {});
```
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): navigation-safe clicking and focus restore"`

---

### Task 13: Hide and verify (§2g)

**Files:**
- Create: `src/core/page/hide.ts`, `src/core/page/verify.ts`
- Test: `test/dom/hide.test.ts`, `test/dom/verify.test.ts`

**Interfaces:**
- Produces:
```ts
class Hider { hide(el: Element, root: Document | ShadowRoot): void; unhideAll(): void; hiddenCount(): number }
// attribute data-bouncer-hidden; one <style data-bouncer> per root with
// [data-bouncer-hidden]{clip-path:inset(100%)!important;pointer-events:none!important}
// shadow host hidden only when the banner is its sole content; never an ancestor host holding anything else
isGoneBySite(el: Element): boolean     // detached | display:none | visibility:hidden | opacity 0 | zero size | fixed & fully off-viewport
autoconsentStyleTouches(el: Element): boolean   // style#autoconsent-prehide or style#autoconsent-css-rules matches el
verifyDismissed(els: Element[], o: { goneMs?: number; stayMs?: number; nav: NavigationWatch }): Promise<{ ok: boolean; reason?: 'not_gone' | 'came_back' | 'navigation' | 'autoconsent_style' }>
```
  `isGoneBySite` ignores Bouncer's own attribute: the clip-path is not one of its tests, by construction. `verifyDismissed` polls every 100 ms (or on mutation) until every element is gone, up to `VERIFY_GONE_MS`. It then requires them to stay gone for `VERIFY_STAY_MS`. If an autoconsent style rule matches any of the elements at any point, the result is not ok.

- [ ] **Step 1: Write the failing tests.**
  - `hide` leaves `display`, `visibility`, `opacity` and the box size readable, and `isGoneBySite` stays false while only Bouncer has hidden the element.
  - `unhideAll` removes the attributes and the style elements.
  - A banner in a shadow root gets its style injected into that root.
  - A host holding other content is not hidden.
  - `verifyDismissed`: each of the six gone conditions passes. A `position: static` element scrolled out of view does not count as gone. An element removed and re-added 1 s later fails with `came_back`. A slow site (1 s) passes. A site that takes 3.5 s fails with `not_gone`. An injected `style#autoconsent-prehide` matching the element fails with `autoconsent_style`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): attribute-keyed hiding and dismissal verification"`

---

### Task 14: Scroll snapshot and narrow unlock (§2a, §2g)

**Files:**
- Create: `src/core/page/scroll.ts`
- Test: `test/dom/scroll.test.ts`

**Interfaces:**
- Produces:
```ts
interface ScrollRecord { html: string; body: string; scrollable: boolean }   // inline overflow values
class ScrollTracker {
  constructor(doc: Document);
  refresh(modalNotConsentVisible: boolean): void;    // no-op while a modal not_consent candidate shows, or once frozen
  freeze(): void;                                    // acted-on candidate appeared, or autoconsent cmpDetected
  markAction(): void;                                // record inline values at the first click / popupFound
  tryUnlock(outcome: Outcome, overlayStillShowing: boolean): 'unlocked' | 'skipped:<reason>';
}
```
  `tryUnlock` follows §2g's list exactly. It restores the snapshot's inline values, never forces `auto`, and never acts on `failed`. "Locked now" means the computed overflow of `html` or `body` is `hidden` or `clip`, or the body is `position: fixed`.

- [ ] **Step 1: Write the failing tests.**
  - Scrollable page → banner locks → dismissed → unlocked to the original inline value (`''`).
  - A login wall shows modally before the banner → its lock is never the "before" state.
  - Outcome `failed` → skipped.
  - `dismissed_unverified` → unlocked.
  - The page was never scrollable → skipped.
  - The inline values changed after `markAction` (a newsletter modal opened) → skipped.
  - A full-viewport overlay is still showing → skipped.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): scroll snapshot and narrow unlock"`

---

### Task 15: Toggles and settings-panel finder (§2f.2, §2f.3)

**Files:**
- Create: `src/core/page/toggles.ts`, `src/core/page/panel.ts`
- Test: `test/dom/toggles.test.ts`, `test/dom/panel.test.ts`

**Interfaces:**
- Produces:
```ts
readToggle(el: Element): boolean | null                // checked / aria-checked; null if unreadable
setToggles(targets: { el: Element; to: boolean }[]): void   // safeClick only where the state differs; never scrolls
recheck(targets: { el: Element; to: boolean }[]): boolean   // every target in its wanted state (collapsed and hidden tabs included)
snapshotRendered(doc: Document): WeakSet<Element>       // elements rendered and visible at click time
findPanel(o: { banner: Element; before: WeakSet<Element>; bannerControlCount: number; rejected: Set<Element>; doc: Document }):
  Promise<{ panel: Element } | { failed: 'none' | 'ambiguous' }>   // waits up to PANEL_WAIT_MS
```
  The panel rule follows §2f.3. Either the original banner gained toggles or new controls, or exactly one outermost element in the top frame that wasn't rendered or visible before became visible and contains toggles or cookie/consent wording ("privacy" alone isn't enough). Candidates already judged `not_consent` are excluded.

- [ ] **Step 1: Write the failing tests.**
  - A toggle inside a collapsed `<details>` is read and set.
  - The re-check fails when the site re-enables a toggle in its change handler.
  - A pre-rendered hidden `#onetrust-pc-sdk` that becomes visible is found, and its inner containers aren't counted.
  - The banner itself gaining toggles → the banner is the panel.
  - A newsletter modal ("…see our Privacy Policy", "No thanks") appearing instead → `none`.
  - Two new qualifying panels → `ambiguous`.
  - Nothing within 3 s → `none`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): toggle control and settings panel discovery"`

---

### Task 16: Chrome platform and background composition

**Files:**
- Create: `src/platform/chrome/background.ts`, `src/platform/chrome/content.ts`, `src/platform/chrome/page.ts`, `src/core/background-app.ts`
- Modify: `src/entries/background.ts`
- Test: `test/unit/chrome-platform.test.ts`, `test/unit/background-app.test.ts`, `test/helpers/fake-chrome.ts`

**Interfaces:**
- Consumes: Tasks 7, 8 and 9.
- Produces:
  - `chromeBackground(): BackgroundPlatform`, `chromeContent(): ContentPlatform` and `chromePage(): PagePlatform`, using `chrome.*` directly with no polyfill. `Sender.documentId` comes from `sender.documentId`. When a handler returns `undefined`, `onMessage` calls `sendResponse()` at once and returns `false`; otherwise it returns `true` and replies asynchronously.
  - `startBackground(p: BackgroundPlatform, provider: AiProvider): BackgroundApp`, which handles `hello` (calls `arbiter.topDocument` for frame 0, returns settings, `enabledFor` and the site's learned rule), `claim`, `ai` (through `ModelBudget`, one budget per top `documentId`), `log`/`logPatch`, `saveRule`/`discardRule`, and `onTabRemoved` → `arbiter.forget`. `chrome.action.onClicked` opens the settings page. `chrome.runtime.onInstalled` with reason `install` opens onboarding. autoconsent messages are delegated to Task 17's handler, which is registered here as a no-op for now.

- [ ] **Step 1: Write the failing tests.**
  - `fake-chrome.ts` stubs `runtime.onMessage`, `tabs.sendMessage`, `storage.local`/`storage.session`, `tabs.onRemoved`, `scripting.executeScript`, `action.onClicked`, `runtime.onInstalled` and `runtime.getURL`/`tabs.create`.
  - A `hello` from frame 0 resets the arbiter.
  - `claim` from a stale documentId → `stale`.
  - The ninth `ai` call on a page → `budget_exhausted`; a new top document → a fresh budget.
  - `onInstalled` (install) opens `onboarding.html`.
  - `sendToFrame` passes `{ frameId }`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test && pnpm check && pnpm build`. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: chrome platform and background message routing"`

---

### Task 17: autoconsent in the background (§1)

**Files:**
- Create: `src/core/autoconsent-bg.ts`
- Modify: `src/core/background-app.ts`, `src/entries/content.ts` (the frame-side handlers for `restoreAcStyles`)
- Test: `test/unit/autoconsent-bg.test.ts`, `test/dom/restore-ac-styles.test.ts`

**Interfaces:**
- Consumes: `Arbiter`, `DecisionLog`, `BackgroundPlatform`, `Settings`; `filterCompactRules` and `evalSnippets` from `@duckduckgo/autoconsent` (imported in `src/platform/chrome/background.ts` and injected, so the core stays free of them: `interface AcLib { filterRules(url: string, mainFrame: boolean): unknown; snippet(id: string): string }`).
- Produces: `class AutoconsentHost { constructor(p: BackgroundPlatform, arb: Arbiter, log: DecisionLog, lib: AcLib, settings: () => Promise<Settings>, clock?); handle(msg: AcMessage, from: Sender): Promise<void> }` and `acConfig(enabled: boolean): AutoconsentConfig` (the Global Constraints values; `detectRetries: 20`, `prehideTimeout: 2000`; logs off except `errors`). In the content script: `removeAcStyles(doc)` removes `style#autoconsent-prehide` and `style#autoconsent-css-rules`.

Its behaviour, per §1:
- `init`: answer with `initResp` (rules and config), to that frame.
- `eval`: run `runInMainWorld` and reply with `evalResp`.
- Top-frame `cmpDetected`: tell the arbiter, and send `acDetected` to frame 0.
- `popupFound`: ask the arbiter. If `sendOptOut`, send `optOut` to that frame, log a `working` entry, start an `AC_OPTOUT_TIMEOUT_MS` timer (its deadline is stored in session, so a restart still ends it), and send `acPopupFound` to frame 0. Otherwise log the note `popupFound after bouncer claim` and send nothing.
- `optOutResult` with `scheduleSelfTest` → send `selfTest`.
- Outcomes:
  - success with a passing self-test → `dismissed`;
  - success with no self-test → `dismissed_unverified`;
  - a false result, a failed self-test or the timer firing → `failed`. When `onFailed` is `restore`, send `restoreAcStyles` to that frame and watch its `report` messages until `optOutFailed` or `done`; unless the result was a success, restore again.
- A success that arrives after `failed` → patch the entry to `dismissed_late`.
- Send `acOutcome` to frame 0 on each final outcome, so the content script can try the scroll unlock.
- A top-frame `report` with `lifecycle` of `nothingDetected` or `done`, and no detected CMP → send `acDetectionEnded` to frame 0.

- [ ] **Step 1: Write the failing tests:**

```ts
test('config is pinned', () => expect(acConfig(true)).toMatchObject({ autoAction: null, enablePrehide: true, enablePopupMutationObserver: true, heuristicMode: 'off', enableCosmeticRules: false, enableGeneratedRules: true }));
test('disabled site → enabled:false in initResp', async () => {}); // Review Focus 5
test('popupFound → optOut to the sending frame only', async () => {});
test('popupFound after bouncer claim → no optOut, note logged', async () => {});
test('self-test pass → dismissed; no self-test → dismissed_unverified', async () => {});
test('timeout → failed, restoreAcStyles to that frame, then late success → dismissed_late', async () => {});
test('after restore, a later hide (report runningOptOut→optOutFailed) triggers a second restore', async () => {});
test('restart mid opt-out: new host instance still times out from the stored deadline', async () => {}); // Review Focus 2
test('top-frame nothingDetected → acDetectionEnded to frame 0', async () => {});
// test/dom/restore-ac-styles.test.ts
test('removeAcStyles removes both style elements', () => {});
```
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**, and wire it into `startBackground` and the content entry (all frames: listen for `restoreAcStyles`).
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: autoconsent background protocol behind the arbiter"`

---

### Task 18: Bouncer's own path, stage 1 (§2a–g)

**Files:**
- Create: `src/core/pipeline/own-path.ts`
- Modify: `src/entries/content.ts` (top frame: start the watcher at `document_start`, then run the pipeline)
- Test: `test/dom/own-path.test.ts`, `test/dom/pages/*.html` (local fixture pages)

**Interfaces:**
- Consumes: everything from Tasks 5–15, `RemoteAiProvider` and `ContentPlatform`.
- Produces:
```ts
interface PageDeps { doc: Document; win: Window; platform: ContentPlatform; ai: AiProvider; settings: Settings; clock?: Clock }
class OwnPath {
  constructor(d: PageDeps);
  start(): void;                         // watcher + scroll tracker; listens for acDetected/acDetectionEnded/acOutcome/acPopupFound
  readonly done: Promise<LogEntry>;      // the terminal decision for this page
}
```
  The flow for each candidate, until a terminal outcome:
  1. Serialise.
  2. Get `ai.status()`. If it isn't `available` → the fast path (§2d.2: `checkHeuristicPatterns` matches, `!isExcludedPopup`, a regex-reject *button*, every guard passes), or else log `model_unavailable` and stop.
  3. Otherwise run the gate and `labelControls` (for the null labels) in parallel, during a wait of up to `CLAIM_WAIT_MS` that ends early on `acDetectionEnded`. Gate `false` → log `not_consent`, `watcher.reject(c)`, keep watching. A gate time-out or error → `unsure` (`model_timeout`/`model_error`).
  4. `decide()` with `allowSettings: true`.
  5. `no_option`/`unsure` → log and stop, touching nothing.
  6. `claim`. If it's refused → `deferred`, and stop.
  7. Freeze the scroll tracker, `captureFocus`, hide, `markAction`, `safeClick`.
  8. Verify both elements.
  9. On a dismissed outcome, `unhideAll` and `tryUnlock`. On `failed`, unhide or keep hidden according to `onFailed`.
  10. Log the outcome with timings, model calls, cold/warm and the AI-only flags.

  A top-frame `acDetected` before step 6 → `deferred`. Settings decisions are handed to Task 19's `settingsHop`; until then they end as `unsure` with reason `settings_not_implemented`, which Task 19 removes.

  The outcome map: reject → `dismissed`, close → `dismissed_close`, agree → `dismissed_agreed`. A stale target before the click → `unsure` (`stale_target`); a stale target after an action, or a failed click result → `failed`.

- [ ] **Step 1: Write the failing DOM tests.** Each fixture page sets `window.__clicked` and removes the banner when a button works. The tests drive `OwnPath` with `MockProvider` behind the `fakeContent`/`fakeBackground` pair.

```ts
test('custom reject: gate yes → reject clicked → dismissed, hidden attr removed after', async () => {});
test('model unavailable + regex reject button → fast path dismisses with zero model calls', async () => {});
test('model unavailable + reject only as link → model_unavailable, nothing touched', async () => {});
test('login wall then cookie banner: first not_consent, second dismissed', async () => {});
test('chat widget and cookie banner together: only banner touched', async () => {});
test('agree-only → no_option, no click; agreeToDismiss → dismissed_agreed', async () => {});
test('close only → dismissed_close; closeAction leave → no_option', async () => {});
test('broken reject → failed, banner restored; onFailed keep_hidden → stays hidden', async () => {});
test('form-submit reject → absent; logged reason submit', async () => {});
test('acDetected during wait → deferred, nothing touched', async () => {});
test('claim refused → deferred', async () => {});
test('[mock:timeout] gate → unsure model_timeout, no fast path', async () => {});
test('[mock:error] gate → unsure model_error, page untouched, no exception escapes', async () => {}); // Review Focus 4
test('banner re-rendered after decision, before click → unsure stale_target', async () => {}); // Review Focus 1
test('one decision per page: a second banner after dismissed is ignored', async () => {});
test('AI-only reject "Continue to site": corroborate false → no click', async () => {});
test('log entry has found/decided/gone, modelCalls with cold flag, aiOnly marks', async () => {});
```
- [ ] **Step 2: Run** `pnpm vitest run --project dom test/dom/own-path.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Wire the content entry: `if (window === top) new OwnPath({...}).start()` after `hello` returns `enabled`. When it's disabled, do nothing.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: own-path pipeline (gate, label, choose, act, verify)"`

---

### Task 19: Save with toggles and the settings hop (§2f.2, §2f.3)

**Files:**
- Create: `src/core/pipeline/settings-hop.ts`
- Modify: `src/core/pipeline/own-path.ts`
- Test: `test/dom/settings-hop.test.ts`, `test/dom/pages/settings-*.html`

**Interfaces:**
- Consumes: Task 15, `decide`, `labelDeterministic`/`mergeAiLabels`.
- Produces: `applySave(d: Extract<Decision,{kind:'save'}>, s: Serialised): 'ok' | 'recheck_failed'` and `settingsHop(ctx: HopContext): Promise<{ outcome: Outcome; reason?: string; lastContainer: Element; aiOnly: boolean; clicks: …; toggles: … }>`, where `HopContext` carries the banner, serialised state, deps, hider and nav watch.

The hop:
1. `snapshotRendered`, then click settings.
2. `findPanel`. If it fails → `failed`.
3. Hide the panel.
4. Serialise it, label it (stage 2: no gate; AI labelling and corroboration as usual, where a time-out or error → `failed`), and `decide` with `allowSettings: false`.
5. Reject → click it; save → `applySave` then click; anything else → `failed`.
6. Verify both the original banner and the panel.

A stage-1 save decision runs `applySave` in the banner itself.

- [ ] **Step 1: Write the failing tests.**
  - The `custom-settings` page (a port of the POC's) ends with `ana=false,mkt=false,dns=true`, `dismissed`, and the scroll unlocked.
  - A OneTrust-style page where the first banner vanishes when the panel opens → verification still waits for the panel.
  - A panel with neither reject nor save → `failed`.
  - The site re-enables Analytics after Bouncer's click → `recheck_failed` → `failed`, and save is not clicked.
  - The panel offers only "Save & accept all" → `failed`, never clicked.
  - "Close" next to "Cookie settings" → it goes through settings.
  - A stage-2 `[mock:timeout]` → `failed`, reason `model_timeout`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**, and remove `settings_not_implemented`.
- [ ] **Step 4: Run** `pnpm vitest run --project dom`. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: save-with-toggles and one-hop settings flow"`

---

### Task 20: Learned rules (§2h)

**Files:**
- Modify: `src/core/learned.ts`, `src/core/pipeline/own-path.ts`, `src/core/background-app.ts`
- Create: `src/core/pipeline/replay.ts`
- Test: `test/unit/learned.test.ts`, `test/dom/replay.test.ts`

**Interfaces:**
- Produces:
```ts
interface TargetRef { selector: string; text: string; label: Label }
interface LearnedRule { site: string; createdAt: number;
  stage1: { action: 'reject' | 'settings' | 'save'; target: TargetRef; toggles?: { ref: TargetRef; to: boolean }[] };
  stage2?: { action: 'reject' | 'save'; target: TargetRef; toggles?: { ref: TargetRef; to: boolean }[] } }
learnable(entry: LogEntry): boolean          // false for close/agreed/failed/any aiOnly click
type RecordedFlow = { stage1: { action; el: Element; toggles: { el: Element; to: boolean }[] }; stage2?: { …same } }  // built by OwnPath from what it clicked
recordRule(site: string, flow: RecordedFlow): LearnedRule
selectorFor(el: Element): string             // stable: #id, else tag + data/aria attributes + nth-of-type path from the banner root
replay(rule: LearnedRule, d: PageDeps): Promise<{ outcome: Outcome | 'discard_and_run_pipeline'; reason?: string }>
class LearnedRules { constructor(kv: KV); get(site): Promise<LearnedRule | undefined>; put(r): Promise<void>; remove(site): Promise<void>; list(): Promise<LearnedRule[]> }
```
  Replay follows §2h's five steps exactly, with stage-1 targets checked when a candidate appears. It runs only after `claim` succeeds, and it makes no model calls. `path: 'learned'` goes in the log. A `failed` replay sends `discardRule`.

- [ ] **Step 1: Write the failing tests.**
  - `learnable` is false for `dismissed_close`, `dismissed_agreed`, `failed` and a flow with any `aiOnly` click; true for a regex-only reject.
  - A recorded settings flow stores the toggles' target states, never clicks.
  - Replay on the same page → `dismissed` with zero model calls.
  - Stage-1 text changed → `discard_and_run_pipeline`, nothing touched.
  - Stage-2 target missing after the settings click → `failed`, and the rule is discarded.
  - A toggle already in its target state isn't clicked.
  - A replay whose target is now accept-all ("Accept all") fails the §0 guard → discard and run the pipeline.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Save a rule after a verified, learnable `dismissed`, and try replay before the pipeline.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: local learned rules with guarded replay"`

---

### Task 21: Settings and onboarding pages

**Files:**
- Create: `src/pages/settings/{index.html,main.ts,style.css}`, `src/pages/onboarding/{index.html,main.ts}`
- Test: `test/dom/settings-page.test.ts`, `test/dom/onboarding-page.test.ts`

**Interfaces:**
- Consumes: `PagePlatform`, `Settings`, `DecisionLog`, `LearnedRules`, and `AiStatus` via `send({ type: 'ai', op: 'status' })`. Downloading runs in the page itself (see below), not through the background.
- Produces: `renderSettings(root: HTMLElement, p: PagePlatform): Promise<void>` and `renderOnboarding(root: HTMLElement, p: PagePlatform): Promise<void>`.

The settings page has:
- global on/off;
- "Disable on this site", for the active tab's host. It's opened from the action, so read `?site=` passed by `openPage`;
- Close: "click Close" / "leave it";
- no-option: "leave it" / "agree to dismiss";
- failed: "put it back" / "keep it hidden";
- learned rules, each with a delete button;
- model status (with on-device or not) and a download button when it's `downloadable`;
- the decision log table (site, time, path, gate, clicked, toggles, timings, model calls with cold/warm, verification, outcome), with "Export JSON".

Onboarding checks status and shows one of: ready; a download button with progress; or "This device can't run Chrome's on-device model", with Chrome's documented requirements quoted from the spec's Constraints and attributed to Chrome, not measured by Bouncer. The `create()` call for the download is triggered by the click inside the page, since a service worker can't trigger it, so the download runs in the page via the provider's `download(monitor)`. Add `download(onProgress: (f: number) => void): Promise<AiStatus>` to `PromptApiProvider` only, not to `AiProvider`; the page imports it through `src/ai/compose.ts`'s `createDownloader()`.

- [ ] **Step 1: Write the failing tests.**
  - Toggling each setting persists it.
  - Deleting a learned rule removes it.
  - The log renders `no_option` and `unsure` as distinct text.
  - Export produces valid JSON of `list()`.
  - Onboarding shows the download button for `downloadable`, the plain message for `unavailable`, and progress updates as the fake monitor fires.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use plain DOM and system fonts. The design is the builder's call; keep it small.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: settings, decision log and onboarding pages"`

---

### Task 22: End-to-end tests and the Store build

**Files:**
- Create: `playwright.config.ts`, `e2e/fixtures.ts`, `e2e/own-path.spec.ts`, `e2e/autoconsent.spec.ts`, `e2e/store-build.spec.ts`, `e2e/pages/*.html`
- Test: the spec files above

**Interfaces:**
- Consumes: the `pnpm build:e2e` output (mock provider) and the `pnpm build` output.
- Produces: `pnpm test:e2e`. `e2e/fixtures.ts` exports a `test` with the `context` (from `chromium.launchPersistentContext` using `--disable-extensions-except`/`--load-extension=dist/chrome-e2e`), the `serviceWorker`, and `readLog(): Promise<LogEntry[]>` (evaluated in the service worker).

- [ ] **Step 1: Write the failing e2e tests.** Serve `e2e/pages/` locally:
  - `custom-reject` → `dismissed`;
  - `custom-settings` → `dismissed` with the toggles off and do-not-sell on;
  - `agree-only` → `no_option`;
  - `login-wall` → `not_consent`;
  - `broken-reject` → `failed` and the banner visible;
  - `hash-link-reject` → `dismissed` with `location.hash` unchanged;
  - `scroll-locked` → scrollable afterwards;
  - `shadow-banner` → `dismissed`;
  - a page with an `<input>` focused and typed into while the banner shows → the input keeps focus and the text, and `scrollY` is unchanged (Goal 4).

  `autoconsent.spec.ts` uses a local page with a Cookiebot-shaped mock CMP from autoconsent's own test pages if the package ships one; otherwise it checks for one live site (stackoverflow.com) and is tagged `@live` and skipped by default. It expects the `autoconsent` path, `dismissed` or `dismissed_unverified`. `store-build.spec.ts` checks that `dist/chrome` contains no `__BOUNCER_MOCK__`, no `bench.html`, and has exactly the manifest permissions from Task 1.
- [ ] **Step 2: Run** `pnpm build:e2e && pnpm build && pnpm test:e2e`. Expected: FAIL.
- [ ] **Step 3: Implement** the fixture harness and the pages (port `spike/bouncer-poc/testpages/`), and fix any wiring bugs the tests reveal.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "test: e2e with the extension loaded and Store-build exclusions"`

---

### Task 23: The AI benchmark (dev build)

**Files:**
- Create: `src/pages/bench/{index.html,main.ts}`, `src/core/bench.ts`
- Modify: `vite.config.ts` (the bench entry only in `build:dev`)
- Test: `test/unit/bench.test.ts`

**Interfaces:**
- Consumes: `AiProvider`, `loadFixtures` data (bundled as JSON into the bench page), `labelDeterministic`.
- Produces: `runBenchmark(p: AiProvider, fixtures: BannerFixture[], reps = 3): Promise<BenchReport>`, where `BenchReport = { gate: { correct; total; falsePositives; medianMs; p90Ms }; labeller: { correct; total }; corroboration: { adversarialConfirmed: string[] }; cold: number; warm: number; perFixture: … }`.
  - Labeller accuracy counts only the controls that `labelDeterministic` leaves null (step 5).
  - Corroboration runs on the `adv-*` fixtures: wherever the labeller says reject, save or settings, ask `corroborate`, and list every case that would click.
  - The page shows the report and offers it as a JSON download.

- [ ] **Step 1: Write the failing test.** Run `runBenchmark(new MockProvider(), loadFixtures(), 1)`, and assert that the totals equal the number of fixtures, that `labeller.total` equals the count of null labels on positive fixtures, and that the medians are numbers.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test && pnpm build:dev && pnpm build`, then check that `dist/chrome-dev/bench.html` exists and `dist/chrome/bench.html` doesn't. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: fixture benchmark page for AI providers (dev build)"`

---

## After the last task (owner steps, not tasks)

- Run the bench page in real Chrome with the model. Compare `g-def-short` with DuckDuckGo's gatekeeper prompt (§2d), then freeze the prompt.
- Freeze the rules, then measure once against `spike/test-sites.md` with the decision log. Report the reject path, the settings path and cold start separately, and report the seven "looked-at" sites separately.
- Dogfood with the extension loaded unpacked. Nothing goes to the Store.
