# Import and rule hazards (input to the R8d safety case)

Prototype. Synthetic data only. Not for clinical use. Written for row D25 of the Studio tracker. This is a draft for the clinical owner to review and sign in R8d; it is not a sign-off, and no named clinician owner exists yet (ED-2). Evidence is a test or a document; where there is none, the table says so.

## What is covered

1. **Package import**: a CCIS package bundle is staged, its element sets and pathways are accepted, reviewed by two informaticians, and published by an admin (`/api/import/packages`). A pathway applied to a case pins its exact set versions.
2. **Composed form**: two or more applied package pathways are drawn as one form; a shared concept is drawn once.
3. **Rule packs**: a data-quality rule pack is staged, pinned to a pathway version and approved by a second person. A doctor runs it on a case by hand; each prompt is logged (rule id, pack version, checksum, record references, no values) and may be dismissed with a reason.

Clinical rules are out of scope in version 1 (ED-6). Enabling a rule parameter locally (D23) is `LOCKED` and does not exist.

## Hazards

| # | Hazard | Control | Evidence | Residual risk |
|---|--------|---------|----------|---------------|
| H1 | Imported content is altered or not what was reviewed | Each artefact is checked against its checksum at staging; reviewed set and pathway versions are immutable and pinned | package import tests (D5 to D8) | A reviewer who does not read the content approves it. Review quality is a person's job. |
| H2 | Unreviewed or demo clinical wording reaches a case | Two informatician approvals and an admin publish before use; all shipped content is labelled synthetic (ED-2) | review route tests; `test/safety-content.test.js` | No clinician owner is named. Content must not be used clinically until one reviews it. |
| H3 | A single person approves their own content | A rule pack pin needs a second person; set versions need two informaticians when lint flags | review tests (D19e, D8) | Independence between people is not checked beyond the user account. |
| H4 | Two pathways record the same concept twice and the values disagree | A shared concept is owned by one element (ED-12) and drawn once in the composed form; observations carry the concept key | `test/pathway-rules-browser.test.js` (D24), composed form tests | A set whose fields are all shared is still drawn as an ordinary card (no applied set is hidden). The same concept can then be entered twice. |
| H5 | An unknown value is read as zero in a trend | Unknown entries have no value and are not plotted; missing is never zero | D24 test (two points plotted, unknown not) | Only checked for the concept trend. |
| H6 | A prompt is read as clinical advice | Data-quality class only; panel banner says a prompt is a data-quality note, not advice | rule run and panel tests (D20b, D22) | Wording of prompts is not reviewed by a clinician. |
| H7 | Alert fatigue or a dismissed prompt is forgotten | Dismissal covers one logged prompt, needs a reason, is append-only and attributed; the next run logs a new prompt | dismissal tests (D22a, D22) | Repeated prompts for known gaps will still appear on every run. |
| H8 | Patient values leak through the prompt log | `rule_fires` stores record references, never values; the dismissal reason is not written to the audit log | D21 and D22a tests | A clinician can type patient details into a reason. The reason is stored and shown in the case. |
| H9 | Hostile text in package fields, patient names or reasons runs as script | Everything shown goes through escaping; strict CSP, no inline handlers | D22 test 7 and D24 (markup stays text); `safety-escaping`, `safety-csp` | Sweeps cover the rule, form and Longitudinal views only. |
| H10 | An old or wrong pack is pinned to a newer pathway | A pin names one pathway version and one pack checksum; the run uses approved pins of the pathways applied to the case | rule-run route tests (D20b) | A pin approved for an old pathway version is not re-checked when a newer pathway version is published. |
| H11 | FHIR or another format is used inside the ecosystem by mistake | Native path only (ED-20); the D24 test asserts no page request touches a FHIR path | D24 test | Pre-existing FHIR import routes (R6e, R6f) remain as external-edge tools (ED-21, open). |
| H12 | Rules run on a case nobody opened, or in the background | Run is a manual doctor action on the open case; there is no scheduler | rule-run route and panel tests | Nothing is checked unless someone presses Run. A missed run is silent. |

## Not covered

The two baseline failures of the safety pack (audit coverage and one other, named in the D20b to D22 notes) are not related to these hazards but must be cleared before go-live. Prompts that use rule parameters (intervals, thresholds) cannot be enabled until D23 is built and a clinician owner exists.
