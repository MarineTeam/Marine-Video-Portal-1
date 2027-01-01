// CSV files for a spreadsheet. Pure.
//
// A cell a spreadsheet would read as a formula is prefixed with an apostrophe.
// Names, titles and audit details are typed by other people, and a cell such as
// =HYPERLINK(...) in a file an admin opens is a real way in.
const FORMULA = /^[=+\-@\t\r]/;

export function cell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value !== 'number' && FORMULA.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// The leading mark is what makes Excel read accented names as UTF-8.
export const toCsv = (header, rows) =>
  `\ufeff${[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
