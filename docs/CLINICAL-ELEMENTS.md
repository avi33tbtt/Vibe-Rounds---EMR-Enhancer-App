# Fixed clinical code catalogue (drugs, tests, allergens)

`shared/clinical-elements.json` is a **read-only file**: 50 drugs (RxNorm), 25 tests (LOINC), 5 allergens (SNOMED CT). Nothing in the app can add, edit or remove an entry; change the file in a reviewed commit.
Each entry has a key, a local code (`vr.<kind>.<key>`), one standard code and `confirmed` (true or false).

## Status of the codes: read this first
The standard codes were drafted from memory and **none is confirmed**. Until an entry is `confirmed: true`, no standard code is exported (FHIR) or sent to CCIS for it; screens show its local code and "standard code not confirmed yet".
1. Run `npm run codes:check` (needs network access to tx.fhir.org, or set `TX_HOST`). It reports MATCH, DIFFERS, NOT FOUND or UNREACHABLE for each entry.
2. `node scripts/check-clinical-elements.js --write` sets `confirmed: true` only for MATCH entries. Fix every other entry by hand.
3. A clinician should still review the list. Licences: SNOMED CT needs your country's licence; LOINC needs its free licence; RxNorm is free under the UMLS terms.
For testing only, `CODE_ALLOW_UNCONFIRMED=1` exports unconfirmed codes (CCIS marks them `unverified`).

## Code mode (one server setting)
`SNOMED CT + LOINC + RxNorm` (standard) or `Local codes`. An admin switches it on the Codes & FHIR tab; it is saved in the table `app_settings` and is the same for everyone. `CODE_MODE` is the default until an admin saves one.
Signed out, the dropdown still works for this browser only (as before). In local mode FHIR exports stay text: local codes are never exported as a Coding.

## What a medication order, investigation order or allergy can carry (exactly one)
- a **fixed list** entry (`elementKey`): the name and code come from the catalogue;
- a **local term** (`termId`, orders only), as before;
- **free text**, optionally with a **local code the user assigns** (`localCode`). The server stores it as `vr.user.<code>`; it is never exported as a Coding. Free text without a code stays "no code".
Existing rows have no code and show "no code".

## Where the codes go
- `GET /api/patients/:id/fhir/medication-requests`, `/service-requests`, `/allergies`: FHIR R4 collection Bundle plus counts and the mode (permissions `orders:read` / `allergies:read`).
- The CCIS context envelope puts a usable catalogue code in `concept.codes` of allergy and order items (`verification` is `verified` only for a confirmed entry). Items without a code are unchanged.
- `GET /api/code-settings` (read, `codes:read`) and `PUT /api/code-settings` (admin, `codes:write`).
