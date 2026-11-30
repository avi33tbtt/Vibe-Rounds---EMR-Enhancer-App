'use strict';
// Row U1.5b (Studio INTEGRATION_UX_PLAN): what the CCIS compatibility check says about a case, in plain words, before any run.
// SYNTHETIC DATA ONLY. Prototype, not for clinical use.
// The sentences are made by CCIS itself (`ccis-cli.js compat --json`, field `sentences`), so the EMR never holds a second copy of the wording.
// The envelope file is only read, never changed. With `bundleFile` it is first mapped to CCIS names (studio-map.js), as the run step does;
// without it the file is taken to be in CCIS names already. Child process: no shell, no network, PATH only.
// Errors name an exit code and one stderr line, never a path or a value.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { mapStudioEnvelope } = require('./studio-map');

async function compatStudioCcis({ envelopeFile, bundleFile, ccisPath, outDir, market = 'market-ecosystem', pathway = 'dm-ckd', timeoutMs = 60000 }) {
  if (!envelopeFile || !outDir) throw new Error('envelopeFile and outDir are required.');
  if (!ccisPath) throw new Error('ccisPath is required (folder of the CCIS checkout).');
  const cli = path.join(ccisPath, 'ccis-cli.js');
  if (!fs.existsSync(cli)) throw new Error('ccis-cli.js not found in the CCIS folder.');

  const original = JSON.parse(fs.readFileSync(envelopeFile, 'utf8'));
  const input = bundleFile ? mapStudioEnvelope(original, JSON.parse(fs.readFileSync(bundleFile, 'utf8'))) : original;
  fs.mkdirSync(outDir, { recursive: true });
  const inputFile = path.join(outDir, path.basename(envelopeFile).replace(/\.json$/, '') + '.compat-input.json');
  fs.writeFileSync(inputFile, JSON.stringify(input, null, 2) + '\n');

  const args = [cli, 'compat', '--envelope', inputFile, '--market', market, '--pathway', pathway, '--json'];
  const stdout = await new Promise((resolve, reject) => {
    execFile(process.execPath, args, { cwd: ccisPath, env: { PATH: process.env.PATH }, timeout: timeoutMs, shell: false, maxBuffer: 4 * 1024 * 1024 }, (err, out, stderr) => {
      if (!err) return resolve(out);
      const why = err.killed ? `timed out after ${timeoutMs} ms` : `exit ${err.code}: ${String(stderr || err.message).trim().split('\n')[0].slice(0, 120)}`;
      reject(new Error(`CCIS CLI failed (${why}).`));
    });
  });
  const result = JSON.parse(stdout);
  if (!Array.isArray(result.sentences)) throw new Error('This CCIS checkout does not give plain-words sentences (it is older than row U1.5b).');
  return { sentences: result.sentences.filter(s => typeof s === 'string'), entries: result.entries, banners: result.banners, inputFile };
}

module.exports = { compatStudioCcis };
