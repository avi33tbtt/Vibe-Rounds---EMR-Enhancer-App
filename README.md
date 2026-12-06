# EMR Enhancer

Prototype. **Synthetic data only, not for clinical use.**

- `emr-enhancer.html` is the app (Case, Patients, Cases, Library, Create, Notes, Codes tabs).
- Server: Node.js + PostgreSQL, flat repo root (`server.js`, `app.js`, `auth.js`, `audit.js`, `permissions.js`, `deid.js`, `migrations/`). The browser AI call is `modules/91-llm.js`; `deid.js` is shared by the server and the browser.

## Run

```
npm install
export DATABASE_URL=postgres://USER@localhost:5432/emr
npm run migrate                    # numbered migrations, never edit an applied one
SEED_PASSWORD='pick-one' npm run seed   # users: admin1, doctor1, nurse1, viewer1
npm start                          # http://127.0.0.1:3000
npm run packages:seed -- --bundle <file>   # optional: import a built CCIS package bundle through the import routes (synthetic demo content, D18)
```

Opening `emr-enhancer.html` directly as a file still works as the demo; registration needs the server. The page loads `sdc.js` (the shared FHIR SDC code, also used by the server), so keep it in the same folder as the HTML.

## Run with Docker and HTTPS

`docker compose up` starts the whole stack: `db` (PostgreSQL 16), two one-shot steps (`migrate` runs the migrations as the owner; `db-role` sets the `emr_app` login password), `app` (the server, running as the restricted `emr_app` role) and `caddy` (the reverse proxy that does the TLS). Only ports 80 and 443 are published; the app has no published port, and the database port is bound to this machine only (127.0.0.1). The three steps:

```
cp env.txt .env
```

**Now open `.env` and set `EMR_APP_PASSWORD` before going on.** It is blank in `env.txt` on purpose, and the start stops without it. Use letters and digits only. Also change `POSTGRES_PASSWORD` and `SEED_PASSWORD`, and set `SITE_ADDRESS` if you have a domain. Then:

```
docker compose up -d --build                 # builds the image, migrates, starts the app and the proxy
docker compose run --rm app node seed.js     # once: creates admin1, doctor1, nurse1, viewer1 with SEED_PASSWORD
```

Then open `https://localhost` (or your domain) and sign in as `admin1`.

- **Secrets:** `.env` is gitignored. Use only letters and digits in `POSTGRES_PASSWORD` and `EMR_APP_PASSWORD` (they go inside connection URLs). `EMR_APP_PASSWORD` must be set or `db-role` stops the start with a clear message. The `DATABASE_URL` lines in `.env` are for `npm start` and `npm test` only; Compose builds its own database URLs for the containers.
- **Local trial (`SITE_ADDRESS=localhost`):** Caddy makes its own certificate, so the browser warns until you trust it: `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt`, then import that file into your browser or system. A quick check without the browser: `curl -k https://localhost/`. `HTTPS=1` (the default here) also sends the HSTS header, which makes a browser insist on HTTPS for that host name; if that gets in the way of plain-http dev on `localhost`, set `HTTPS=0` in `.env` for the trial only.
- **Real domain:** set `SITE_ADDRESS=emr.example.org`, point its DNS at the server, and keep ports 80 and 443 open: Caddy then gets and renews a public certificate by itself. Keep `HTTPS=1`.
- **Day to day:** `docker compose down` stops everything and keeps the data (the `pgdata` volume); `docker compose down -v` also wipes the database. After `git pull`, run `docker compose up -d --build`; new migrations apply on their own.
- **If `docker compose up` says `db-role` "didn't complete successfully":** `up -d` hides the reason, so run `docker compose logs db-role`. The usual cause is an empty `EMR_APP_PASSWORD` in `.env`. Fix `.env`, then run `docker compose up -d` again (no rebuild needed). The `seed.js` command fails with the same message until the stack starts.
- **Tests and local dev** still use only the database: `npm run db:up` starts just `db`.
- Still **synthetic data only**; do not expose a real deployment before the go-live gate in the tracker.

## Encrypted backups

