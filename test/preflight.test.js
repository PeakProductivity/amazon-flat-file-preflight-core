import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_CATALOG_TSV,
  SAMPLE_FIXED_CATALOG_TSV,
  FIELD_KEYS,
  isValidGtin,
  runCatalogAudit,
  freezeReviewContext,
  validateFrozenContext,
  compareIssueMultiset,
  issuesToCsv,
  reviewExtractTsv,
  localVerificationReceiptHtml,
  sha256Hex,
} from '../src/index.js';

test('audits failing demo catalog and resolves cleanly on fixed catalog', () => {
  const before = runCatalogAudit({
    rawText: SAMPLE_CATALOG_TSV,
    sourceName: 'spring-apparel.tsv',
    applyNormalization: true,
  });
  assert.equal(FIELD_KEYS.length, 15);
  assert.ok(before.stats.errors >= 15);

  const frozen = freezeReviewContext(before);
  const check = validateFrozenContext(SAMPLE_FIXED_CATALOG_TSV, frozen, '\t');
  assert.equal(check.ok, true);

  const after = runCatalogAudit({
    rawText: SAMPLE_FIXED_CATALOG_TSV,
    sourceName: 'spring-apparel-fixed.tsv',
    requestedDelimiter: check.delimiter,
    mapping: check.mapping,
    applyNormalization: true,
  });
  assert.equal(after.stats.errors, 0);
  assert.equal(after.stats.warnings, 0);

  const proof = compareIssueMultiset(before.issues, after.issues, after.allSkuSet);
  assert.equal(proof.resolvedCount, before.issues.length);
  assert.equal(proof.removedCount, 0);
  assert.equal(proof.remainingCount, 0);
});

test('separates removed SKUs from genuinely resolved findings in Proof-of-Fix', () => {
  const before = runCatalogAudit({ rawText: SAMPLE_CATALOG_TSV, applyNormalization: true });
  const droppedText = SAMPLE_FIXED_CATALOG_TSV
    .split('\n')
    .filter((line) => !line.startsWith('APP-TEE-BLU-ONE\t'))
    .join('\n');
  const after = runCatalogAudit({ rawText: droppedText, applyNormalization: true });
  const proof = compareIssueMultiset(before.issues, after.issues, after.allSkuSet);
  assert.ok(proof.removedCount >= 5, `Expected >=5 removed findings, got ${proof.removedCount}`);
});

test('supports cross-delimiter TSV -> CSV Proof-of-Fix with reordered columns', () => {
  const before = runCatalogAudit({ rawText: SAMPLE_CATALOG_TSV, applyNormalization: true });
  const frozen = freezeReviewContext(before);
  const fixed = runCatalogAudit({ rawText: SAMPLE_FIXED_CATALOG_TSV, applyNormalization: true });

  const reversedCols = [...FIELD_KEYS].reverse();
  const csv = [
    reversedCols.join(','),
    ...fixed.records.map((r) => reversedCols.map((f) => `"${String(r.values[f] || '').replace(/"/g, '""')}"`).join(',')),
  ].join('\n');

  const check = validateFrozenContext(csv, frozen);
  assert.equal(check.ok, true);
  assert.equal(check.delimiter, ',');
  const after = runCatalogAudit({
    rawText: csv,
    requestedDelimiter: check.delimiter,
    mapping: check.mapping,
    applyNormalization: true,
  });
  assert.equal(after.stats.errors, 0);
});

