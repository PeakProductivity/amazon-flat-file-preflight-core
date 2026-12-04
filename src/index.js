/**
 * Apps66 Browser-Local Amazon Flat File & Variation Checker Core (ESM)
 * Ported from verified catalog-preflight engine (zero network calls, 100% browser memory).
 */

export const CATALOG_PREFLIGHT_VERSION = '1.0.0';
export const REVIEW_RULE_VERSION = 'catalog-structural-rules-v1';
export const REVIEW_RULE_SUMMARY =
  'Family roles and links, variation themes and values, duplicate SKU, GTIN and variation values, identifier format and check digits, image URL shape, title, price and quantity shape, brand consistency, and update or delete handling.';

export const FREE_ROW_LIMIT = 25;
export const PRO_ROW_LIMIT = 50000;
export const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;
export const MAX_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_WORKBOOK_HEADER_SCAN_ROWS = 20;
export const MAX_WORKBOOK_COLS = 1024;
export const MAX_WORKBOOK_CELLS = 5000000;

export const FIELD_KEYS = [
  'seller_sku',
  'parent_child',
  'parent_sku',
  'relationship_type',
  'variation_theme',
  'color_name',
  'size_name',
  'brand_name',
  'gtin',
  'gtin_type',
  'main_image_url',
  'title',
  'price',
  'quantity',
  'update_delete',
];

export const FIELD_LABELS = {
  seller_sku: 'Seller SKU',
  parent_child: 'Parent or child',
  parent_sku: 'Parent SKU',
  relationship_type: 'Relationship type',
  variation_theme: 'Variation theme',
  color_name: 'Color name',
  size_name: 'Size name',
  brand_name: 'Brand name',
  gtin: 'GTIN',
  gtin_type: 'GTIN type',
  main_image_url: 'Main image URL',
  title: 'Title',
  price: 'Price',
  quantity: 'Quantity',
  update_delete: 'Update or delete',
};

const FIELD_ALIASES = {
  seller_sku: ['seller_sku', 'seller sku', 'sku', 'item_sku', 'item sku', 'merchant_sku'],
  parent_child: ['parent_child', 'parent child', 'parentage', 'parent_child_relationship'],
  parent_sku: ['parent_sku', 'parent sku', 'parent_item_sku', 'parent item sku'],
  relationship_type: ['relationship_type', 'relationship type', 'relationship', 'child_relationship', 'link_type'],
  variation_theme: ['variation_theme', 'variation theme', 'variationtheme'],
  color_name: ['color_name', 'color name', 'colour_name', 'colour name', 'color', 'colour'],
  size_name: ['size_name', 'size name', 'size'],
  brand_name: ['brand_name', 'brand name', 'brand'],
  gtin: ['gtin', 'external_product_id', 'external product id', 'product_id', 'product id'],
  gtin_type: ['gtin_type', 'external_product_id_type', 'external product id type', 'product_id_type', 'product id type', 'id_type'],
  main_image_url: ['main_image_url', 'main image url', 'image_url', 'image url', 'main_image'],
  title: ['title', 'item_name', 'item name', 'product_name', 'product name'],
  price: ['price', 'standard_price', 'standard price', 'list_price', 'list price'],
  quantity: ['quantity', 'inventory', 'stock'],
  update_delete: ['update_delete', 'update delete', 'update_delete_value'],
};

const VALID_GTIN_TYPES = ['UPC', 'EAN', 'GTIN', 'JAN', 'UPC-E', 'ISBN', 'ASIN', 'GCID'];
const IGNORED_SHEET_NAMES = new Set(['data definitions', 'valid values', 'instructions', 'images', 'example']);

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

const HEADER_TO_FIELD = new Map();
for (const field of FIELD_KEYS) {
  for (const alias of FIELD_ALIASES[field]) {
    HEADER_TO_FIELD.set(normalizeHeader(alias), field);
  }
}

export function emptyMapping() {
  return Object.fromEntries(FIELD_KEYS.map((f) => [f, null]));
}

export function emptyFieldValues() {
  return Object.fromEntries(FIELD_KEYS.map((f) => [f, '']));
}

export function fieldForHeader(header) {
  return HEADER_TO_FIELD.get(normalizeHeader(header)) || null;
}

function isBlankRow(row) {
  return !row || row.length === 0 || row.every((v) => String(v || '').trim() === '');
}

function looksLikeMetadataRow(row) {
  return row.length <= 2 && row.some((v) => String(v || '').includes('='));
}

function delimiterScore(text, delimiter) {
  let score = 0;
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && ch === delimiter) {
      score += 1;
    }
    if (score > 40) return score;
  }
  return score;
}

export function detectDelimiter(text) {
  return delimiterScore(text, '\t') > delimiterScore(text, ',') ? '\t' : ',';
}

export function parseDelimited(input, requestedDelimiter) {
  const src = String(input || '');
  const bomRemoved = src.charCodeAt(0) === 0xfeff;
  const text = bomRemoved ? src.slice(1) : src;
  const delimiter = requestedDelimiter || detectDelimiter(text);
  const rows = [];
  const rowStartLines = [];
  const errors = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let afterClosingQuote = false;
  let line = 1;
  let rowStartLine = 1;
  let column = 1;

  const finishRow = () => {
    row.push(field);
    rows.push(row);
    rowStartLines.push(rowStartLine);
    row = [];
    field = '';
    afterClosingQuote = false;
    rowStartLine = line + 1;
    column = 1;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          afterClosingQuote = true;
        }
      } else if (ch === '\r' && text[i + 1] === '\n') {
        field += '\n';
        i += 1;
        line += 1;
      } else {
        field += ch;
        if (ch === '\n') line += 1;
      }
      continue;
    }

    if (afterClosingQuote) {
      if (ch === delimiter) {
        row.push(field);
        field = '';
        afterClosingQuote = false;
        column += 1;
        continue;
      }
      if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        finishRow();
        line += 1;
        continue;
      }
      if (ch === ' ' || ch === '\t') continue;
      errors.push({
        code: 'unexpected_character_after_quote',
        row: rowStartLine,
        column,
        message: `Unexpected character after a closing quote at row ${rowStartLine}, column ${column}.`,
      });
      field += ch;
      afterClosingQuote = false;
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = '';
      column += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      finishRow();
      line += 1;
      continue;
    }
    field += ch;
  }

  if (inQuotes) {
    errors.push({
      code: 'unterminated_quote',
      row: rowStartLine,
      column,
      message: `Unterminated quoted field starting at row ${rowStartLine}, column ${column}.`,
    });
  }

  if (field.length > 0 || row.length > 0 || (text.length > 0 && !text.endsWith('\n') && !text.endsWith('\r'))) {
    row.push(field);
    rows.push(row);
    rowStartLines.push(rowStartLine);
  }

  if (rows.length === 0) {
    errors.push({ code: 'empty_input', row: 1, column: 1, message: 'The input is empty.' });
  }
  return { rows, rowStartLines, delimiter, errors, bomRemoved };
}

