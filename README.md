# amazon-flat-file-preflight-core

Zero-dependency browser and Node.js ESM validation engine for **Amazon Seller Central inventory flat files** (TSV, CSV, and SheetJS-parsed XLSX/XLSM templates).

- **Live Zero-Upload Browser Tool:** [Apps66 Amazon Flat File Checker](https://apps66.com/amazon-flat-file-checker) (runs 100% locally inside your browser tab, zero file uploads; supports `.xlsx`, `.xlsm`, `.tsv`, `.csv` with vendored SheetJS 0.20.3)
- **Full Engineering Reference:** [Amazon Flat File Preflight: GTIN Check Digits, Variation Families, and Excel Row Offsets (2026)](https://apps66.com/blog/amazon-flat-file-preflight-gtin-variation-validation-2026)

## What It Checks Offline

1. **GS1 Check Digits & Marketplace Identifiers:** Validates mod-10 check digits for UPC-12, EAN-13, GTIN-14, JAN, and ISBN-13, plus length/format checks for UPC-E (8), ASIN (10 alnum), ISBN-10, and GCID (16 alnum).
2. **Excel Leading-Zero UPC Stripping:** Detects 11-digit numeric UPCs where prepending `0` passes the UPC-12 check digit (`gtin_leading_zero_stripped`).
3. **O(N) Parent-Child Variation Family Graph:** Catches orphaned child rows, multiple parents per family, non-Delete parents with zero children, mismatched `variation_theme`, duplicate `(color_name, size_name)` combinations, parent-SKU casing drift, and buyable fields (`price`, `quantity`, `gtin`) accidentally placed on parent rows.
4. **Safe `update_delete` Checks:** Accepts `Update`, `PartialUpdate`, and `Delete`, while warning on blank cells that silently default to full `Update` in Seller Central templates.
5. **Honest Proof-of-Fix Multiset Diffs:** Separates genuinely **Resolved** findings from **Removed SKUs** (so deleting broken rows never fakes a green audit), supports cross-format `XLSX -> TSV/CSV` comparisons with reordered columns, and outputs XSS-safe SHA-256 HTML receipts.
6. **Excel Formula-Injection Defense:** Neutralizes leading `=`, `+`, `-`, `@`, fullwidth operators, and leading NBSP/CJK whitespace in exported CSV and TSV reports.

## Quick Start (Node 18+ or Browser ESM)

```js
import {
  runCatalogAudit,
  freezeReviewContext,
  validateFrozenContext,
  compareIssueMultiset,
} from './src/index.js';

const before = runCatalogAudit({
  rawText: baselineTsv,
  sourceName: 'catalog.tsv',
  applyNormalization: true,
});

console.log(before.stats); // { rows, families, errors, warnings, cleanRows, ... }

// Compare against a corrected TSV or CSV (even with reordered columns)
const frozen = freezeReviewContext(before);
const check = validateFrozenContext(correctedCsv, frozen);
if (check.ok) {
  const after = runCatalogAudit({
    rawText: correctedCsv,
    requestedDelimiter: check.delimiter,
    mapping: check.mapping,
    applyNormalization: true,
  });
  const proof = compareIssueMultiset(before.issues, after.issues, after.allSkuSet);
  console.log({ resolved: proof.resolvedCount, removedSkus: proof.removedCount, remaining: proof.remainingCount });
}
```

## CLI Usage

```bash
node bin/cli.js catalog.tsv
node bin/cli.js catalog.tsv --compare catalog-fixed.csv --json
```

## Run Tests

```bash
npm test
```

## Related Browser-Local Tools on Apps66

- [Amazon Flat File Checker](https://apps66.com/amazon-flat-file-checker) - 100% browser-local XLSX/XLSM/TSV/CSV preflight (Free up to 25 rows; Pro up to 50,000 rows + 15-field Review TSV + SHA-256 HTML receipt)
- [Compare PDF Visual Diff](https://apps66.com/compare-pdf) - Zero-upload PDF.js visual redline comparator in ~7 MB RAM
- [PNG to SVG Vectorizer](https://apps66.com/png-to-svg) - Browser-local VTracer WASM vector converter
- [Game Audio Converter & Header Inspector](https://apps66.com/game-audio-converter) - FSB5/WEM/BNK/HCA decoder and loop-point inspector

## License

MIT
