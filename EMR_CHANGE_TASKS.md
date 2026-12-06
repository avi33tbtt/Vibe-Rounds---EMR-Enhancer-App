# EMR Enhancer: change tracker

Repo: https://github.com/avi33tbtt/Vibe-Rounds---EMR-Enhancer-App
Reference: https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App

Put this file in the repo root as `EMR_CHANGE_TASKS.md`, commit and push it with each zip. That way every new session can read it and know what is done.

---

## "do next" protocol (read this first)

When you say **do next** (with the repo link, or this file attached):

1. Clone the repo from GitHub and read this file.
2. Do **only the first unticked chunk** below, and nothing else. Chunks are small so one chunk fits in one session.
3. Do not run the full test suite. Run only the one or two test files that touch the chunk, and only if they are quick. Say which I ran.
4. Deliver **one zip** containing only the changed, added and updated files (full final files, same folder paths as the repo, no patch files). Deleted files are listed in a `DELETED.txt` inside the zip, because a zip cannot delete anything.
5. The zip also contains this file with the finished chunk ticked, so it works as your tracker.
6. Reply with a short summary: what changed, what to delete by hand, how to check it in the browser.
7. If a chunk turns out bigger than expected, I stop at a safe point, tick only the part that is finished, and split the rest into new chunks here.

**You must do between sessions:** unzip over the repo, delete the files in `DELETED.txt`, commit and push. If you skip the push, the next chunk would be built on old code.

---

## Facts found while investigating (no code has been changed yet)

- **The reference repo's LLM is also server-side.** `VibeRounds-Clinical-Analytics-App` calls OpenRouter from `evidence.js` on the server and keeps the key in its database. Only its settings panel (model and key boxes) is copied here; the call itself will run from the browser, as you asked. If you wanted the reference's server design, say so before chunk L1.
- **Why elements and pathways show no code and no display:** no built-in element set has any `bindings`, so `codesUI()` prints blank rows with status "missing". Pathways are only lists of those sets.
- **Why "Verify live" seems broken:** with no bindings there is nothing to check, and the only feedback is one toast. Failures all say "unreachable". I could not test `tx.fhir.org` from the sandbox (no DNS), so that part is unconfirmed until you try it in a browser.
- `deid.js` is also used by `lint.js` (server record checks), so it stays.
- Test baseline on untouched code: 22 of 193 test files already fail (audit-row ordering, a jsdom `querySelectorAll` error from `modules/90-wire.js`). Do not treat those as new.

### Accepted trade-offs of a browser-side LLM

- The API key is stored in the browser (`localStorage`). Use a key with a spend limit.
- Server audit rows for AI calls and server-enforced hourly/daily limits go away.
- Only the whitelisted payload (diagnosis, library item titles/ids, optional instructions) is sent, after de-identification and a preview you must confirm.

---

## Chunks (do in this order)

Order matters: the browser LLM is added and wired **before** the server one is removed, so the app never loses AI in between.

### Quick fix

- [x] **Q1: "Start here" collapsed by default**
  - File: `modules/96-start-here.js`. Remove `details.setAttribute('open','')`.
  - Check: reload; the block is closed and opens on click.

### Codes tab: show codes (fix 3a)

- [x] **C1: bindings for vitals and monitoring sets, plus the code-mode switch**
  - File: `emr-enhancer.html` (`BUILTIN`: vitals, urine_io, glucose_ss, hba1c_mon).
  - Add candidate LOINC bindings (heart rate, systolic and diastolic BP, respiratory rate, temperature, SpO2, capillary glucose, HbA1c, 24 h urine volume). They stay "unverified" until the live check passes.
  - Owner decision 2026-12-07: each field carries a LOINC binding and a local binding (`vr.*` codes); a new selector on the Codes tab ("SNOMED CT + LOINC" or "Local codes", saved as `codeMode` in `vr_cfg`) decides which are shown, checked and exported. This reverses R2f-4c for the page built-ins.
