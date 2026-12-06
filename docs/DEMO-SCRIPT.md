# Demo script (DRAFT, row DM0, 2026-11-23; aligned with the tutorials in row U4.15, 2026-12-06)

Synthetic data only. Prototype. Not for clinical use. Length 5 to 7 minutes. Wording is `draft-unreviewed` (U2.2, U2.6).

**Correction to the early idea:** CCIS reports descriptive results and process metrics. It does not decide whether treatment criteria are met, and it contains no thresholds (CCIS D-008). The demo shows descriptive outputs, "Needs data" and "Cannot be given" states and provenance, never a treatment recommendation.

## One story for the demo and the tutorials
The demo now tells the same story as the in-app tours and the built-in sample data: **diabetes and chronic kidney disease (DM/CKD) follow-up documentation**, pathway `dm-ckd`. This is the pathway that the Studio builder tour composes, the EMR sample package carries (10 sets, 3 pathways), and the CCIS `dm-ckd` sample and the `read-result` tour read. The earlier snake case stays as a variant (see the end), but no tutorial uses it.

Synthetic patient "E2E, Synthetic Person" (MRN E2E-0001) has a case "E2E case (synthetic)". A clinician documents eight values; the EMR hands a de-identified case snapshot to CCIS; CCIS returns 15 descriptive results with provenance; the clinician reads them and acknowledges.

**What the case holds** (the same values as the CCIS acceptance case; the real export equals it on all eight values, see Studio `docs/E14-COMPARISON.md`):
- Recorded: heart rate, systolic and diastolic blood pressure, one glucose, two HbA1c values (10 January and 20 February), eGFR, creatinine.
- Not recorded: three vitals (respiratory rate, temperature, oxygen saturation) and the urine albumin-creatinine ratio (uACR).
- Fixed evaluation time for the run: 10 March 2026, 12:00 UTC. The interval settings are test-only placeholders from no clinician.

**To set it up:** in the Studio checkout, `node scripts/stack.js setup`, then `node scripts/e2e.js --pathway dm-ckd` (needs all four checkouts side by side and Docker). It prints each step as `ok <name>` and ends with where to look in the EMR. The same run was passed 12 of 12 in a sandbox without Docker; a clean-machine run is still yours to do (plan row U1.1).

## Steps (step numbers are the same as in `DEMO-RUNBOOK.md`)
Each step ends with its tutorial, so a viewer can repeat it alone. EMR tour `clinician-case` = "Record a case and read the result"; CCIS tour `read-result` = "How to read a result".

1. **Open the case.** Sign in as `doctor1`, Patients, open the case. The pathway `dm-ckd` is pinned at an exact published version; show the version badge. *Tutorial: `clinician-case` steps Patients, Case, Add pathway.*
2. **What is recorded.** Eight values with their effective times. Two HbA1c entries: the later one is the latest. Point at what is not recorded (three vitals, uACR) and say that **a blank is never read as normal**. *Tutorial: `clinician-case` step "Fill in what you know".*
3. **Download case snapshot.** Show that name, ID and narrative are absent. Show the export log hash. *Tutorial: `clinician-case` step "Download case snapshot".*
4. **Run CCIS.** The script's `export` and `run` lines are the live proof: the real CCIS command line ran on the real export. Show the files it wrote (the folder is printed at the end). If "Before you run" is on (it needs `CCIS_PATH` and `CCIS_BUNDLE_FILE`, see `env.txt`), show the plain sentence about what the case lacks. *Tutorial: `clinician-case` step "Before you run".*
5. **CCIS insights panel.** 15 results: eight numbers (counts and minutes), five labels such as within-interval or beyond-interval, and two **"Cannot be given"** (the uACR results: "no uacr record"). Say plainly: the interval labels compare time-since-last-value with a placeholder no clinician chose; they are not "overdue" and not advice. Show package version, engine version and the parameter list. Banner: placeholders, not clinical values. *Tutorials: `clinician-case` steps "Read each result by its status" and "Import analysis result", then CCIS `read-result`.*
6. **Acknowledge.** The run shows who acknowledged it; the case's answers and notes did not change. The script's `acknowledge` step already did this as `doctor1` (note "E2E: seen (synthetic)"), so show the stored acknowledgement and the unchanged record. To click Acknowledge live, use the snake variant below, because its run is left for you to acknowledge. *Tutorial: `clinician-case` step "Acknowledge".*
7. **Platform moment** (CCIS DS6). Staged cohort view over the 23 synthetic fixture cases, labelled "staged, not the cohort engine". Close on the roadmap slide: what is real, what is planned. *No tutorial.*

## Real versus staged
Real: case, pins, observations, envelope, real CLI run, run-record import, provenance, acknowledgement, and for DM/CKD the package built in Studio, reviewed by two reviewers and published.
Staged or absent: terminology server, orders and results, medications, IPD, FHIR, cohort engine. (A second package is no longer absent: DM/CKD runs through the Studio-built route; the snake demo bridge still maps only the snake set.)

## Cuts
- **Clinician (5 min):** steps 1, 2, 5, 6. Same as the `clinician-case` tour and the 5-minute screencast (U4.14).
- **Technical or investor:** steps 3, 4, 7 and the architecture diagram (shown once, early).
- **Informatics (about 17 min in two parts, matching the screencasts):** Studio tour `builder-pathway` (10 min), then EMR tour `reviewer-package` (7 min), then steps 1 and 5. Honest limit: the EMR "Load the sample" button adds draft sets only and needs two reviewers before anything is usable (D-U7), so a live review uses the content `stack.js setup` already imported and published.

## Snake variant (not used by any tutorial)
`npm run demo:seed` and `npm run demo:run -- <case id> --demo-parameters` (see `DEMO-RUNBOOK.md`) make a snake-bite documentation case with its run left unacknowledged, so the Acknowledge click can be shown live. It reports time-based process metrics, with one `Unknown` value and one value never recorded. Use it when you want that click, or a shorter setup (EMR and CCIS only).

## Likely questions
Does it replace our EMR? (No: boundary.) Where does data go? (Nowhere: files, local.) Who is responsible for a suggestion? (Outputs are descriptive; clinician reviews; acknowledgement recorded.) Why "Cannot be given" and not zero? (The record does not allow it to be stated; it is not a result of any kind.)
