'use strict';
// Row G3c1b (Studio tracker): the real CCIS CLI run on a real EMR envelope export. SYNTHETIC DATA ONLY. Prototype, not for clinical use.
// map (studio-map.js) -> `ccis-cli.js run --market --pathway ...` as a child process (no shell, no network, PATH only) -> stamp the record with the export hash.
// The exported file is only read and hashed, never changed. Errors name an exit code and one stderr line, never a path or a value. No FHIR (ED-20).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { mapStudioEnvelope } = require('./studio-map');

// Same pattern as demo-bridge.js (not exported there).
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

async function runStudioCcis({ envelopeFile, bundleFile, ccisPath, outDir, at, paramsFile, market = 'market-ecosystem', pathway = 'dm-ckd', timeoutMs = 60000 }) {
  if (!envelopeFile || !bundleFile || !outDir || !paramsFile) throw new Error('envelopeFile, bundleFile, outDir and paramsFile are required.');
  if (!ccisPath) throw new Error('ccisPath is required (folder of the CCIS checkout).');
  if (!AT.test(String(at))) throw new Error('at must be an ISO date-time with a Z or +hh:mm offset.');
  const cli = path.join(ccisPath, 'ccis-cli.js');
  if (!fs.existsSync(cli)) throw new Error('ccis-cli.js not found in the CCIS folder.');

  const original = fs.readFileSync(envelopeFile);
  const envelopeSha256 = crypto.createHash('sha256').update(original).digest('hex');
  const mapped = mapStudioEnvelope(JSON.parse(original.toString('utf8')), JSON.parse(fs.readFileSync(bundleFile, 'utf8')));
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.basename(envelopeFile).replace(/\.json$/, '');
  const mappedFile = path.join(outDir, `${base}.ccis-input.json`), rawFile = path.join(outDir, `${base}.ccis-raw.json`), recordPath = path.join(outDir, `${base}.run-record.json`);
  fs.writeFileSync(mappedFile, JSON.stringify(mapped, null, 2) + '\n');

  const args = [cli, 'run', '--market', market, '--pathway', pathway, '--envelope', mappedFile, '--out', rawFile, '--at', at, '--params', paramsFile];
  await new Promise((resolve, reject) => {
    execFile(process.execPath, args, { cwd: ccisPath, env: { PATH: process.env.PATH }, timeout: timeoutMs, shell: false }, (err, _out, stderr) => {
      if (!err) return resolve();
      const why = err.killed ? `timed out after ${timeoutMs} ms` : `exit ${err.code}: ${String(stderr || err.message).trim().split('\n')[0].slice(0, 120)}`;
      reject(new Error(`CCIS CLI failed (${why}).`));
    });
  });
  if (!fs.existsSync(rawFile)) throw new Error('CCIS CLI wrote no record.');
  const record = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
  record['x-envelopeSha256'] = envelopeSha256;
  fs.writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n');
  return { recordPath, mappedFile, record, status: record.status, envelopeSha256 };
}

module.exports = { runStudioCcis };
