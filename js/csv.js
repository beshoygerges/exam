// CSV export helpers. Cells that start like a spreadsheet formula are prefixed so Excel/Sheets treat them as text.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvSafe(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return FORMULA_START.test(s) ? "'" + s : s;
}

export function toCsv(headers, rows) {
  const esc = (v) => '"' + csvSafe(v).replace(/"/g, '""') + '"';
  return '﻿' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
