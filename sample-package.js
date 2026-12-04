'use strict';
// Row U4.2c1: the built-in sample package (DM/CKD, synthetic). Read-only accessor; loads nothing into the database.
// Prototype. Synthetic data only. Not for clinical use. Demo content: no clinician owner has reviewed it.
const fs = require('fs');
const path = require('path');

const LABEL = 'Sample data, synthetic';
const read = (f) => fs.readFileSync(path.join(__dirname, 'shared', f), 'utf8');
const SOURCE = JSON.parse(read('SAMPLE-SOURCE.json'));

function sampleBundle() { return JSON.parse(read('sample-package.json')); }   // a fresh object each call
function sampleInfo() { return { label: LABEL, ready: SOURCE.counts.ready, pathways: [...SOURCE.pathways] }; }

module.exports = { sampleBundle, sampleInfo, LABEL };