- [x] **C2: bindings for disease sets**
  - Same pattern as C1: every field gets a standard binding and a `vr.*` local binding.
  - Done for 9 fields (dm_type, dm_hypo, ckd_stage, egfr, creat, dka_glu, dka_ph, dka_hco3, dka_k). Left uncoded on purpose, because I was not sure of the concept: duration, regimen, complications, aetiology, diet, all foot-ulcer fields, DKA times, all snake fields. Add codes later only if you give or confirm them.
  - Same file: dm_ctx, ckd_ctx, foot_ulcer, dka_ctx, snake_ctx (LOINC for labs such as creatinine, eGFR, pH, bicarbonate, potassium; SNOMED CT only where I am sure of the concept).
- [x] **C3: text-only fields and a clearer Codes table**
  - Mark free-text fields (history, plan, notes) as "text only, no code expected" so they stop counting as missing.
  - `codesUI()`: show "no code yet" instead of empty cells; summary says how many fields have no code.
  - Also check the OPD, IPD, complaint, exam and assessment sets (`modules/52-complaints.js`, `56-exam.js`, `58-assessment.js`).
  - Done as a rule, not a data edit: a field is "text only" when its type is text (or it is marked skip) and it has no code. That covers all the sets above. Their select, number, boolean and datetime fields have no codes and now show "no code yet"; coding them is not in the plan.

### Menu change (asked by the owner on 2026-12-07, done together with V1)

- [x] **Q2: "Start here" is the first item of the top menu; the second menu row is removed**
  - `emr-enhancer.html`: new first tab button and `#start` pane holding the cards; the steps row `#vrSteps` and the old `#vrStart` strip are gone. The Help button stays.
  - `modules/96-shell.js` draws Help only (the steps row is optional in the code). `modules/96-start-here.js`: the block is open inside its own tab (this undoes Q1, which only made sense while it sat on every page).
  - `test/shell.test.js` tests 6 and 7 rewritten for the new layout.

### Help block removed (asked by the owner on 2026-12-07, done together with L1)

- [x] **Q3: the Help button and the strip it sat in are gone**
  - `emr-enhancer.html`: `#vrShell` and its style rule removed, so the header is followed directly by the page content. `modules/96-shell.js` is kept but draws nothing without those elements. `test/shell.test.js` test 6 rewritten.

### Verify live (fix 3b)

- [x] **V1: honest feedback**
  - `liveCheck`, `verifyBinding`, `lookupCode`: message when no set is applied or nothing has a code; send `Accept: application/fhir+json`; record the real reason per code (HTTP status, network/CORS, not found, display mismatch) and show it in the Codes table.
- [x] **V2: "Test terminology server" button and one host setting**
  - Button calls `{txHost}/metadata` and reports reachable or not.
  - Make the page's `CFG.txHost` and the server CSP host come from the same setting (`TX_HOST`).
  - Done: `TX_HOST` is now the base URL (default `https://tx.fhir.org/r4`; a bare host gets `/r4`). The server puts it in the page as `<meta name="tx-host">` and uses its origin for the CSP. The button calls `{txHost}/metadata?_summary=true` and shows the result under the Codes buttons. A `vr_cfg` override in the browser still works but the CSP blocks any other host.
  - **Your turn:** try "Test terminology server" and "Verify live" in a real browser against `https://tx.fhir.org/r4` and tell me what the messages say. That part is still untested.

### Browser LLM (task 2)

