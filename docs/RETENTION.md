# Run-record retention rule (task R7c)

**Rule:** run records, imports, rule packs and rule activity are kept indefinitely. The app has no route, job or grant that deletes them. `test/retention.test.js` checks this.

## Tables covered

| Table | What it holds | Change allowed to `emr_app` |
|---|---|---|
| `ccis_runs` | Imported CCIS run records | insert only |
| `ccis_run_acks` | Acknowledgements of runs | insert only |
| `package_imports` | Package imports | insert only |
| `package_proposals` | Staged package items | insert; decision columns only (status) |
| `rule_pack_imports` | Rule pack imports | insert only |
| `rule_pack_proposals` | Staged rule packs | insert; decision columns only (status) |
| `rule_packs` | Accepted rule packs | insert only |
| `rule_pack_pins` | Packs pinned to cases | insert only |
| `rule_pack_pin_reviews` | Reviews of pins | insert only |
| `rule_fires` | Rule prompts raised | insert only |
| `rule_dismissals` | Dismissed prompts | insert only |

"Decision columns" are `status`, `row_version`, `rejected_by`, `rejected_at`, `reject_reason`, `accepted_by`, `accepted_at` and `accepted_ref`. What was staged cannot be changed.

## Limits

- The database owner can still drop triggers or tables. Control of that account and of backups is an operational matter.
- Backups follow their own schedule and are not covered here.
- **DECISION (you):** how long records must be kept, and who may approve any other handling. Today: indefinitely.
- **DECISION (adviser):** legal minimum and maximum periods, and any erasure right. See `docs/POLICY.md` section 1.
