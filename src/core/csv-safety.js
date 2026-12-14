// CSV formula-injection neutralization for customer-facing spreadsheet output.
//
// A cell whose text starts with =, +, - or @ (optionally after leading
// spaces/tabs) can be executed as a formula when the customer opens the
// cleaned CSV in Excel/Sheets. Prefixing a single quote forces the cell to
// be treated as plain text (OWASP CSV Injection guidance). Only string
// cells are touched: real numbers/booleans keep their exact value, so a
// legitimate negative number is never mangled.
export function neutralizeCsvFormula(value) {
  if (typeof value !== 'string') return value;
  return /^[ \t]*[=+\-@]/.test(value) ? "'" + value : value;
}
