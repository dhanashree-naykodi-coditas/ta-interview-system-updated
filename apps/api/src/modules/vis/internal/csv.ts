/** Characters that make a spreadsheet read a cell as a formula (EC-SEC-06, CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One RFC 4180 line: quoted when needed, and any cell that could run as a formula gets a leading apostrophe. */
export function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const csvLine = (cells: readonly (string | number | null | undefined)[]): string =>
  `${cells.map(csvCell).join(',')}\r\n`;