`scripts/backup.sh` dumps the whole database (`audit_log` included) with `pg_dump`, encrypts it with [age](https://github.com/FiloSottile/age) straight from the pipe (no plain copy is written), and saves `emr-<UTC time>.dump.age` plus a `.sha256` file. It keeps the newest `BACKUP_KEEP` (default 14) and removes older ones. It encrypts to a **public** key, so the server can write backups but cannot read them. Restoring is below.

1. **Make the key pair on a different machine** (your own computer, not the server). Install age, then: `age-keygen -o backup-key.txt`. It prints `Public key: age1...`. Keep `backup-key.txt` somewhere safe and off the server (a password manager or an offline disk). **If it is lost, the backups cannot be opened.**
2. Put only the public key in `.env`: `BACKUP_AGE_RECIPIENT=age1...`
3. Start the backup service: `docker compose --profile backup up -d --build`. It backs up at once and then every `BACKUP_INTERVAL_HOURS` (default 24). Files appear in `./backups` (set `BACKUP_DIR` to change it; the folder is gitignored). Check it with `docker compose logs backup`. A failed run says so in the log and retries after an hour.
4. **Copy `./backups` to another place** (another machine or storage) on a schedule you control. Backups on the same disk as the database do not survive that disk dying.

Check that a backup is intact and unreadable without the key (PowerShell users: use `-o`, because `>` would damage a binary file):

```
sha256sum -c emr-<time>.dump.age.sha256              # PowerShell: Get-FileHash <file> -Algorithm SHA256 (compare with the .sha256 file)
age -d -i backup-key.txt -o check.dump emr-<time>.dump.age    # works only with the private key
pg_restore -l check.dump                               # lists the tables, including audit_log; then delete check.dump
```

Without the private key the file is just random bytes starting with `age-encryption.org`. `test/safety-backup.test.js` proves this on every run: the script, the checksum, the wrong-key failure and the keep-N rule. It needs `age` and `pg_dump` installed (CI installs them). One-off run without Docker: `BACKUP_AGE_RECIPIENT=age1... BACKUP_DIR=./backups BACKUP_DATABASE_URL=$DATABASE_URL bash scripts/backup.sh`.

## Restore from a backup

`scripts/restore.sh <backup.dump.age> <private-key-file> <new-database-name>` checks the checksum, creates a NEW database (it refuses if the name exists, so it never overwrites anything), restores into it in one transaction, and checks that the database's recorded migrations match the `migrations/` folder. If anything fails, the new database is dropped again. It needs `age`, `pg_restore`, `psql` and `createdb` and the libpq variables (`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`) of the database owner. Users and their password hashes come back with the data, so the old passwords work.

`scripts/verify-restore.sh` compares row counts of `patients`, `encounters`, `audit_log` and the last audit id: `verify-restore.sh print <db>` on the source (save the line, right after the backup) and `verify-restore.sh compare <restored-db> <source-db-or-saved-file>` after the restore. Then point the app at the new database (`POSTGRES_DB` in `.env`, or `DATABASE_URL`).

The exact steps for a clean machine, and the table that records each restore run, are in `docs/RESTORE-TEST.md`. The tested-restore line of the go-live gate is met only when that table says MATCH for a run on a clean machine.

## Database roles (restricted app role)

Migration `005_app_role.sql` creates `emr_app`, a role that owns nothing: it cannot `DROP`/`ALTER`/`CREATE`, has no `DELETE` or `TRUNCATE` on `patients`, `encounters` or `audit_log`, and only the grants the code uses. `TRUNCATE` on `patients`/`encounters`/`audit_log` is also refused by trigger, even for the owner. For real use run migrations as the owner and the server as `emr_app`:

```
psql "$MIGRATE_DATABASE_URL" -c "ALTER ROLE emr_app LOGIN PASSWORD 'choose-a-long-secret'"   # once, never in git
export MIGRATE_DATABASE_URL=postgres://OWNER:...@host:5432/emr     # migrations + seed
export DATABASE_URL=postgres://emr_app:choose-a-long-secret@host:5432/emr   # the server
```

Without `MIGRATE_DATABASE_URL` the server migrates and runs on `DATABASE_URL` and warns that it has owner rights (local dev only). A new migration that adds a table must grant `emr_app` only what the code needs; a test fails if `DELETE`/`TRUNCATE` is ever granted outside `sessions`. The owner needs `CREATEROLE` for the first run (superuser locally); on a managed database, check that your owner user may create roles.

## Roles (enforced on the server, see `permissions.js`)

| Role | Read patients | Register | Archive/restore | Open/close encounters | Audit log |
|------|:-:|:-:|:-:|:-:|:-:|
| admin | yes | yes | yes | yes | yes |
| doctor | yes | yes | yes | yes | |
| nurse | yes | yes | | yes | |
| viewer | yes | | | | |

AI is not a role permission: it needs no sign-in and no role (see the AI section).

## AI (runs in the browser, off until you save a key)

The AI call is made **from the browser** (`modules/91-llm.js`), straight to the provider (OpenRouter or Anthropic). The server has no AI code, no AI settings table and no AI key.

> **Warning: the API key is stored in this browser.** Settings > AI settings saves the provider, model and key in `localStorage`. Anyone who can use this browser profile, or any script running on this page, can read it. Use a key with a spend limit, never a key that is shared or used for anything else, and use **Clear key** on a shared computer. Do not use this on a real deployment with real patient data.

1. Open **Settings > AI settings (OpenRouter)**, choose the provider, type the model (for example `anthropic/claude-sonnet-4.5` on OpenRouter) and paste the key, then Save. With no key saved every AI button is disabled (Demo mode, snake and DKA only, still works).
2. Click an AI button (Rank, Generate). The page removes identifying details (names and MRNs of loaded patients and cases, dates, phones, emails, ages, bed numbers), builds the exact provider request and shows it. The key is never in that preview. Only after **Send** is the request sent from the browser, once.
3. The request holds only the primary diagnosis, titles and ids of library items, and your optional instructions. Never patient name, MRN, age, sex, dates, entered values, narrative or notes.
4. Because the call no longer goes through the server, there are **no server audit rows for AI calls and no server-enforced limits**. Set the spending limit on the provider's side. The page allows calls to `openrouter.ai` and `api.anthropic.com` only (the server's Content-Security-Policy).