- [x] **L1: browser LLM module (additive, nothing removed)**
  - New `modules/91-llm.js`: prompts, payload whitelist, request builder, provider call with timeout, JSON parsing (ported from `ai.js`).
  - `deid.js` made loadable in the browser (same pattern as `sdc.js`); `app.js` gets a `/deid.js` route.
  - `app.js` CSP: add `https://openrouter.ai` and `https://api.anthropic.com` to `connect-src`.
  - New `test/llm.test.js` (pure functions, fake fetch).
  - Done. The module has two steps for the page to use in L2: `EMR_LLM.prepare(kind, payload, config, known)` builds the exact de-identified request and a preview that never holds the key; `EMR_LLM.run(prepared)` sends it once. `EMR_LLM.parseModelJson(text)` reads the reply. The page passes the key, model and provider in; the module stores nothing. Anthropic calls from a browser send the header `anthropic-dangerous-direct-browser-access`. `deid.js` is now served at `/deid.js` and is the global `EmrDeid` in the page (`buildKnown` can be fed the patient list in L2).
- [x] **L2: Settings panel and page wiring**
  - `emr-enhancer.html`: replace the admin block with a collapsible "AI settings (OpenRouter)" panel (provider, model, key, Save, Clear key), stored in `localStorage`. Keep Demo mode.
  - Rework `AI`, `aiRefresh`, `renderAiPanel`, `applyAiState`, `confirmSend`, `callAI`, `aiRank`, `generate`; update the preview dialog text (sent from this browser; key never shown).
  - `modules/20-session.js`, `modules/40-patients.js`: adjust the `aiRefresh()` / `applyAiState()` calls.
  - AI no longer needs sign-in or a role.
  - Done. The panel is a collapsible "AI settings (OpenRouter)" (provider, model, key, Clear key) inside Settings; provider, model and key live in `localStorage` under `vr_llm`; the demo choice stays in `vr_set`. AI is "on" when a valid key and model are saved. The preview dialog now says the request is sent from this browser. Names and MRNs of loaded patients and local cases are fed to the de-identifier. `aiRefresh` is removed (nothing to ask a server); `modules/40-patients.js` no longer calls it. `modules/20-session.js` needed no change. Generate with Demo mode on works with no key. The old `test/ai-ui.test.js` (server AI) will fail until L3 deletes it.
- [x] **L3: remove the server-side LLM**
  - Delete `ai.js`, `test/ai.test.js`, `test/ai-ui.test.js`.
  - `app.js`: remove `require('./ai')` and `mountAi(...)`. `permissions.js`: remove `ai:use`, `ai:admin`.
  - New migration `043_drop_ai_settings.sql` drops `ai_settings` (never edit 004 or 005).
  - `env.txt`: remove the `AI_*` block. `docker-compose.yml`: fix the `AI_*` comment.
  - `deid.js`: remove `loadKnown(db)`.
  - Done. Also removed the now-unused `opts` AI hooks with `mountAi`. `test/create.test.js` still requires `../ai` for `genPrompt` and the safety tests still expect the AI routes and table: both are fixed in L4, so those files fail until then.
- [x] **L4: update the server tests**
  - `test/safety-routes.test.js`, `safety-concurrency.test.js`, `safety-content.test.js`, `safety-migrations.test.js`, `safety-data.test.js`, `create.test.js`.
  - Run only these files.
  - Done by hand. `create.test.js` now takes `genPrompt` from `modules/91-llm.js` (11 pass). In `safety-routes` the three AI routes, the two AI permissions and the AI audit steps are gone. In `safety-concurrency` the AI-limit test and its mock provider are gone. `safety-content`, `safety-migrations` and `safety-data` now expect no `ai_settings` table (migrations checks it is dropped). All six pass a syntax check. The five `safety-*` files need PostgreSQL and were **not run**; run them once on your machine (`npm test` or `node --test test/safety-*.test.js`) and tell me any failure.
- [x] **L5: docs**
  - `README.md` (AI section, roles table columns, file list), `docs/GO-LIVE-CHECKLIST.md`, and the new browser-key warning.
  - Done. Also one sentence in `docs/POLICY.md` section 3 item 5. Open item left in the checklist: one real provider call from a real browser.

### Added after L5 (asked by the owner on 2026-12-07)

