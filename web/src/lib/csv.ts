/**
 * A CSV file's text. Spreadsheets save UTF-8 ("CSV UTF-8") or, Excel's default on Windows,
 * Windows-1252; bytes that are not valid UTF-8 are read as Windows-1252, so names keep their
 * accents instead of turning into replacement characters.
 */
export function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Reads CSV text (RFC 4180): quoted cells may hold commas, line breaks and doubled quotes. A
 * leading byte-order mark is dropped, CRLF and LF both end a line, and lines with nothing but
 * spaces and commas are skipped.
 */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith('﻿') ? text.slice(1) : text;
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim() !== '')) table.push(row);
    row = [];
    cell = '';
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source.charAt(i);
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\r' && source[i + 1] === '\n') {
      endRow();
      i += 1;
    } else if (char === '\n' || char === '\r') {
      endRow();
    } else {
      cell += char;
    }
  }
  if (cell !== '' || row.length > 0) endRow();
  return table;
}

const quote = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** Writes rows as CSV with CRLF line endings, quoting only the cells that need it. */
export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(quote).join(',') + '\r\n').join('');
}