test('detects Excel 11-digit stripped UPC, PartialUpdate, ASIN, ISBN-13, and blank update_delete', () => {
  assert.equal(isValidGtin('012345678905'), true);
  assert.equal(isValidGtin('012345678904'), false);

  const tsv = [
    FIELD_KEYS.join('\t'),
    'P-1\tparent\t\t\tSize\t\t\tNorthstar\t\t\thttps://cdn.example.com/p.jpg\tParent\t\t\tPartialUpdate',
    'C-1\tchild\tP-1\tvariation\tSize\t\tS\tNorthstar\tB09V3KXJPB\tASIN\thttps://cdn.example.com/1.jpg\tChild ASIN\t19.99\t5\tPartialUpdate',
    'C-2\tchild\tP-1\tvariation\tSize\t\tM\tNorthstar\t9780143127741\tISBN\thttps://cdn.example.com/2.jpg\tChild ISBN\t19.99\t5\t',
    'C-3\tchild\tP-1\tvariation\tSize\t\tL\tNorthstar\t12345678905\tUPC\thttps://cdn.example.com/3.jpg\tChild UPC11\t19.99\t5\tUpdate',
  ].join('\n');

  const audit = runCatalogAudit({ rawText: tsv, applyNormalization: true });
  assert.equal(audit.stats.errors, 0);
  assert.ok(audit.issues.some((i) => i.code === 'gtin_leading_zero_stripped' && i.severity === 'warning'));
  assert.ok(audit.issues.some((i) => i.code === 'update_delete_blank' && i.severity === 'warning'));
});

test('avoids false family errors across windowed row cuts', () => {
  const lines = [
    FIELD_KEYS.join('\t'),
    'PARENT-LATE\tparent\t\t\tSize\t\t\tNorthstar\t\t\thttps://cdn.example.com/p.jpg\tParent\t\t\tUpdate',
  ];
  for (let i = 1; i <= 25; i += 1) {
    lines.push(`OTHER-${i}\tchild\tOTHER-P\tvariation\tSize\t\tS${i}\tNorthstar\t012345678905\tUPC\thttps://cdn.example.com/c.jpg\tOther ${i}\t19.99\t5\tUpdate`);
  }
  lines.push('OTHER-P\tparent\t\t\tSize\t\t\tNorthstar\t\t\thttps://cdn.example.com/op.jpg\tOther Parent\t\t\tUpdate');
  lines.push('CHILD-LATE\tchild\tPARENT-LATE\tvariation\tSize\t\tM\tNorthstar\t036000291452\tUPC\thttps://cdn.example.com/c2.jpg\tChild Late\t19.99\t5\tUpdate');

  const audit = runCatalogAudit({ rawText: lines.join('\n'), rowLimit: 25 });
  assert.equal(audit.stats.truncated, true);
  assert.equal(audit.issues.some((i) => i.code === 'family_children_missing'), false);
  assert.equal(audit.issues.some((i) => i.code === 'family_parent_missing'), false);
});

test('neutralizes Excel formula injection and escapes HTML receipt output', async () => {
  const evil = [
    FIELD_KEYS.join('\t'),
    '\u00a0=HYPERLINK("http://evil.example","Click")\tchild\t\uff0bPARENT\tvariation\tSize\t\tM\t\u3000@Brand\t012345678905\tUPC\thttps://cdn.example.com/x.jpg\t\uff0dEvil\t19.99\t5\tUpdate',
  ].join('\n');
  const audit = runCatalogAudit({ rawText: evil });
  const csv = issuesToCsv(audit.issues);
  assert.equal(csv.includes(',\u00a0=HYPERLINK'), false);
  const tsv = reviewExtractTsv(audit);
  assert.ok(tsv.includes("'\u00a0=HYPERLINK"));

  const hash = await sha256Hex(evil);
  const html = localVerificationReceiptHtml({
    baseline: { sourceName: '<img src=x onerror=alert(1)>.xlsx', sheetName: 'Template', sourceHash: hash },
    corrected: { sourceName: 'fixed-"<script>".xlsx', sheetName: 'Template', sourceHash: hash },
    context: freezeReviewContext(audit),
    comparison: { resolvedCount: 1, removedCount: 0, remainingCount: 0, newCount: 0, resolved: [], removed: [], remaining: [], added: [] },
    generatedAt: '2026-12-04T16:00:00Z',
  });
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img src=x'), false);
});
