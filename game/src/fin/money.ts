// Money in the books is integer cents, so every entry balances to the cent.
export type Cents = number;

export const cents = (dollars: number): Cents => Math.round(dollars * 100);
export const dollars = (c: Cents): number => c / 100;

/** $1,234.56 or -$1,234.56 */
export function fmt(c: Cents, opts: { sign?: boolean } = {}): string {
  const neg = c < 0;
  const abs = Math.abs(Math.round(c));
  const s = `$${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
  return neg ? `−${s}` : opts.sign && c > 0 ? `+${s}` : s;
}

/** Ledger style: credits in parentheses. */
export const fmtAcct = (c: Cents): string => (c < 0 ? `(${fmt(-c)})` : fmt(c));