- [x] **Q4: Orders and Medications tabs always visible**
  - They were hidden until sign-in with a role that can read orders. Now both tabs always show; without sign-in or the right role the pane says what to do. Investigations, MAR, admissions and follow-ups are inside the Orders tab. Files: `emr-enhancer.html`, `modules/20-session.js` (new `srvGate`), `modules/87-orders.js`, `modules/79-medications.js`, `test/orders-page.test.js`, `test/medications-page.test.js`.
- [x] **K1: more codes on the built-in sets**
  - Every non-text field of every built-in set now has a local code `vr.<set>.<field>` (Local view is complete). 12 new standard codes where the concept is one clear thing (jaundice, cyanosis, oedema, lymph glands, dehydration, rash, haemoptysis, wheeze, and the four DKA labs in the demo set). Select fields that describe how a finding looks (onset, severity, heart sounds...) get no standard code on purpose. All new standard codes are "unverified" until Verify live passes.

### Synthetic data (S1 to S8) and list order (N1) (asked by the owner on 2026-12-07)

Plan: `SYNTHETIC_DATA_PLAN.md`. Admin only, off by default (`SYNTHETIC_ENABLED=1`), 50 patients, history spread over time.

- [x] **N1: newest on top, collapsed by default**
  - `emr-enhancer.html`: `renderLists()` (Case tab pathway and element lists) and `renderLib()` (Library). A newly added element set or pathway shows first; built-ins stay last. Server items sort by `created_at` descending; local ones by add order, newest first.
  - Each entry is a collapsed `<details>`: summary shows kind, title and the Use button; description, field count and members show on expand.
  - Check: add a set; it is the first row, closed; click to open.
  - Done. The title row and its buttons stay as before (clicking the row still applies the set); description, field count and members sit in a folded "Details" block. Open blocks stay open when a list redraws.
- [ ] **S1: `synthetic-core.js` (pure, seeded)**
  - PRNG, demographics, archetype mix of 50, case windows over up to 4 years. New `test/synthetic-core.test.js` (same seed gives same plan).
- [ ] **S2: profiles, generic fallback, coverage report**
  - `synthetic-profiles/*.json` for the published demo sets; tier 2 for any other set; number fields with no range become `unknown`.
- [ ] **S3: `synthetic-writer.js` and CLI**
  - Writes patients, cases, pinned sets, observations and notes through the routes. `synth:plan`, `synth:seed`, `synth:reset` (archive only) in `package.json`.
- [ ] **S4: problems, allergies, medications, orders and results, admissions, discharge, follow-ups**
  - Read each route's rules first; catalogue drugs only.
- [ ] **S5: server side**
  - `migrations/045_synthetic_batches.sql`, permission `synthetic:run` (admin), routes, `SYNTHETIC_ENABLED` flag in `env.txt` (default off, 404 when off).
- [ ] **S6: admin panel**
  - Count, seed, mix, Preview plan with coverage table, Generate. Hidden unless enabled and admin.
- [ ] **S7: batch list, archive, docs**
  - Archive a whole batch; `docs/GO-LIVE-CHECKLIST.md` item "synthetic generator off in production"; README and POLICY lines.
- [ ] **S8 (optional): LLM-drafted profile for a new set, cohort export**

---

## Done log

(Each session adds a line here: date, chunk, files changed.)

