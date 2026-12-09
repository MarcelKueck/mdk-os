/**
 * Minimal RFC 4180 CSV: quoted fields with separators, quotes and line breaks
 * inside, CRLF or LF line ends, an optional UTF-8 byte order mark.
 */

/** Comma or semicolon, whichever the header line uses more often outside quotes. */
export function detectDelimiter(text: string): "," | ";" {
  const firstLine = text.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === ",") commas++;
    else if (!quoted && ch === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

/** Parses CSV text into rows of fields. Empty lines are skipped. */
export function parseCsv(text: string, delimiter: string = detectDelimiter(text)): string[][] {
  const input = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;

  const endRow = () => {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
    field = "";
  };

  while (i < input.length) {
    const ch = input[i]!;
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      endRow();
      if (ch === "\r" && input[i + 1] === "\n") i++;
    } else {
      field += ch;
    }
    i++;
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

/**
 * One CSV field. Text that a spreadsheet would run as a formula (starting
 * with =, +, -, @ or a tab) is prefixed with an apostrophe.
 */
export function csvField(value: string | number | null | undefined, delimiter: string, { text = false } = {}): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /["\r\n]/.test(s) || s.includes(delimiter) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows to CSV with CRLF line ends, the format spreadsheets expect. */
export function toCsv(rows: string[][], delimiter: string): string {
  return rows.map((r) => r.join(delimiter)).join("\r\n") + "\r\n";
}
