/** Celdas de los CSV que se descargan del panel (separados por punto y coma). */

/**
 * Escapa una celda. A los textos que Excel o Sheets tomarían por una fórmula (empiezan por =, +, -,
 * @ o un tabulador) se les pone un apóstrofo delante; los números, también negativos, no cambian.
 */
export function csvCell(v: unknown): string {
  const s = String(v ?? '');
  const safe = /^\s*[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