- 2026-12-06: Q1 done. `modules/96-start-here.js` (removed the line that opened the block). Ran `test/start-here.test.js`: 7 pass, 1 skipped, 0 fail.
- 2026-12-07: C1 done (with code-mode switch). `emr-enhancer.html`, `modules/90-wire.js`, `test/codes.test.js`, `DECISIONS.md`. Ran `test/codes.test.js` (11 pass), `test/create.test.js` (11 pass), `test/a11y.test.js` (8 pass). Not run: `test/bind-demo-codes.test.js` (needs a database).
- 2026-12-07: C2 done. `emr-enhancer.html`, `test/codes.test.js`. Ran `test/codes.test.js` (12 pass), `test/create.test.js` (11 pass), `test/a11y.test.js` (8 pass).
- 2026-12-07: C3 done. `emr-enhancer.html`, `test/codes.test.js`. Ran `test/codes.test.js` (13 pass), `test/create.test.js` (11 pass), `test/a11y.test.js` (8 pass).
- 2026-12-07: V1 and Q2 done. `emr-enhancer.html`, `modules/96-shell.js`, `modules/96-start-here.js`, `test/codes.test.js`, `test/shell.test.js`. Ran codes (14 pass), create (11), a11y (8), shell (8), start-here (7), tour (5), modules-wire (3), banner (3).
- 2026-12-07: V2 done. `app.js`, `env.txt`, `emr-enhancer.html`, `modules/90-wire.js`, `test/codes.test.js`, new `test/tx-host.test.js`. Ran codes (16 pass), tx-host (2), a11y, create, modules-wire, shell. Not run: `test/safety-csp.test.js` (needs a database).
- 2026-12-07: L1 and Q3 done (this zip also contains V2, in case the V2 zip was not pushed). New `modules/91-llm.js`, `test/llm.test.js`; changed `deid.js`, `app.js`, `emr-enhancer.html`, `test/html.js`, `test/modules-wire.test.js`, `test/safety-csp.test.js`, `test/shell.test.js`, `test/tx-host.test.js`, plus the V2 files. Ran llm (10 pass), tx-host (2), modules-wire (3), shell (8), start-here (7), tour (5), a11y (8), banner (3), lint (27), codes (16). Not run: `safety-csp.test.js` (needs a database; its two connect-src expectations were updated by hand).
- 2026-12-07: L2 done. `emr-enhancer.html`, `modules/90-wire.js` (new `clearAiKey` action), `modules/40-patients.js`, new `test/llm-ui.test.js`. Ran llm-ui (8 pass), llm (10), modules-wire (3), a11y (8), shell (8), start-here (7), codes (16), create (11), tx-host (2), banner (3), tour (5). Not run: `ai-ui.test.js` and `ai.test.js` (need a database and the server AI; both are deleted in L3).
- 2026-12-07: L3 done. Deleted `ai.js`, `test/ai.test.js`, `test/ai-ui.test.js`. Changed `app.js`, `permissions.js`, `deid.js`, `env.txt`, `docker-compose.yml`; new `migrations/043_drop_ai_settings.sql`. Ran llm (10 pass), llm-ui (8), lint (27), modules-wire (3), a11y (8); `app.js` loads. Not run: anything needing a database (migration 043 untested against PostgreSQL).
- 2026-12-07: L4 done. `test/create.test.js`, `test/safety-routes.test.js`, `test/safety-concurrency.test.js`, `test/safety-content.test.js`, `test/safety-migrations.test.js`, `test/safety-data.test.js`. Ran `create` (11 pass). Not run: the five safety files (need a database; syntax-checked only).
- 2026-12-07: L5 done. `README.md`, `docs/GO-LIVE-CHECKLIST.md`, `docs/POLICY.md`. Docs only; no tests run. All L1 to L5 chunks are now ticked.
- 2026-12-07: Q4 and K1 done. Files above. Ran orders-page (9 pass), medications-page (7), mar-page (6), shell (8), a11y (8) after Q4. K1 was only checked by counting coded fields (18 to 156 of 251); its tests were not run.
- 2026-12-07: Plan written, no code changed. New `SYNTHETIC_DATA_PLAN.md`; `EMR_CHANGE_TASKS.md` gained chunks N1 and S1 to S8 (all unticked).
- 2026-12-07: N1 done. `emr-enhancer.html` (`renderLists`, `renderLib`, one CSS line), `modules/60-library.js` (`newestFirst`, fold helpers, server `created_at` kept on each item). Tests not run, as asked; only a syntax check of the page script and the module.
