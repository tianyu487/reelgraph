/**
 * Measured data from CSV files. The numbers are kept exactly as written
 * (with the unit of their column), parsed strictly: a cell that is not a
 * number is an error naming its row and column, never a silent NaN or 0.
 */
import { parseUnit, UnitError } from '../expr';
import type { DataTable } from './types';

export class DataError extends Error {}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

interface Row {
  cells: string[];
  /** Line in the file (1-based) where the row starts. */
  line: number;
}

function parseRows(text: string, sep: string): Row[] {
  const rows: Row[] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else {
        if (c === '\n') line++;
        cell += c;
      }
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push({ cells: row, line: start });
      row = [];
      cell = '';
      start = ++line;
    } else cell += c;
  }
  if (quoted) throw new DataError(`CSV 第 ${start} 行的引号没有闭合`);
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push({ cells: row, line: start });
  }
  return rows.filter((r) => r.cells.some((c) => c.trim() !== ''));
}

/**
 * A table from the text of a CSV file with a header row.
 * `columns` gives the unit of every column used: { t: 's', x: 'cm' }.
 * Columns not listed are ignored. Lines starting with # are comments.
 */
export function csv(
  text: string,
  options: { columns: Record<string, string>; separator?: string; source?: string },
): DataTable {
  // comment lines become empty (and are skipped) so row numbers stay the file's line numbers
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map((l) => (l.trimStart().startsWith('#') ? '' : l)).join('\n');
  const sep = options.separator ?? (lines.split('\n')[0].includes('\t') ? '\t' : ',');
  const rows = parseRows(lines, sep);
  if (rows.length < 2) throw new DataError('CSV 至少要有表头和一行数据');
  const header = rows[0].cells.map((h) => h.trim());
  const twice = header.find((h, i) => h !== '' && header.indexOf(h) !== i);
  if (twice) throw new DataError(`CSV 表头里 "${twice}" 出现了两次（第 ${rows[0].line} 行）`);
  for (const r of rows.slice(1)) {
    if (r.cells.length !== header.length) {
      throw new DataError(`CSV 第 ${r.line} 行有 ${r.cells.length} 个值，表头有 ${header.length} 列`);
    }
  }
  const columns: DataTable['columns'] = {};
  for (const [name, unit] of Object.entries(options.columns)) {
    const col = header.indexOf(name);
    if (col < 0) throw new DataError(`CSV 里没有 "${name}" 这一列（表头是：${header.join('、')}）`);
    if (unit === 'text') {
      // names (groups, conditions): kept as written, for grouping only
      columns[name] = { unit, values: [], text: rows.slice(1).map((r) => r.cells[col].trim()) };
      continue;
    }
    if (typeof unit !== 'string')
      throw new DataError(`"${name}" 列的单位要写成字符串，例如 'cm'、'mV'；没有单位写 '1'，文字列写 'text'（现在写的是 ${JSON.stringify(unit)}）`);
    try {
      parseUnit(unit, { affine: true });
    } catch (err) {
      throw new DataError(`"${name}" 列的单位：${err instanceof UnitError ? err.message : err}`);
    }
    const values = rows.slice(1).map((r) => {
      const cell = r.cells[col].trim();
      if (!NUMBER.test(cell)) {
        throw new DataError(`CSV 第 ${r.line} 行 "${name}" 列不是数字："${cell}"`);
      }
      // 1e999 parses to Infinity: a number too large to hold is not a value that can be drawn
      if (!Number.isFinite(Number(cell))) throw new DataError(`CSV 第 ${r.line} 行 "${name}" 列的数太大，存不下："${cell}"`);
      return Number(cell);
    });
    columns[name] = { unit, values };
  }
  // each row's line in the file (comment and blank lines counted), for messages
  return { type: 'table', columns, ...(options.source ? { source: options.source } : {}), rows: rows.slice(1).map((r) => r.line) };
}
