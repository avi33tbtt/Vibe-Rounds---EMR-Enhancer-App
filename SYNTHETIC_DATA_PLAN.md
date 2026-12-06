# Synthetic data generator: plan

Repo: https://github.com/avi33tbtt/Vibe-Rounds---EMR-Enhancer-App
Tracker: chunks are listed in `EMR_CHANGE_TASKS.md` under "Synthetic data (S1 to S8) and list order (N1)". Say **do next** to build the first unticked one.
SYNTHETIC DEMO DATA, NOT FOR CLINICAL USE.

## Decisions (owner, 2026-12-07)

1. **Admin only.** A new permission `synthetic:run`, held by `admin` and nobody else.
2. **Off by default.** Nothing is visible or callable unless `SYNTHETIC_ENABLED=1` is set on the server. It goes on the go-live checklist as "must be off in production".
3. **50 patients per run by default**, count adjustable.
4. **Each patient's history is spread over time** (up to 4 years, like the longitudinal demo), not a single episode.
5. **Covers existing templates and any added later**: it is driven by whatever is *published* in the server library when you press Generate.
6. **Separate small change (N1):** a newly added contextual element or pathway shows at the **top** of every list (newest on top), and list entries are **collapsed by default**; the user expands one to read it.

## What the repo already has (so this plan fits it)

- `scripts/seed-demo.js` exports `client`, `must`, `publishedSetVersion`, `publishedPathway`. `scripts/seed-longitudinal.js` uses them to log in as demo users and write **through the real HTTP routes** (so review rules, triggers and audit rows still apply). The generator does the same. No SQL into clinical tables.
- Values are observations: `POST /api/cases/:id/observations` with `appliedSetId`, `fieldKey`, `effectiveAt` (back-dated, never in the future) or `unknown: true`. `recorded_at` is always "now". Observations are append-only, so **reset means archive** (`PATCH /api/cases/:id/archive`), never delete.
- Element sets hold no numbers (`sets.js` refuses them). Number ranges therefore can never live in a set.
- **Only published server sets can receive values.** The 16 page built-ins (`BUILTIN` in `emr-enhancer.html`: vitals, glucose, DKA, snake, OPD/IPD...) are page-only. They are used by the generator only if they are published to the server library (`npm run library:publish`; `scripts/publish-demo-library.js`). The first run's coverage report says which built-ins are missing from the server.
- `longitudinal-demo-content.js` already has published demo sets (`dm_ctx`, `hba1c_mon`, `ckd_ctx`, `htn_ctx`, ...) and the pathway `pw_dm_ckd_htn`. Those are the first sets to get profiles.
- Latest migration is `044_clinical_elements.sql`, so the next is **045**.
- Permission table is `permissions.js`; users come from `seed.js` (`admin1`, `doctor1`, `nurse1`, ...).

## How "existing and new templates" works

| Tier | When | What it does |
|---|---|---|
| **1: profiled** | A profile file exists for the set slug | Plausible ranges, trends over time, correlated values (for example eGFR falling as CKD stage rises), ordering rules (arrival time after bite time) |
| **2: generic fallback** | A published set with no profile | `select` and `boolean` from the field's own options; `text` from a neutral phrase bank; `datetime` inside the case window; **`number` with no profile range is written as `unknown`**, never invented |

- Profiles live in `synthetic-profiles/<set-slug>.json`, **not in the sets**. Each file says "plausible demo ranges, not reference ranges, not thresholds".
- **Coverage report** before generating: for each published set, tier 1 or 2, and the list of fields that would be `unknown`.
- Adding a template later needs no code change: it is tier 2 at once; add a profile file when you want realism.

## Architecture

1. `synthetic-core.js`: pure and deterministic. Seeded PRNG (`--seed 42` gives the same cohort every time). Takes the published-set list and options, returns a **cohort plan** (JSON). No database, no clock, no `Math.random`.
2. `synthetic-writer.js`: takes a plan and an `api` object (`get/post/patch`) and writes it through the routes. The same writer is used by the CLI (HTTP client, as in the seeds) and by the admin route (in-process call as the signed-in admin).
3. CLI: `npm run synth:seed -- --count 50 --seed 42`, `npm run synth:plan` (preview only), `npm run synth:reset` (archive the batch).
4. Server: `POST /api/synthetic/plan`, `POST /api/synthetic/run`, `GET /api/synthetic/batches`, `POST /api/synthetic/batches/:id/archive`. All need `synthetic:run` **and** the env flag; flag off gives 404.
5. Migration **045**: `synthetic_batches` (id, seed, count, created_by, created_at, archived_at) and `synthetic_batch_patients` (batch_id, patient_id). A link table, so the real `patients` table gets no new column.
6. Page: an admin-only "Synthetic data" panel (count, seed, mix), **Preview plan** (with the coverage table), **Generate**, and a batch list with **Archive batch**. Hidden unless the server says it is enabled and the user is admin.
7. Labelling: name `SYNTH, Given Family`, MRN `SYN-000123`, a "Synthetic" chip in the patient header, batch id in each case title.

## Default mix of 50

| Group | Patients |
|---|---|
| DM2 + HTN follow-up (HbA1c, BP series) | 10 |
| CKD stage 3 to 4 (eGFR, creatinine series) | 6 |
| DKA admission, discharge, follow-up | 4 |
| Snake envenomation (time intervals) | 6 |
| Diabetic foot ulcer | 4 |
| Acute OPD complaints | 12 |
| Minimal (registration and vitals only) | 4 |
| Edge cases (entered in error then corrected, unknown values, archived case) | 4 |

If a group's sets are not published on the server, its patients move to tier 2 sets and the coverage report says so.

## Rules the generator must keep

- Never writes SQL to clinical tables; never edits or deletes existing rows.
- Never records a date in the future; `effectiveAt` carries an offset (`+05:45` by default).
- No clinical thresholds, targets, doses or advice come from the generator. Drug rows (S4) use only catalogue drugs and only the fields the route requires.
- Every synthetic row is traceable to its batch.
- Idempotent per batch: running with the same seed twice makes a second batch only when asked; it never doubles a batch silently.

## Chunks

Each is small enough for one session. Details and ticks are in `EMR_CHANGE_TASKS.md`.

- **N1** newest on top, collapsed by default (page only; independent of the rest, do it first or any time).
- **S1** `synthetic-core.js`: PRNG, demographics, archetype mix, case windows over time; test file.
- **S2** profiles for the sets that exist, tier 2 fallback, coverage report; test file.
- **S3** `synthetic-writer.js` for patients, cases, pinned sets, observations, notes; CLI scripts.
- **S4** problems, allergies, medications, orders and results, admissions, discharge, follow-ups (reads each route's rules first).
- **S5** migration 045, permission `synthetic:run`, routes, env flag, `env.txt`.
- **S6** admin panel: preview, coverage table, generate.
- **S7** batch list and archive; `docs/GO-LIVE-CHECKLIST.md`, `README.md`, `docs/POLICY.md` line.
- **S8 (optional)** draft a profile for a new set with the browser LLM (you review before saving); export a cohort to the analytics app.

## Open points (answer when we reach the chunk)

- S4: I have not yet read the validation rules of the medication-order, problem and allergy routes. If they need doses, I use catalogue drugs and only what the route allows.
- N1: I read "collapsed" as each list entry showing only its title and Use button, with description, fields and members shown on expand. If you meant the whole list should also start folded, say so and it is a one-line addition.