function headerMatchCount(row) {
  const mapping = emptyMapping();
  const fields = [];
  for (let i = 0; i < row.length; i += 1) {
    const field = HEADER_TO_FIELD.get(normalizeHeader(row[i]));
    if (field && mapping[field] === null) {
      mapping[field] = i;
      fields.push(field);
    }
  }
  return { count: fields.length, fields, mapping };
}

function snakeCaseHeaderCells(row) {
  let count = 0;
  for (const cell of row) {
    const trimmed = String(cell || '').trim();
    if (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(trimmed)) count += 1;
  }
  return count;
}

export function detectHeader(rows, rowStartLines = []) {
  let bestIndex = -1;
  let bestMatch = { count: 0, fields: [], mapping: emptyMapping() };
  const searchLimit = Math.min(rows.length, 40);

  for (let i = 0; i < searchLimit; i += 1) {
    if (isBlankRow(rows[i]) || looksLikeMetadataRow(rows[i])) continue;
    const match = headerMatchCount(rows[i]);
    const isLowerAdjacentTie = bestMatch.count >= 3 && i <= bestIndex + 2 && match.count === bestMatch.count;
    const isAmazonTechnicalHeader =
      bestMatch.count >= 4
      && i === bestIndex + 1
      && match.count >= Math.max(4, bestMatch.count - 2)
      && snakeCaseHeaderCells(rows[i]) >= 3;
    if (match.count > bestMatch.count || isLowerAdjacentTie || isAmazonTechnicalHeader) {
      bestIndex = i;
      bestMatch = match;
    }
  }

  const detected = bestIndex >= 0 && bestMatch.count >= 2;
  if (!detected) {
    let widestIndex = rows.findIndex((r) => !isBlankRow(r) && !looksLikeMetadataRow(r));
    for (let i = 0; i < searchLimit; i += 1) {
      const r = rows[i];
      if (!isBlankRow(r) && !looksLikeMetadataRow(r) && r.length > (widestIndex >= 0 ? rows[widestIndex].length : 0)) {
        widestIndex = i;
      }
    }
    bestIndex = widestIndex >= 0 ? widestIndex : 0;
    bestMatch = { count: 0, fields: [], mapping: emptyMapping() };
  }

  const headers = (rows[bestIndex] || []).map((h, i) => String(h || '').trim() || `Column ${i + 1}`);
  const metadataRows = rows.slice(0, bestIndex).filter((r) => !isBlankRow(r));
  return {
    headerRowIndex: bestIndex,
    headerLine: rowStartLines[bestIndex] || bestIndex + 1,
    headers,
    metadataRows,
    mapping: bestMatch.mapping,
    recognizedFields: bestMatch.fields,
    detected,
  };
}

export function isWorkbookFile(fileName) {
  const lower = String(fileName || '').trim().toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xlsm');
}

function escapeTsvCell(value) {
  const s = String(value == null ? '' : value);
  if (s.includes('"') || s.includes('\t') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function workbookToCatalog(XLSX, inputArrayBuffer) {
  if (!XLSX) throw new Error('SheetJS workbook parser is not loaded.');
  if (inputArrayBuffer.byteLength > MAX_WORKBOOK_BYTES) {
    throw new Error('This workbook is larger than 5 MB. Use a smaller XLSX or XLSM file.');
  }
  const workbook = XLSX.read(new Uint8Array(inputArrayBuffer), {
    type: 'array',
    sheetRows: PRO_ROW_LIMIT + MAX_WORKBOOK_HEADER_SCAN_ROWS + 1,
    dense: true,
    cellDates: false,
    cellText: true,
    cellFormula: false,
    bookVBA: false,
  });

  const isVisible = (name) => {
    const meta = workbook.Workbook && workbook.Workbook.Sheets
      ? workbook.Workbook.Sheets.find((s) => s.name === name)
      : null;
    return !meta || (meta.Hidden !== 1 && meta.Hidden !== 2);
  };

  const rowsForSheet = (sheet, maxRows) => {
    const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : null;
    if (!range) return [];
    const colCount = range.e.c - range.s.c + 1;
    if (colCount > MAX_WORKBOOK_COLS) {
      throw new Error(`Workbook sheet exceeds the ${MAX_WORKBOOK_COLS}-column browser safety cap (${colCount.toLocaleString()} columns). Trim unused formatted columns and retry.`);
    }
    const boundedEndRow = maxRows !== undefined
      ? Math.min(range.e.r, range.s.r + maxRows - 1)
      : range.e.r;
    const boundedRows = boundedEndRow - range.s.r + 1;
    if (maxRows === undefined && boundedRows * colCount > MAX_WORKBOOK_CELLS) {
      throw new Error(`Workbook sheet exceeds the ${(MAX_WORKBOOK_CELLS / 1000000).toFixed(0)}M-cell browser memory guard (${boundedRows.toLocaleString()} rows x ${colCount.toLocaleString()} cols). Export the Template tab to TSV or remove trailing empty columns.`);
    }
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      range: { s: range.s, e: { r: boundedEndRow, c: range.e.c } },
      raw: false,
      defval: '',
      blankrows: true,
    });
    return rows.map((r) => r.map((v) => (v == null ? '' : String(v))));
  };

  let sheetName = workbook.SheetNames.find((n) => n.trim().toLowerCase() === 'template') || null;
  if (!sheetName) {
    for (const name of workbook.SheetNames) {
      if (IGNORED_SHEET_NAMES.has(name.trim().toLowerCase())) continue;
      if (!isVisible(name)) continue;
      const sheet = workbook.Sheets[name];
      if (!sheet) continue;
      if (detectHeader(rowsForSheet(sheet, MAX_WORKBOOK_HEADER_SCAN_ROWS)).detected) {
        sheetName = name;
        break;
      }
    }
  }
  if (!sheetName) {
    throw new Error(`No visible workbook sheet contains a recognizable Amazon catalog header in its first ${MAX_WORKBOOK_HEADER_SCAN_ROWS} rows.`);
  }

  const sheet = workbook.Sheets[sheetName];
  const ref = sheet['!ref'];
  const range = ref ? XLSX.utils.decode_range(ref) : null;
  const rowCount = range ? (range.e.r - range.s.r + 1) : 0;
  if (rowCount > PRO_ROW_LIMIT) {
    throw new Error(`Selected workbook sheet "${sheetName}" has more than ${PRO_ROW_LIMIT.toLocaleString()} rows. Split the workbook first.`);
  }

  const rows = rowsForSheet(sheet);
  const header = detectHeader(rows.slice(0, MAX_WORKBOOK_HEADER_SCAN_ROWS));
  if (!header.detected) {
    throw new Error(`Selected workbook sheet "${sheetName}" has no recognizable catalog header in its first ${MAX_WORKBOOK_HEADER_SCAN_ROWS} rows.`);
  }
  const excelRowOffset = (range ? range.s.r : 0) + header.headerRowIndex;
  const rawText = rows.slice(header.headerRowIndex).map((r) => r.map(escapeTsvCell).join('\t')).join('\n');
  if (!rawText.trim()) throw new Error(`Selected workbook sheet "${sheetName}" is empty.`);
  return { sheetName, rawText, excelRowOffset };
}

