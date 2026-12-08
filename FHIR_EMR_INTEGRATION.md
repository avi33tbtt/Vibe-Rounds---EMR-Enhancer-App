# FHIR EMR integration: what it means for this repo

Date: 2026-12-08. Master plan: `PLAN.md` in the proposed repo `VibeRounds-EMR-FHIR` (file `EMR_PLAN.md` until that repo exists). If this note and the master disagree, the master wins.
These rows are **not** part of this repo's "do next" order until the owner asks for one by id.

## The idea, so it stays intact
- **FHIR stack:** new FHIR R4 EMR, VCF, VCC-FHIR, the `fhir/` part of the Marketplace, case and cohort analytics.
- **CCIS side (already there):** EMR Enhancer, Clinical Intelligence Studio, native CCIS and `ccis-market/1`.
- **Coding:** SNOMED CT for everything except LOINC for labs (and vital signs) and RxNorm for drugs.
- **Data:** the EMR is the only writer of clinical records. It feeds de-identified rows into `fhir_*_emr` tables with the analytics apps' schema.
- **UI standard:** the case and cohort analytics apps.

## For this repo (CCIS side)
No code, schema or contract changes. Its auth, audit, FHIR and SDC modules may be copied (with provenance) into the new EMR.
- The FHIR EMR does not replace the EMR Enhancer and shares no database with it.
- CCIS identifiers stay canonical on this side. Any FHIR link is an explicit, versioned, one-way mapping (master task E7.2).