The de-identification is a safety net, not a guarantee. Enter the diagnosis only. Synthetic data only.

## Test

One command runs everything (the 54 feature tests and the safety pack):

```
export TEST_DATABASE_URL=postgres://USER@localhost:5432/emr_test   # a scratch database, WIPED each run
cp env.txt .env                                                    # once; the npm scripts read it
npm test
```

The safety pack (`test/safety-*.test.js`) guards the rules that must never break: the permission matrix (every route x every role), concurrent writers, audit coverage, no rules or bands in seed content, migrations from empty and from every earlier version, verified-only FHIR export, no hard delete and immutable signed notes, and one smoke test in a real browser (sign in, open a case, enter a value, export). A route that is not in the matrix, or a write route with no audit scenario, fails the build until it is added.

The browser test needs Google Chrome (or set `CHROME_PATH`). Without one it is skipped on your machine; with `CI=true` it fails instead of skipping.

**CI:** `.github/workflows/ci.yml` runs `npm test` on every push and pull request against PostgreSQL 16 and fails on any break. To make a red run block merging, turn on branch protection for `main` in GitHub (Settings, Branches) and require the `test` check.

## Package import and rules (prototype)

The EMR can stage CCIS pathway packages and rule packs, accept them after review, pin a rule pack to a pathway version, run its data-quality rules on a case, and log and dismiss the resulting prompts. Everything is native (no FHIR on this path). Rules are data-quality only: parameters are disabled, threshold rules are not evaluated, and a prompt never orders or changes anything. Package text is untrusted and shown as plain text. `npm run packages:seed -- --bundle <file>` loads a built bundle through the import routes.

The hazards, controls and open items are in `docs/IMPORT-RULE-HAZARDS.md`. Synthetic data only. Not for clinical use.

## Before you run (optional)

The case screen can show, in plain words, what the CCIS compatibility check finds about the record (for example, that no creatinine is recorded). It is **off** until you set `CCIS_PATH` (a CCIS checkout) and `CCIS_BUNDLE_FILE` (the Studio package file the pathway came from) in `.env`; see `env.txt`. When on, the server runs the CCIS command line (no shell, no network) on a de-identified copy of the case, never records an export for it, and shows only the sentences CCIS writes. The wording is a draft. It describes the record; it is not advice.

## Result status words (shared with CCIS)

