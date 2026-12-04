#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  runCatalogAudit,
  freezeReviewContext,
  validateFrozenContext,
  compareIssueMultiset,
} from '../src/index.js';

function printUsage() {
  console.log('Usage: flat-file-preflight <catalog.tsv|csv> [--compare <fixed.tsv|csv>] [--json]');
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
  printUsage();
  process.exit(0);
}

const inputPath = args[0];
const compareIdx = args.indexOf('--compare');
const comparePath = compareIdx !== -1 ? args[compareIdx + 1] : null;
const asJson = args.includes('--json');

const rawText = fs.readFileSync(inputPath, 'utf8');
const audit = runCatalogAudit({
  rawText,
  sourceName: path.basename(inputPath),
  applyNormalization: true,
});

if (comparePath) {
  const fixedText = fs.readFileSync(comparePath, 'utf8');
  const frozen = freezeReviewContext(audit);
  const ctx = validateFrozenContext(fixedText, frozen);
  if (!ctx.ok) {
    console.error(ctx.message);
    process.exit(2);
  }
  const after = runCatalogAudit({
    rawText: fixedText,
    sourceName: path.basename(comparePath),
    requestedDelimiter: ctx.delimiter,
    mapping: ctx.mapping,
    applyNormalization: true,
  });
  const proof = compareIssueMultiset(audit.issues, after.issues, after.allSkuSet);
  if (asJson) {
    console.log(JSON.stringify({ before: audit.stats, after: after.stats, proof }, null, 2));
  } else {
    console.log(`Proof-of-Fix: resolved=${proof.resolvedCount} removed_skus=${proof.removedCount} remaining=${proof.remainingCount} new=${proof.newCount}`);
  }
  process.exit(after.stats.errors > 0 ? 1 : 0);
}

if (asJson) {
  console.log(JSON.stringify({ stats: audit.stats, families: audit.families, issues: audit.issues }, null, 2));
} else {
  console.log(`${audit.sourceName}: rows=${audit.stats.rows} families=${audit.stats.families} errors=${audit.stats.errors} warnings=${audit.stats.warnings}`);
  for (const iss of audit.issues.slice(0, 20)) {
    console.log(`  [${iss.severity.toUpperCase()}] Row ${iss.rowNumber} (${iss.sellerSku}) ${iss.code}: ${iss.message}`);
  }
  if (audit.issues.length > 20) {
    console.log(`  ... and ${audit.issues.length - 20} more findings (pass --json for full output).`);
  }
}
process.exit(audit.stats.errors > 0 ? 1 : 0);
