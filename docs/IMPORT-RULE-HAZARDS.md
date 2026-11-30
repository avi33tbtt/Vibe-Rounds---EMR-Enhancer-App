# Package import and rule hazards

Prototype. Synthetic data only. Not for clinical use.

Source of truth for the hazard lines the safety case (tracker row R8d) and the go-live checklist take from. Added by ecosystem row D25. Every control below names the test or decision that shows it. A passing test is evidence, not sign-off. A named clinician owner has not reviewed any of this (ED-2); all clinical wording is synthetic demo content.

## What was added

Content authored outside the EMR (CCIS pathway packages and rule packs) can now enter the EMR through staged imports, become element sets and pathway versions, and run data-quality rules that show prompts on a case. The path is native: CCIS artefacts in, no FHIR resource read or written (ED-20, `test/pathway-rules-browser.test.js`).

## Hazards, controls, residual risk

| # | Hazard | Control in the code | Evidence | Residual risk |
|---|--------|---------------------|----------|---------------|
| H1 | Imported text carries markup or a link and runs or misleads in the page. | Package text is untrusted: plain text, escaped on display. | `test/package-page.test.js`, `test/bundle-page.test.js`, `test/rule-prompts-page.test.js`, `test/safety-escaping.test.js` | New views need their own hostile-string test. |
| H2 | A changed or damaged package is accepted. | Staged content is not trusted: accept re-verifies the checksum of the canonical form against the staged source checksum (ED-109). | `test/rule-pack-accept.test.js`, `test/package-accept.test.js` | Signing is not built (CCIS 6.2, G4). A checksum shows change, not author. |
| H3 | Imported content goes live without review. | Staging first; accept is a separate step; a pack is an inert row until pinned and approved (ED-107). | `test/*-staging.test.js`, `test/rule-pack-accept.test.js` | Review quality depends on the reviewer. |
| H4 | The same person imports and approves. | One informatician decision per pin, never the pin's creator or the pack's accepter (ED-113, ED-114). | `test/rule-pack-review.test.js` | Two accounts can belong to one person. |
| H5 | A rule runs against the wrong pathway or version, or on a different meaning of a field. | A pack matches by artefact id and version; every input concept must be a concept of a field in a member set version; a hand-made pathway cannot be pinned (ED-112). | `test/rule-pack-pin.test.js` | Concept keys are only as right as their authors made them. |
| H6 | A rule produces clinical advice or acts silently. | Version 1 is data-quality only (ED-6). The runner supplies no parameters, so every parameter is disabled and threshold rules are `notEvaluated` (ED-118). Output is a visible prompt; nothing is ordered or changed. | `test/rule-run.test.js`, `test/rule-run-route.test.js`, `test/safety-content.test.js` | Enabling (D23) stays locked until a clinician owner exists. |
| H7 | A missing or unknown value is read as zero or false. | Unknown stays unknown; missing is never zero (standing rule 6). | `test/rule-run.test.js` | Confirm again in R8a with the real CCIS content (E14). |
| H8 | A prompt is hidden and forgotten, or it cannot be traced. | One append-only `rule_fires` row per prompt, written with the `rule.run` audit row in one transaction (ED-124). A dismissal needs a reason and covers one logged prompt; the next run logs a new prompt (ED-126). | `test/rule-fires.test.js`, `test/rule-dismiss.test.js` | The log has no message text (ED-125) and the panel shows rule id, version, checksum prefix and records read, not wording (ED-128). A reader must open the pack to see the wording. |
| H9 | Patient values leak through the log or the audit. | `rule_fires` holds record references, no values. The dismissal reason is not audited, only its length (ED-126). | `test/rule-fires.test.js`, `test/safety-routes.test.js` | The reason is free text inside the database. Do not type patient details into it. |
| H10 | Someone without the right to run or dismiss does so. | The routes reuse `context:read` (admin, doctor), so nurse and viewer are refused (ED-122, ED-126). Permission matrix and audit tests cover every new route. | `test/safety-routes.test.js` | No separate permission for dismiss. |
| H11 | Data is deleted or rewritten. | The new tables are append-only with the DELETE-forbid trigger and no UPDATE or DELETE grant to `emr_app`. | `test/safety-data.test.js`, `test/safety-migrations.test.js` | None known beyond the baseline failures below. |
| H12 | Vendored CCIS code drifts from the pinned commit. | Vendored closure with a commit pin and a staleness test (ED-11, ED-110). | `test/vendor-ccis-rules.test.js` | Only as current as the last refresh. |
| H13 | An accepted set or pathway cannot be traced to its source. | The envelope carries `x-source` {artefactId, version, checksum} on the applied entry (ED-102). | `test/envelope.test.js` | Built-in and hand-made content has no source. |
| H14 | Two pathways record the same concept twice and the values disagree | A shared concept is owned by one element (ED-12) and drawn once in the composed form; observations carry the concept key | `test/pathway-rules-browser.test.js` (D24), composed form tests | A set whose fields are all shared is still drawn as an ordinary card (no applied set is hidden). The same concept can then be entered twice. |
| H15 | FHIR or another format is used inside the ecosystem by mistake | Native path only (ED-20); the D24 test asserts no page request touches a FHIR path | D24 test | Pre-existing FHIR import routes (R6e, R6f) remain as external-edge tools (ED-21, open). |
| H16 | Rules run on a case nobody opened, or in the background | Run is a manual doctor action on the open case; there is no scheduler | rule-run route and panel tests | Nothing is checked unless someone presses Run. A missed run is silent. |

## Open items

- Two safety test files fail the same way before and after these rows (recorded in the D20a to D24 notes), and the audit step of one is unrun. Re-run and settle in R8a.
- The full suite has not been run since D24. Run it once before R8d is signed.
- D24 used small synthetic fixtures (ED-129). Acceptance on the real CCIS-authored content is E14 and G1.
- No clinician owner is named (ED-2). Nothing here is cleared for clinical use.
