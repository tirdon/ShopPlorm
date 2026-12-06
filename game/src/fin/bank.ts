// The bank statement and its reconciliation against the ledger (GDD section 5.5).
import { G } from '../core/state.ts';
import { randi, chance } from '../core/rng.ts';
import { toast, changed } from '../core/bus.ts';
import { post, balance } from './ledger.ts';
import { fmt, type Cents } from './money.ts';

export type LineKind = 'deposit' | 'settle' | 'payment' | 'fee' | 'unknown' | 'card' | 'cap';
export type BankAction = 'match' | 'post' | 'flag';

export interface StmtLine {
  id: string; t: number; desc: string; amount: Cents; kind: LineKind; ref?: string;
  correct: BankAction; action?: BankAction; ok?: boolean; fixedByOmar?: boolean;
}
interface Scheduled { at: number; kind: LineKind; amount: Cents; desc: string; ref?: string }

export interface BankState { open: Cents; lines: StmtLine[]; sched: Scheduled[]; seq: number }

export const ACTION_TEXT: Record<BankAction, string> = { match: 'Match to ledger', post: 'Post to ledger', flag: 'Flag to suspense' };
const CORRECT: Record<LineKind, BankAction> = { deposit: 'match', settle: 'match', payment: 'match', card: 'match', cap: 'match', fee: 'post', unknown: 'flag' };
/** Lines the ledger already holds when they reach the statement. */
const BOOKED: Record<LineKind, boolean> = { deposit: false, settle: true, payment: true, card: true, cap: true, fee: false, unknown: false };

export function newBank(open: Cents): BankState { return { open, lines: [], sched: [], seq: 0 }; }

/** Today's scheduled statement lines that do not come from the player's own actions. */
export function planBank(day: number, mode: string, depositInTransit: Cents) {
  if (mode === 'demo') return;
  const b = G.bank;
  const tutorial = mode === 'career' && day === 2;   // Omar's walkthrough needs these at fixed times
  if (depositInTransit > 0) b.sched.push({ at: tutorial ? 10 * 60 + 5 : randi(9 * 60 + 50, 10 * 60 + 15), kind: 'deposit', amount: depositInTransit, desc: 'Cash deposit, branch 0412' });
  b.sched.push({ at: tutorial ? 12 * 60 + 5 : randi(10 * 60 + 30, 11 * 60 + 40), kind: 'fee', amount: -1800, desc: 'Monthly account service charge' });
  if ((mode === 'quick' || day >= 3) && chance(0.5)) b.sched.push({ at: randi(11 * 60, 15 * 60), kind: 'unknown', amount: -randi(45, 120) * 100, desc: `Direct debit NORTHWIND LSG ${randi(1000, 9999)}` });
}

/** A line reaches the statement after `delay` minutes. */
export function bankLater(delay: number, kind: LineKind, amount: Cents, desc: string, ref?: string) {
  G.bank.sched.push({ at: G.t + delay, kind, amount, desc, ref });
}

export function onMinuteBank(m: number) {
  const b = G.bank;
  const due = b.sched.filter(s => s.at <= m);
  if (due.length) {
    b.sched = b.sched.filter(s => s.at > m);
    for (const s of due) {
      b.lines.push({ id: `BL-${++b.seq}`, t: m, desc: s.desc, amount: s.amount, kind: s.kind, ref: s.ref, correct: CORRECT[s.kind] });
    }
    changed();
  }
  if (m === 12 * 60 || m === 16 * 60) settleCards();
}

/** The card processor pays out card and phone takings, less its 1.8% fee. */
export function settleCards() {
  const gross = balance(G.gl, 1020);
  if (gross <= 0) return;
  const fee = Math.round(gross * 0.018);
  const e = post(G.gl, G.t, 'card', 'Card settlement (1.8% fee)', { 1010: gross - fee, 6300: fee, 1020: -gross });
  G.bank.lines.push({ id: `BL-${++G.bank.seq}`, t: G.t, desc: `PlormPay settlement ${e.id}`, amount: gross - fee, kind: 'settle', ref: e.id, correct: 'match' });
  toast(`Card settlement of ${fmt(gross - fee)} reached the bank`, 'info');
  changed();
}

/** The player's reconciliation decision on one statement line. */
export function reconcile(line: StmtLine, action: BankAction): { ok: boolean; msg: string } {
  if (line.action) return { ok: false, msg: 'Already reconciled.' };
  line.action = action;
  line.ok = action === line.correct;
  if (!line.ok) {
    const why = BOOKED[line.kind] ? 'the ledger already holds it, so it only needs matching'
      : line.kind === 'deposit' ? 'it is yesterday’s deposit, already in the ledger as cash in transit'
      : line.kind === 'fee' ? 'it is a known bank charge that the ledger does not have yet'
      : 'nobody recognises it, so it goes to suspense while the bank is asked';
    changed();
    return { ok: false, msg: `Not quite: ${why}. Omar will correct it at close.` };
  }
  applyCorrect(line);
  changed();
  return { ok: true, msg: action === 'flag' ? 'Flagged to suspense and queried with the bank.' : action === 'post' ? 'Posted to bank charges.' : 'Matched.' };
}

function applyCorrect(line: StmtLine) {
  if (line.kind === 'deposit') post(G.gl, G.t, 'bank', `${line.desc} cleared`, { 1010: line.amount, 1030: -line.amount });
  if (line.kind === 'fee') post(G.gl, G.t, 'bank', line.desc, { 6500: -line.amount, 1010: line.amount });
  if (line.kind === 'unknown') post(G.gl, G.t, 'bank', `${line.desc} (queried)`, { 2900: -line.amount, 1010: line.amount });
}

/** At close Omar fixes anything left unexplained, so the books still reconcile; each one costs score. */
export function omarFixes(): number {
  let n = 0;
  for (const l of G.bank.lines) {
    if (l.ok) continue;
    if (!l.fixedByOmar) { applyCorrect(l); l.fixedByOmar = true; n++; }
  }
  return n;
}

export function statementBalance(): Cents { return G.bank.open + G.bank.lines.reduce((s, l) => s + l.amount, 0); }

/** Statement balance, items the ledger does not have yet, payments not on the statement yet, ledger balance. */
export function reconSummary() {
  const statement = statementBalance();
  const unbooked = G.bank.lines.filter(l => !BOOKED[l.kind] && !l.ok && !l.fixedByOmar).reduce((s, l) => s + l.amount, 0);
  const inTransit = G.bank.sched.filter(s => BOOKED[s.kind]).reduce((s, x) => s + x.amount, 0);
  const ledger = balance(G.gl, 1010);
  return { statement, unbooked, inTransit, ledger, difference: statement - unbooked + inTransit - ledger };
}

export const openLines = () => G.bank.lines.filter(l => !l.action);