The CCIS insights panel names result states with the same words as the CCIS screens ("Needs data", "Cannot be given", "Setting off"). They come from `shared/ccis-status-words.json`, a byte copy of the CCIS file `ccis-status-words.json`. Do not edit the copy. To update it: copy the new CCIS file over, put its SHA-256 in `shared/SOURCE.json`, run `node scripts/sync-status-words.js` (it rewrites `modules/81-status-words.js`, which is generated), then `npm test`. `node scripts/sync-status-words.js --check` fails if the module is stale. Set `CCIS_PATH` to a CCIS checkout to also test that the copy equals the original.

## Glossary (shared with Studio and CCIS)

`shared/glossary.json` and `shared/glossary.js` are byte copies of the Studio files `glossary.json` and `src/glossary.js` (hashes in `shared/GLOSSARY-SOURCE.json`). `node scripts/sync-glossary.js` builds `modules/93-glossary.js` from them (`--check` fails when it is stale). The page then has `EMR_GLOSSARY.lookup(name)` and `.describe(name)`; nothing on a screen uses it yet. Never edit the copies or the module: change Studio, copy again, update the hashes, run the script. Wording is draft until a clinician reviews it.

**Shared design tokens (row U3.1c).** `shared/design-tokens.css` is a byte copy of the Studio file `design/tokens.css` (hash in `shared/DESIGN-TOKENS-SOURCE.json`). `node scripts/sync-design-tokens.js` writes its colour, type and spacing variables into the marked block at the top of the page `<style>` (`--check` fails when stale). The page's older short names (`--bg`, `--ac`, ...) now point at the shared `--vr-*` names, so every EMR rule keeps working. The banner and the main button use the shared warning and on-accent colours (readable in dark mode), and there is one visible focus ring and a reduced-motion rule. Never edit the copy or the marked block: change Studio, copy again, update the hash, run the script.

**Page shell (row U3.2c).** `shared/design-shell.css` and `shared/shell-model.js` are byte copies of the Studio files `design/shell.css` and `src/shell-model.js` (hashes in `shared/SHELL-SOURCE.json`). `node scripts/sync-shell.js` writes the CSS into a marked block of `emr-enhancer.html` and the model into `modules/95-shell-model.js` (`--check` fails when stale). `modules/96-shell.js` holds the EMR's four steps (Patients, Case, Saved cases, Library) and the Help text; a step presses the real tab button, so tab ids and tab code are unchanged. Never edit the copies here.

**Plain-language errors.** `shared/plain-errors.json` and `shared/plain-errors.js` are byte copies of the Studio files `plain-errors.json` and `src/plain-errors.js` (hashes in `shared/PLAIN-ERRORS-SOURCE.json`). `shared/emr-blockers.json` is written and owned here: it explains the codes this server sends when it reads a package (`slug`, `no-fields`, `concept-owner`, `checksum`, `validator-<layer>` and so on) and `parameter-not-enabled`. `node scripts/sync-plain-errors.js` builds `modules/94-plain-errors.js` (`--check` fails when stale); the page then has `EMR_PLAIN.describe(code)`. The package screen shows each problem as three plain sentences with the code, the server's message and the place under a closed Details, and the CCIS insights panel adds one plain sentence under a result that waits on a local setting. Studio's `R-` codes mean something else there, so they are never looked up here. Wording is draft until a clinician reviews it.

## Demo content scripts (synthetic terms and library)

Prototype. Synthetic data only. Not for clinical use. All of these need the database running, `npm run seed` done once, and `SEED_PASSWORD` in `.env`. Each talks to the app over HTTP as the demo users, so every item passes the real review rules. They are safe to run again.

- `npm run terms:starter` adds a short plain-word list of local terms (no licensed vocabulary, no doses, no thresholds; drug terms are names only) so the Local terms screen and the order drug picker are not empty. The list is in `scripts/seed-starter-terms.js`; edit it to use your own wording. `npm run terms:starter:reset` retires the published starter terms (never deletes) and publishes fresh versions.
- `npm run terms:seed` adds the older demo terms (`scripts/seed-terms.js`); `npm run terms:reset` is its reset. `npm run terms:bind` binds local codes to the demo sets, so publish the demo library first.
- `npm run library:publish` approves and publishes every set that is waiting (informatician approves, a second informatician when one is needed, admin publishes). Pathways are still imported by admin on the Library tab.

Restart the server and refresh the browser to see the new terms.