function token(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function key(value) {
  return String(value || '').trim().toLowerCase();
}

function pushMapValue(map, k, v) {
  const arr = map.get(k);
  if (arr) arr.push(v);
  else map.set(k, [v]);
}

function roleFor(record) {
  const v = token(record.values.parent_child);
  if (v === 'parent') return 'parent';
  if (v === 'child') return 'child';
  return 'unknown';
}

export function normalizeFieldValue(field, value) {
  const trimmed = String(value || '').trim();
  const norm = token(trimmed);
  if (field === 'parent_child') {
    if (norm === 'parent') return 'parent';
    if (norm === 'child') return 'child';
  }
  if (field === 'relationship_type') {
    if (norm === 'variation' || norm === 'variationrelationship') return 'variation';
  }
  if (field === 'variation_theme') {
    if (norm === 'size') return 'Size';
    if (norm === 'color' || norm === 'colour') return 'Color';
    if (norm === 'sizecolor') return 'SizeColor';
    if (norm === 'colorsize') return 'ColorSize';
  }
  if (field === 'gtin_type') {
    if (norm === 'upc') return 'UPC';
    if (norm === 'ean') return 'EAN';
    if (norm === 'gtin') return 'GTIN';
    if (norm === 'jan') return 'JAN';
    if (norm === 'upce') return 'UPC-E';
    if (norm === 'isbn') return 'ISBN';
    if (norm === 'asin') return 'ASIN';
    if (norm === 'gcid') return 'GCID';
  }
  if (field === 'update_delete') {
    if (norm === 'update') return 'Update';
    if (norm === 'partialupdate') return 'PartialUpdate';
    if (norm === 'delete') return 'Delete';
  }
  return trimmed;
}

export function isValidGtin(value) {
  const s = String(value || '');
  if (!/^\d+$/.test(s)) return false;
  if (![8, 12, 13, 14].includes(s.length)) return false;
  const digits = s.split('').map(Number);
  const checkDigit = digits.pop();
  let sum = 0;
  for (let i = digits.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    sum += digits[i] * (pos % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === checkDigit;
}

function gtinLengthMatches(type, value) {
  if (type === 'UPC') return value.length === 12;
  if (type === 'EAN' || type === 'JAN') return value.length === 13;
  if (type === 'UPC-E') return value.length === 8;
  if (type === 'ISBN') return value.length === 10 || value.length === 13;
  if (type === 'ASIN') return /^[A-Z0-9]{10}$/i.test(value);
  if (type === 'GCID') return /^[A-Z0-9]{16}$/i.test(value);
  return [8, 12, 13, 14].includes(value.length);
}

function themeRequirements(theme) {
  const norm = token(theme);
  if (norm === 'size') return { color: false, size: true };
  if (norm === 'color') return { color: true, size: false };
  if (norm === 'sizecolor' || norm === 'colorsize') return { color: true, size: true };
  return null;
}

function familyKeyForRecord(record) {
  const role = roleFor(record);
  const sku = record.values.seller_sku.trim();
  const parentSku = record.values.parent_sku.trim();
  if (role === 'parent' && sku) return key(sku);
  if (parentSku) return key(parentSku);
  if (sku) return key(sku);
  return `row-${record.rowNumber}`;
}

export function runCatalogAudit(options) {
  const parsed = parseDelimited(options.rawText, options.requestedDelimiter);
  const detection = detectHeader(parsed.rows, parsed.rowStartLines);
  const mapping = options.mapping ? { ...options.mapping } : { ...detection.mapping };
  const excelRowOffset = Number(options.excelRowOffset || 0);

  const allRecords = [];
  for (let i = detection.headerRowIndex + 1; i < parsed.rows.length; i += 1) {
    const row = parsed.rows[i];
    if (isBlankRow(row)) continue;
    // Guard against a second technical header row directly beneath a label row
    if (i === detection.headerRowIndex + 1 && headerMatchCount(row).count >= 4) continue;
    const values = emptyFieldValues();
    for (const field of FIELD_KEYS) {
      const col = mapping[field];
      values[field] = col === null ? '' : (row[col] || '');
    }
    const baseLine = parsed.rowStartLines[i] || i + 1;
    allRecords.push({ rowNumber: baseLine + excelRowOffset, raw: [...row], values });
  }

  const totalSourceRows = allRecords.length;
  const rowLimit = typeof options.rowLimit === 'number' && options.rowLimit > 0 ? options.rowLimit : PRO_ROW_LIMIT;
  const truncated = totalSourceRows > rowLimit;

  // Audit all parsed rows so family and duplicate checks never fire false positives across a Free 25-row cut
  const allNormalized = options.applyNormalization
    ? allRecords.map((rec) => {
        const values = emptyFieldValues();
        for (const f of FIELD_KEYS) values[f] = normalizeFieldValue(f, rec.values[f]);
        return { ...rec, values };
      })
    : allRecords;

  const records = truncated ? allNormalized.slice(0, rowLimit) : allNormalized;
  const visibleRowNumbers = new Set(records.map((r) => r.rowNumber));

  const normalizationChanges = [];
  const rawWindow = truncated ? allRecords.slice(0, rowLimit) : allRecords;
  for (const rec of rawWindow) {
    for (const field of FIELD_KEYS) {
      const before = rec.values[field];
      const after = normalizeFieldValue(field, before);
      if (before !== after) {
        normalizationChanges.push({
          rowNumber: rec.rowNumber,
          sellerSku: rec.values.seller_sku.trim() || `Row ${rec.rowNumber}`,
          field,
          before,
          after,
        });
      }
    }
  }

  const allIssues = [];
  let seq = 0;
  const addIssue = (rec, code, severity, field, message, detail, familyKeyOverride) => {
    const rowNumber = rec ? rec.rowNumber : (detection.headerLine + excelRowOffset);
    const sellerSku = rec ? (rec.values.seller_sku.trim() || `Row ${rowNumber}`) : '';
    allIssues.push({
      id: `${code}-${rowNumber}-${seq}`,
      code,
      severity,
      rowNumber,
      isGlobal: rec === null,
      sellerSku,
      familyKey: familyKeyOverride != null ? familyKeyOverride : (rec ? familyKeyForRecord(rec) : ''),
      field,
      message,
      detail: detail || '',
    });
    seq += 1;
  };

  for (const err of parsed.errors) {
    addIssue(null, `parse_${err.code}`, 'error', 'input', err.message, `Line ${err.row}, column ${err.column}.`);
  }
  if (!detection.detected) {
    addIssue(null, 'mapping_header_not_detected', 'error', 'mapping', 'No recognizable catalog header was detected.', 'Map the source columns below before reviewing rows.');
  }
  if (detection.detected && records.length === 0) {
    addIssue(null, 'input_no_data_rows', 'error', 'input', 'No catalog data rows were found.', 'Add at least one data row below the detected header.');
  }

  const columnOwners = new Map();
  for (const field of FIELD_KEYS) {
    const col = mapping[field];
    if (col === null) {
      addIssue(null, 'mapping_missing_field', 'error', 'mapping', `${FIELD_LABELS[field]} is not mapped.`, 'Every field is required for full variation preflight.');
    } else {
      pushMapValue(columnOwners, col, field);
    }
  }
  for (const [col, fields] of columnOwners) {
    if (fields.length > 1) {
      addIssue(null, 'mapping_duplicate_column', 'error', 'mapping', `Column ${col + 1} is mapped to more than one field.`, fields.map((f) => FIELD_LABELS[f]).join(', '));
    }
  }

  const mapped = (f) => mapping[f] !== null;
  const val = (rec, f) => String(rec.values[f] || '').trim();
  const reqVal = (rec, f, msg, code = 'required_value') => {
    if (mapped(f) && !val(rec, f)) addIssue(rec, code, 'error', f, msg);
  };

  const validateTitle = (rec) => {
    if (!mapped('title')) return;
    const t = val(rec, 'title');
    if (!t) addIssue(rec, 'title_missing', 'error', 'title', 'Add a product title for this row.');
    else if (t.length > 200) addIssue(rec, 'title_too_long', 'error', 'title', 'Title exceeds the 200-character review limit.', `${t.length} characters found.`);
    else if (/[\u0000-\u001f\u007f]/.test(t)) addIssue(rec, 'title_control_character', 'error', 'title', 'Title contains a hidden control character.');
  };

  const validateImage = (rec) => {
    if (!mapped('main_image_url')) return;
    const img = val(rec, 'main_image_url');
    if (!img) { addIssue(rec, 'image_missing', 'error', 'main_image_url', 'Add a main image URL for this row.'); return; }
    if (/\s/.test(img)) { addIssue(rec, 'image_whitespace', 'error', 'main_image_url', 'Image URL contains whitespace.'); return; }
    try {
      const u = new URL(img);
      if (!['http:', 'https:'].includes(u.protocol) || !u.hostname) throw new Error('bad');
    } catch {
      addIssue(rec, 'image_url_invalid', 'error', 'main_image_url', 'Use a complete HTTP or HTTPS image URL.', 'URL format check only; images are not fetched.');
    }
  };

  const validatePrice = (rec) => {
    if (!mapped('price')) return;
    const pr = val(rec, 'price');
    if (!pr) { addIssue(rec, 'price_missing', 'error', 'price', 'Add a positive numeric price for this row.'); return; }
    if (!/^\d+(?:\.\d{1,2})?$/.test(pr)) { addIssue(rec, 'price_format', 'error', 'price', 'Use a positive number with at most two decimal places.'); return; }
    if (Number(pr) <= 0) addIssue(rec, 'price_not_positive', 'error', 'price', 'Price must be greater than zero.');
  };

  const validateQuantity = (rec) => {
    if (!mapped('quantity')) return;
    const q = val(rec, 'quantity');
    if (!q) { addIssue(rec, 'quantity_missing', 'error', 'quantity', 'Add a whole-number quantity for this row.'); return; }
    if (!/^\d+$/.test(q)) addIssue(rec, 'quantity_format', 'error', 'quantity', 'Quantity must be a whole number of zero or more.');
  };

  const validateGtin = (rec) => {
    if (!mapped('gtin')) return;
    const gtin = val(rec, 'gtin');
    const gtinType = normalizeFieldValue('gtin_type', val(rec, 'gtin_type'));
    if (!gtin) {
      addIssue(rec, 'gtin_missing', 'error', 'gtin', 'Add a GTIN (UPC/EAN/ASIN/ISBN) for an updating child row.');
    } else if (gtinType === 'ASIN') {
      if (!/^[A-Z0-9]{10}$/i.test(gtin)) addIssue(rec, 'gtin_format', 'error', 'gtin', 'ASIN must be exactly 10 letters and digits.');
    } else if (gtinType === 'GCID') {
      if (!/^[A-Z0-9]{16}$/i.test(gtin)) addIssue(rec, 'gtin_format', 'error', 'gtin', 'GCID must be 16 letters and digits.');
    } else if (gtinType === 'ISBN') {
      if (!/^(?:\d{9}[\dX]|\d{13})$/i.test(gtin)) addIssue(rec, 'gtin_format', 'error', 'gtin', 'ISBN must be 10 or 13 characters.');
      else if (gtin.length === 13 && !isValidGtin(gtin)) addIssue(rec, 'gtin_check_digit', 'error', 'gtin', 'ISBN-13 check digit is invalid.');
    } else if (!/^\d+$/.test(gtin)) {
      addIssue(rec, 'gtin_digits', 'error', 'gtin', 'GTIN must contain digits only.');
    } else if (gtin.length === 11 && isValidGtin(`0${gtin}`)) {
      addIssue(rec, 'gtin_leading_zero_stripped', 'warning', 'gtin', '11-digit UPC appears to be missing a leading zero.', `Excel often strips leading zeros; 0${gtin} passes the UPC-12 check digit.`);
    } else if (gtinType === 'UPC-E') {
      if (gtin.length !== 8) addIssue(rec, 'gtin_check_digit', 'error', 'gtin', 'UPC-E must be exactly 8 digits.');
    } else if (!isValidGtin(gtin)) {
      addIssue(rec, 'gtin_check_digit', 'error', 'gtin', 'GTIN length or check digit is invalid.');
    }

    if (!gtinType) addIssue(rec, 'gtin_type_missing', 'error', 'gtin_type', 'Choose the GTIN type that matches this identifier.');
    else if (!VALID_GTIN_TYPES.includes(gtinType)) addIssue(rec, 'gtin_type_invalid', 'error', 'gtin_type', 'Use UPC, EAN, GTIN, JAN, UPC-E, ISBN, ASIN, or GCID.');
    else if (gtin && gtin.length !== 11 && !gtinLengthMatches(gtinType, gtin)) addIssue(rec, 'gtin_type_length', 'error', 'gtin_type', `${gtinType} does not match the identifier length.`);
  };

  const duplicateSkuRows = new Map();
  const duplicateGtinRows = new Map();

  for (const rec of allNormalized) {
    const sku = val(rec, 'seller_sku');
    const role = roleFor(rec);
    const action = token(val(rec, 'update_delete'));

    if (mapped('seller_sku')) {
      if (!sku) addIssue(rec, 'seller_sku_missing', 'error', 'seller_sku', 'Add a seller SKU for this row.');
      else if (sku.length > 80) addIssue(rec, 'seller_sku_too_long', 'error', 'seller_sku', 'Seller SKU exceeds the 80-character limit.');
      if (sku) pushMapValue(duplicateSkuRows, key(sku), rec);
    }
    if (mapped('parent_child') && role === 'unknown') {
      addIssue(rec, 'parent_child_invalid', 'error', 'parent_child', 'Use exactly parent or child for the row role.');
    }
    if (mapped('update_delete')) {
      if (!action) addIssue(rec, 'update_delete_blank', 'warning', 'update_delete', 'Update/Delete is blank (defaults to Update in Amazon templates).', 'Set Update, PartialUpdate, or Delete explicitly to avoid unintended overwrites.');
      else if (!['update', 'partialupdate', 'delete'].includes(action)) addIssue(rec, 'update_delete_invalid', 'error', 'update_delete', 'Use Update, PartialUpdate, or Delete.');
    }
    if (role === 'child' && mapped('parent_sku') && !val(rec, 'parent_sku')) {
      addIssue(rec, 'parent_sku_missing', 'error', 'parent_sku', 'Child rows must point to a parent SKU.');
    }
    if (role === 'parent' && mapped('parent_sku') && val(rec, 'parent_sku')) {
      addIssue(rec, 'parent_sku_on_parent', 'error', 'parent_sku', 'Parent rows should leave Parent SKU blank.');
    }
    if (role === 'child' && mapped('relationship_type') && token(val(rec, 'relationship_type')) !== 'variation') {
      addIssue(rec, 'relationship_type_invalid', 'error', 'relationship_type', 'Child rows must use the variation relationship type.');
    }
    if (role === 'parent' && mapped('relationship_type') && val(rec, 'relationship_type')) {
      addIssue(rec, 'relationship_type_on_parent', 'error', 'relationship_type', 'Parent rows should leave Relationship type blank.');
    }
    if (role === 'parent') {
      const theme = val(rec, 'variation_theme');
      if (theme && !themeRequirements(theme)) addIssue(rec, 'variation_theme_outside_set', 'warning', 'variation_theme', 'Variation theme is outside the built-in Size/Color apparel set.', 'Verify this theme name against your category Valid Values sheet.');
    }

    if (action === 'delete') continue;

    if (role === 'parent') {
      reqVal(rec, 'variation_theme', 'Add the variation theme used by this family.', 'variation_theme_missing');
      for (const f of ['color_name', 'size_name']) {
        if (mapped(f) && val(rec, f)) addIssue(rec, 'parent_variation_value', 'error', f, 'Parent rows should leave child variation values blank.');
      }
      if (mapped('gtin') && val(rec, 'gtin')) addIssue(rec, 'gtin_on_parent', 'error', 'gtin', 'Parent rows should leave GTIN blank.');
      if (mapped('gtin_type') && val(rec, 'gtin_type')) addIssue(rec, 'gtin_type_on_parent', 'error', 'gtin_type', 'Parent rows should leave GTIN type blank.');
      if (mapped('price') && val(rec, 'price')) addIssue(rec, 'price_on_parent', 'error', 'price', 'Parent rows should leave price blank in this model.');
      if (mapped('quantity') && val(rec, 'quantity')) addIssue(rec, 'quantity_on_parent', 'error', 'quantity', 'Parent rows should leave quantity blank in this model.');
      reqVal(rec, 'brand_name', 'Add a brand name for an updating row.', 'brand_missing');
      validateTitle(rec);
      validateImage(rec);
    }

    if (role === 'child') {
      reqVal(rec, 'variation_theme', 'Add the variation theme for this child row.', 'variation_theme_missing');
      const theme = val(rec, 'variation_theme');
      const reqs = themeRequirements(theme);
      if (theme && !reqs) addIssue(rec, 'variation_theme_outside_set', 'warning', 'variation_theme', 'Variation theme is outside the built-in Size/Color apparel set.', 'Verify this theme name against your category Valid Values sheet.');
      if (reqs && reqs.color) reqVal(rec, 'color_name', 'Add the color value required by this variation theme.');
      if (reqs && reqs.size) reqVal(rec, 'size_name', 'Add the size value required by this variation theme.');
      validateGtin(rec);
      const g = val(rec, 'gtin');
      if (g) pushMapValue(duplicateGtinRows, g, rec);
      reqVal(rec, 'brand_name', 'Add a brand name for an updating row.', 'brand_missing');
      validateTitle(rec);
      validateImage(rec);
      validatePrice(rec);
      validateQuantity(rec);
    }
  }

  for (const dups of duplicateSkuRows.values()) {
    if (dups.length > 1) {
      for (const rec of dups) addIssue(rec, 'seller_sku_duplicate', 'error', 'seller_sku', 'Seller SKU is duplicated in the input.');
    }
  }
  for (const dups of duplicateGtinRows.values()) {
    if (dups.length > 1) {
      for (const rec of dups) addIssue(rec, 'gtin_duplicate', 'error', 'gtin', 'GTIN is used by more than one child row.');
    }
  }

  const familyGroups = new Map();
  for (const rec of allNormalized) pushMapValue(familyGroups, familyKeyForRecord(rec), rec);

  for (const [fKey, fRecs] of familyGroups) {
    const parents = fRecs.filter((r) => roleFor(r) === 'parent');
    const children = fRecs.filter((r) => roleFor(r) === 'child');
    const parent = parents[0];
    if (children.length > 0 && !parent) {
      addIssue(children[0], 'family_parent_missing', 'error', 'family', 'No matching parent row was found for this family.', `Family key: ${fKey}.`, fKey);
    }
    if (parents.length > 1) {
      for (const dupP of parents.slice(1)) {
        addIssue(dupP, 'family_multiple_parents', 'error', 'family', 'A family must have only one parent row.', `Family key: ${fKey}.`, fKey);
      }
    }
    if (parent && children.length === 0 && token(val(parent, 'update_delete')) !== 'delete') {
      addIssue(parent, 'family_children_missing', 'error', 'family', 'Parent row has no child rows in the input.', `Family key: ${fKey}.`, fKey);
    }
    if (!parent) continue;

    const parentTheme = token(val(parent, 'variation_theme'));
    const parentBrand = key(val(parent, 'brand_name'));
    const variationKeys = new Map();
    for (const child of children) {
      const childIsDel = token(val(child, 'update_delete')) === 'delete';
      const childParentSku = val(child, 'parent_sku');
      const parentSku = val(parent, 'seller_sku');
      if (childParentSku && parentSku && childParentSku !== parentSku && key(childParentSku) === key(parentSku)) {
        addIssue(child, 'parent_sku_case_mismatch', 'warning', 'parent_sku', 'Parent SKU casing differs from the parent row.', 'Match exact parent SKU casing before uploading.', fKey);
      }
      if (!childIsDel && parentTheme && token(val(child, 'variation_theme')) !== parentTheme) {
        addIssue(child, 'family_theme_mismatch', 'error', 'variation_theme', 'Child variation theme must match the parent family.', `Parent theme: ${val(parent, 'variation_theme') || 'blank'}.`, fKey);
      }
      const childBrand = key(val(child, 'brand_name'));
      if (!childIsDel && parentBrand && childBrand && childBrand !== parentBrand) {
        addIssue(child, 'family_brand_mismatch', 'warning', 'brand_name', 'Brand differs from the parent row in this family.', 'Verify brand consistency before uploading.', fKey);
      }
      const effTheme = parentTheme || token(val(child, 'variation_theme'));
      const effReqs = themeRequirements(effTheme);
      const vKey = [effTheme, effReqs && effReqs.color ? key(val(child, 'color_name')) : '', effReqs && effReqs.size ? key(val(child, 'size_name')) : ''].join('|');
      if (!childIsDel) {
        if (variationKeys.has(vKey)) addIssue(child, 'family_duplicate_variation', 'error', 'family', 'Two child rows share the same variation values in this family.', 'Each color and size combination must be unique.', fKey);
        else variationKeys.set(vKey, child);
      }
    }
  }

  // Window issues to visible rows when truncated (global issues always remain visible)
  const issues = truncated
    ? allIssues.filter((iss) => iss.isGlobal || visibleRowNumbers.has(iss.rowNumber))
    : allIssues;

  // O(N) family issue grouping (avoids O(families x issues))
  const issuesByFamily = new Map();
  for (const iss of issues) {
    if (iss.familyKey) pushMapValue(issuesByFamily, iss.familyKey, iss);
  }

  const families = [];
  for (const [fKey, fRecs] of familyGroups) {
    const visibleFRecs = truncated ? fRecs.filter((r) => visibleRowNumbers.has(r.rowNumber)) : fRecs;
    if (!visibleFRecs.length) continue;
    const fIssues = issuesByFamily.get(fKey) || [];
    let errCount = 0;
    let warnCount = 0;
    for (const iss of fIssues) {
      if (iss.severity === 'error') errCount += 1;
      else if (iss.severity === 'warning') warnCount += 1;
    }
    const parent = fRecs.find((r) => roleFor(r) === 'parent');
    families.push({
      key: fKey,
      parentSku: (parent && parent.values.seller_sku.trim()) || (visibleFRecs[0] && visibleFRecs[0].values.parent_sku.trim()) || fKey,
      rowNumbers: visibleFRecs.map((r) => r.rowNumber),
      totalFamilyRows: fRecs.length,
      partial: truncated && visibleFRecs.length < fRecs.length,
      issueCount: fIssues.length,
      errorCount: errCount,
      warningCount: warnCount,
      status: errCount > 0 ? 'needs-fixes' : (warnCount > 0 ? 'review' : 'ready'),
    });
  }

  const rowIssueMap = new Map();
  for (const iss of issues) pushMapValue(rowIssueMap, iss.rowNumber, iss);
  const stats = {
    rows: records.length,
    totalSourceRows,
    truncated,
    totalIssuesAllRows: allIssues.length,
    families: families.length,
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    cleanRows: records.filter((r) => !(rowIssueMap.get(r.rowNumber) || []).some((i) => i.severity !== 'info')).length,
  };

  const missingMapping = FIELD_KEYS.some((f) => mapping[f] === null);
  const duplicateMapping = [...columnOwners.values()].some((fs) => fs.length > 1);
  const skuSet = new Set(records.map((r) => key(r.values.seller_sku)).filter(Boolean));
  const allSkuSet = new Set(allNormalized.map((r) => key(r.values.seller_sku)).filter(Boolean));

  return {
    sourceName: options.sourceName || 'catalog.tsv',
    rawText: options.rawText,
    delimiter: parsed.delimiter,
    bomRemoved: parsed.bomRemoved,
    headerRowIndex: detection.headerRowIndex,
    headerLine: detection.headerLine + excelRowOffset,
    headers: detection.headers,
    parseErrors: parsed.errors,
    mapping,
    mappingNeedsAttention: !detection.detected || missingMapping || duplicateMapping || parsed.errors.length > 0,
    headerDetected: detection.detected,
    applyNormalization: Boolean(options.applyNormalization),
    records,
    skuSet,
    allSkuSet,
    issues,
    families,
    stats,
    normalizationChanges,
  };
}

export function freezeReviewContext(audit) {
  return {
    delimiter: audit.delimiter,
    headerLine: audit.headerLine,
    headers: [...audit.headers],
    mapping: { ...audit.mapping },
    applyNormalization: Boolean(audit.applyNormalization),
    truncated: Boolean(audit.stats && audit.stats.truncated),
    baselineRows: audit.stats ? audit.stats.rows : 0,
    baselineTotalRows: audit.stats ? audit.stats.totalSourceRows : 0,
    ruleVersion: REVIEW_RULE_VERSION,
  };
}

export function validateFrozenContext(rawText, context, requestedDelimiter) {
  // Parse corrected file with its own delimiter (supports XLSX <-> CSV/TSV cross-format Proof-of-Fix)
  const parsed = parseDelimited(rawText, requestedDelimiter);
  if (parsed.errors.length > 0) {
    return { ok: false, message: `Comparison blocked: corrected file has ${parsed.errors.length} parse error(s).` };
  }
  const detection = detectHeader(parsed.rows, parsed.rowStartLines);
  if (!detection.detected) {
    return { ok: false, message: 'Comparison blocked: corrected file has no recognizable catalog header.' };
  }

  // Rebuild column mapping by header identity / canonical alias so reordered or cross-format exports compare cleanly
  const correctedMapping = emptyMapping();
  const usedCols = new Set();
  for (const field of FIELD_KEYS) {
    const baseCol = context.mapping[field];
    if (baseCol === null) {
      return { ok: false, message: `Comparison blocked: baseline mapping is missing ${FIELD_LABELS[field]}.` };
    }
    const expectedHeader = String(context.headers[baseCol] || '').trim();
    const expectedNorm = normalizeHeader(expectedHeader);

    let matchedCol = null;
    if (baseCol < detection.headers.length && !usedCols.has(baseCol)) {
      const samePos = String(detection.headers[baseCol] || '').trim();
      if (fieldForHeader(samePos) === field || (expectedNorm && normalizeHeader(samePos) === expectedNorm)) {
        matchedCol = baseCol;
      }
    }
    if (matchedCol === null) {
      for (let c = 0; c < detection.headers.length; c += 1) {
        if (usedCols.has(c)) continue;
        const h = String(detection.headers[c] || '').trim();
        if (fieldForHeader(h) === field || (expectedNorm && normalizeHeader(h) === expectedNorm)) {
          matchedCol = c;
          break;
        }
      }
    }
    if (matchedCol === null) {
      return {
        ok: false,
        message: `Comparison blocked: corrected file is missing a column matching ${FIELD_LABELS[field]} (expected "${expectedHeader || field}").`,
      };
    }
    correctedMapping[field] = matchedCol;
    usedCols.add(matchedCol);
  }
  return { ok: true, detection, delimiter: parsed.delimiter, mapping: correctedMapping };
}

export function issueFingerprint(issue) {
  if (String(issue.code || '').startsWith('parse_')) {
    return `${issue.code}|field:input`;
  }
  const prefix = `${issue.code}|field:${issue.field}`;
  const sku = String(issue.sellerSku || '').trim();
  if (sku && !/^row \d+$/i.test(sku)) return `${prefix}|sku:${sku.toLowerCase()}`;
  const fKey = String(issue.familyKey || '').trim();
  if (fKey && !fKey.startsWith('row-')) return `${prefix}|family:${fKey.toLowerCase()}`;
  if (issue.field === 'input' || issue.field === 'mapping') {
    return `${prefix}|msg:${String(issue.message || '').trim().toLowerCase()}`;
  }
  return `${prefix}|row:${issue.rowNumber || 0}`;
}

export function compareIssueMultiset(baselineIssues, correctedIssues, correctedSkuSet = null) {
  const skuLookup = correctedSkuSet
    ? new Set([...correctedSkuSet].map((s) => String(s || '').trim().toLowerCase()))
    : null;

  const correctedCounts = new Map();
  for (const iss of correctedIssues) {
    const fp = issueFingerprint(iss);
    correctedCounts.set(fp, (correctedCounts.get(fp) || 0) + 1);
  }
  const matchedCounts = new Map();
  const resolved = [];
  const removed = [];
  for (const iss of baselineIssues) {
    const fp = issueFingerprint(iss);
    const rem = correctedCounts.get(fp) || 0;
    if (rem > 0) {
      correctedCounts.set(fp, rem - 1);
      matchedCounts.set(fp, (matchedCounts.get(fp) || 0) + 1);
    } else {
      const sku = String(iss.sellerSku || '').trim().toLowerCase();
      const hasRealSku = Boolean(sku) && !/^row \d+$/i.test(sku);
      if (skuLookup && hasRealSku && !skuLookup.has(sku)) {
        removed.push(iss);
      } else {
        resolved.push(iss);
      }
    }
  }
  const matchedSeen = new Map();
  const remaining = [];
  const newFindings = [];
  for (const iss of correctedIssues) {
    const fp = issueFingerprint(iss);
    const matched = matchedCounts.get(fp) || 0;
    const seen = matchedSeen.get(fp) || 0;
    if (seen < matched) {
      matchedSeen.set(fp, seen + 1);
      remaining.push(iss);
    } else {
      newFindings.push(iss);
    }
  }
  return {
    baselineTotal: baselineIssues.length,
    correctedTotal: correctedIssues.length,
    resolvedCount: resolved.length,
    removedCount: removed.length,
    remainingCount: remaining.length,
    newCount: newFindings.length,
    resolved,
    removed,
    remaining,
    newFindings,
  };
}

export async function sha256Hex(input) {
  let arr;
  if (typeof input === 'string') {
    arr = new TextEncoder().encode(input);
  } else if (input instanceof Uint8Array) {
    arr = input;
  } else if (input instanceof ArrayBuffer) {
    arr = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    arr = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    throw new TypeError('sha256Hex expects a string, Uint8Array, or ArrayBuffer.');
  }
  const digest = await crypto.subtle.digest('SHA-256', arr);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildFixFirstBuckets(issues, limit = 5) {
  const map = new Map();
  for (const iss of issues || []) {
    const existing = map.get(iss.code);
    if (existing) {
      existing.count += 1;
      if (existing.sampleSkus.length < 3 && iss.sellerSku && !existing.sampleSkus.includes(iss.sellerSku)) {
        existing.sampleSkus.push(iss.sellerSku);
      }
    } else {
      map.set(iss.code, {
        code: iss.code,
        severity: iss.severity,
        field: iss.field,
        message: iss.message,
        count: 1,
        sampleSkus: iss.sellerSku ? [iss.sellerSku] : [],
      });
    }
  }
  const rank = { error: 0, warning: 1, info: 2 };
  return [...map.values()]
    .sort((a, b) => (rank[a.severity] - rank[b.severity]) || (b.count - a.count) || a.code.localeCompare(b.code))
    .slice(0, limit);
}

function spreadsheetSafeCell(value) {
  const text = String(value == null ? '' : value);
  return /^[\t\r\n \u00a0\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text) ? `'${text}` : text;
}

function escapeDelimitedCell(value, delimiter) {
  const text = spreadsheetSafeCell(value);
  if (text.includes('"') || text.includes('\n') || text.includes('\r') || text.includes(delimiter)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function issuesToCsv(issues) {
  const rows = [
    ['issue_id', 'severity', 'code', 'row', 'seller_sku', 'family', 'field', 'message', 'detail'],
    ...issues.map((i) => [i.id, i.severity, i.code, String(i.rowNumber), i.sellerSku, i.familyKey, i.field, i.message, i.detail || '']),
  ];
  return rows.map((r) => r.map((c) => escapeDelimitedCell(c, ',')).join(',')).join('\n') + '\n';
}

export function canExportReviewExtract(audit) {
  return audit && audit.records.length > 0 && !audit.mappingNeedsAttention && audit.parseErrors.length === 0;
}

export function reviewExtractTsv(audit) {
  if (!canExportReviewExtract(audit)) {
    throw new Error('The 15-field review extract requires complete column mapping, data rows, and zero parse errors.');
  }
  const rows = [FIELD_KEYS, ...audit.records.map((rec) => FIELD_KEYS.map((f) => rec.values[f]))];
  return rows.map((r) => r.map((c) => escapeDelimitedCell(c, '\t')).join('\t')).join('\n') + '\n';
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function localVerificationReceiptHtml(input) {
  const { baseline, comparison, context, corrected, generatedAt } = input;
  const rowsHtml = (list) => {
    if (!list || !list.length) return '<tr><td colspan="4">None</td></tr>';
    return list.map((i) => `<tr><td><code>${escapeHtml(i.code)}</code></td><td>${escapeHtml(i.severity)}</td><td>${escapeHtml(i.sellerSku || `Line ${i.rowNumber}`)}</td><td>${escapeHtml(i.message)}</td></tr>`).join('');
  };
  const removedList = comparison.removed || [];
  const removedCount = comparison.removedCount || 0;
  const scopeLabel = context.truncated
    ? `Partial Window (${context.baselineRows} of ${context.baselineTotalRows} rows)`
    : `Full Catalog (${context.baselineRows || 'all'} rows)`;
  const normLabel = context.applyNormalization ? 'Safe Normalization ON' : 'Safe Normalization OFF';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Amazon Flat File Verification Receipt | Apps66</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;margin:0;background:#f8fafc;color:#0f172a;line-height:1.45}
  main{max-width:980px;margin:0 auto;padding:28px 16px}
  header,section{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:18px;margin-bottom:14px}
  h1{margin:0 0 6px;font-size:22px} h2{margin:0 0 10px;font-size:16px}
  .warn{background:#fef2f2;border-left:4px solid #dc2626;padding:10px 12px;font-size:13px;font-weight:700;color:#991b1b;margin-top:10px}
  .grid{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}
  .box{border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center}
  .box span{display:block;font-size:11px;color:#64748b;text-transform:uppercase}
  .box strong{font-size:20px}
  table{width:100%;border-collapse:collapse;font-size:12.5px}
  th,td{border-bottom:1px solid #e2e8f0;padding:7px 8px;text-align:left;vertical-align:top}
  th{color:#475569;font-size:11px;text-transform:uppercase}
  code{font-family:Consolas,monospace;font-size:12px}
</style>
</head>
<body><main>
<header>
  <h1>Apps66 Amazon Flat File Local Verification Receipt</h1>
  <div>Generated: ${escapeHtml(generatedAt)} | Rule Set: <code>${escapeHtml(context.ruleVersion)}</code> | Scope: ${escapeHtml(scopeLabel)} | ${escapeHtml(normLabel)}</div>
  <div class="warn">Structural browser-local preflight receipt only. Not an Amazon Seller Central acceptance prediction or certification.</div>
</header>
<section>
  <h2>Files &amp; SHA-256 Hashes</h2>
  <p><strong>Baseline:</strong> ${escapeHtml(baseline.sourceName)} (${escapeHtml(baseline.sheetName || 'Delimited')}) - <code>${escapeHtml(baseline.sourceHash)}</code></p>
  <p><strong>Corrected:</strong> ${escapeHtml(corrected.sourceName)} (${escapeHtml(corrected.sheetName || 'Delimited')}) - <code>${escapeHtml(corrected.sourceHash)}</code></p>
</section>
<section>
  <h2>Proof-of-Fix Totals</h2>
  <div class="grid">
    <div class="box"><span>Baseline</span><strong>${comparison.baselineTotal}</strong></div>
    <div class="box"><span>Corrected</span><strong>${comparison.correctedTotal}</strong></div>
    <div class="box"><span>Resolved</span><strong>${comparison.resolvedCount}</strong></div>
    <div class="box"><span>Removed SKUs</span><strong>${removedCount}</strong></div>
    <div class="box"><span>Remaining</span><strong>${comparison.remainingCount}</strong></div>
    <div class="box"><span>New</span><strong>${comparison.newCount}</strong></div>
  </div>
</section>
<section><h2>Resolved Findings (${comparison.resolvedCount})</h2><table><thead><tr><th>Code</th><th>Severity</th><th>SKU / Row</th><th>Message</th></tr></thead><tbody>${rowsHtml(comparison.resolved)}</tbody></table></section>
<section><h2>Findings From Removed SKUs (${removedCount})</h2><table><thead><tr><th>Code</th><th>Severity</th><th>SKU / Row</th><th>Message</th></tr></thead><tbody>${rowsHtml(removedList)}</tbody></table></section>
<section><h2>Remaining Findings (${comparison.remainingCount})</h2><table><thead><tr><th>Code</th><th>Severity</th><th>SKU / Row</th><th>Message</th></tr></thead><tbody>${rowsHtml(comparison.remaining)}</tbody></table></section>
<section><h2>New Findings (${comparison.newCount})</h2><table><thead><tr><th>Code</th><th>Severity</th><th>SKU / Row</th><th>Message</th></tr></thead><tbody>${rowsHtml(comparison.newFindings)}</tbody></table></section>
</main></body></html>`;
}

const overlongTitle = `Northstar Essential Tee - Black / L - ${'soft cotton apparel catalog title copy '.repeat(8)}`.slice(0, 208);

export const SAMPLE_CATALOG_TSV = [
  'template=Amazon apparel flat file',
  'marketplace=US',
  'seller_sku\tparent_child\tparent_sku\trelationship_type\tvariation_theme\tcolor_name\tsize_name\tbrand_name\tgtin\tgtin_type\tmain_image_url\ttitle\tprice\tquantity\tupdate_delete',
  'APP-TEE\tparent\t\t\tSizeColor\t\t\tNorthstar Apparel\t\t\t\tNorthstar Essential Tee\t29.99\t0\tUpdate',
  'APP-TEE-BLK-S\tchild\tAPP-TEE\tvariation\tSizeColor\tBlack\tS\tNorthstar Apparel\t012345678905\tUPC\thttps://cdn.example.com/catalog/app-tee-black-s.jpg\tNorthstar Essential Tee - Black / S\t29.99\t12\tUpdate',
  'APP-TEE-BLK-M\tChild\tAPP-TEE\tVARIATION\tSizeColor\t Black \tM\tNorthstar Apparel\t012345678905\tupc\t\tNorthstar Essential Tee - Black / M\t29.99\t12\tUpdate',
  `APP-TEE-BLK-L\tchild\tAPP-TEE\tvariation\tSizeColor\tBlack\tL\tNorthstar Apparel\t036000291453\tUPC\thttps://cdn.example.com/catalog/app-tee-black-l.jpg\t${overlongTitle}\t12.999\teight\tPublish`,
  'APP-TEE-RED-L\tchild\tAPP-TEE-RED\tvariation\tColorSize\tRed\tL\tNorthstar Apparel\t4006381333931\tEAN\thttps://cdn.example.com/catalog/app-tee-red-l.jpg\tNorthstar Essential Tee - Red / L\t24.00\t5\tUpdate',
  'APP-TEE\tparent\t\t\tColor\t\t\tNorthstar Apparel\t\t\t\tNorthstar Essential Tee duplicate parent\t\t\tUpdate',
  'APP-TEE-GRN-XL\tchild\t\tvariation\tSizeColor\tGreen\tXL\tNorthstar Apparel\t036000291452\tUPC\thttps://cdn.example.com/catalog/app-tee-green-xl.jpg\tNorthstar Essential Tee - Green / XL\t0\t-2\tUpdate',
  'APP-TEE-BLU-ONE\tchild\tAPP-TEE\tvariation\tMaterial\tBlue\tOne Size\tNorthstar Apparel\t\t\timages.example.com/blue.jpg\t\t\t\tUpdate',
].join('\n');

export const SAMPLE_FIXED_CATALOG_TSV = [
  'template=Amazon apparel flat file',
  'marketplace=US',
  'seller_sku\tparent_child\tparent_sku\trelationship_type\tvariation_theme\tcolor_name\tsize_name\tbrand_name\tgtin\tgtin_type\tmain_image_url\ttitle\tprice\tquantity\tupdate_delete',
  'APP-TEE\tparent\t\t\tSizeColor\t\t\tNorthstar Apparel\t\t\thttps://cdn.example.com/catalog/app-tee-parent.jpg\tNorthstar Essential Tee\t\t\tUpdate',
  'APP-TEE-BLK-S\tchild\tAPP-TEE\tvariation\tSizeColor\tBlack\tS\tNorthstar Apparel\t012345678905\tUPC\thttps://cdn.example.com/catalog/app-tee-black-s.jpg\tNorthstar Essential Tee - Black / S\t29.99\t12\tUpdate',
  'APP-TEE-BLK-M\tchild\tAPP-TEE\tvariation\tSizeColor\tBlack\tM\tNorthstar Apparel\t036000291452\tUPC\thttps://cdn.example.com/catalog/app-tee-black-m.jpg\tNorthstar Essential Tee - Black / M\t29.99\t12\tUpdate',
  'APP-TEE-BLK-L\tchild\tAPP-TEE\tvariation\tSizeColor\tBlack\tL\tNorthstar Apparel\t042100005264\tUPC\thttps://cdn.example.com/catalog/app-tee-black-l.jpg\tNorthstar Essential Tee - Black / L\t29.99\t8\tUpdate',
  'APP-TEE-RED-L\tchild\tAPP-TEE\tvariation\tSizeColor\tRed\tL\tNorthstar Apparel\t4006381333931\tEAN\thttps://cdn.example.com/catalog/app-tee-red-l.jpg\tNorthstar Essential Tee - Red / L\t24.00\t5\tUpdate',
  'APP-TEE-GRN-XL\tchild\tAPP-TEE\tvariation\tSizeColor\tGreen\tXL\tNorthstar Apparel\t012345678912\tUPC\thttps://cdn.example.com/catalog/app-tee-green-xl.jpg\tNorthstar Essential Tee - Green / XL\t29.99\t10\tUpdate',
  'APP-TEE-BLU-ONE\tchild\tAPP-TEE\tvariation\tSizeColor\tBlue\tOne Size\tNorthstar Apparel\t012345678929\tUPC\thttps://cdn.example.com/catalog/app-tee-blue-one.jpg\tNorthstar Essential Tee - Blue / One Size\t29.99\t6\tUpdate',
].join('\n');
