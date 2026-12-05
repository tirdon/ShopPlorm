// Mail: manager briefings, tutorial notes, memos and the occasional phishing attempt.
import { G } from '../core/state.ts';
import { toast, sfx, changed } from '../core/bus.ts';
import { pick } from '../core/rng.ts';
import { fmtDate, gameDate, fmtTime } from '../core/util.ts';
import { raiseSecurity } from './itsm.ts';
import type { Objective } from './review.ts';
import type { Invoice } from '../fin/ap.ts';
import type { Trade } from '../markets/wallet.ts';

export type MailKind = 'normal' | 'phish' | 'bec' | 'confidential';
export type MemoKind = 'break' | 'close' | 'miaBreak' | 'knownIssue';
/** A message to send. silent: no toast. inv: the invoice a BEC mail goes with. */
export interface Letter { from: string; subject: string; body: string[]; tag?: string; kind?: MailKind; silent?: boolean; inv?: string; link?: string }
export interface Mail extends Letter { id: string; t: number; read: boolean; kind: MailKind; reported?: boolean; clicked?: boolean }

export function initMail(): void { G.mail = []; }

export function sendMail(m: Letter): Mail {
  const mail: Mail = { id: `M${G.mail.length + 1}`, t: G.t, read: false, kind: 'normal', ...m };
  G.mail.unshift(mail);
  if (!m.silent) {
    toast(`New mail from ${mail.from.split(' <')[0]}: ${mail.subject}`, 'mail', { mail: mail.id });
    sfx('chime');
  }
  changed();
  return mail;
}
export const unread = () => (G.mail || []).filter(m => !m.read).length;

const DANA = 'Dana Reyes <dana.reyes@plormmart.com>';
const HR = 'People Team <people@plormmart.com>';
const IT = 'IT Service Desk <servicedesk@plormmart.com>';
const MIA = 'Mia Santos <mia.santos@plormmart.com>';
export const OMAR = 'Omar Haddad <omar.haddad@plormmart.com>';
const COMPLIANCE = 'Compliance Office <compliance@plormmart.com>';

export function welcomeMail(): void {
  sendMail({
    from: DANA, subject: 'Welcome to PlormMart!', tag: 'welcome',
    body: [
      'Welcome aboard! Today is your onboarding shift, and you will touch every system we run before 17:00.',
      'First, clock in at the time clock here in the office. Then head to Lane 1: Mia runs Lane 2 and could use a hand.',
      'Tags floating over the store show who needs you. Click a tag, or anything in the store, and you will walk there.',
      'The guide card at the top left always says what to do next. You have got this.',
    ],
  });
}

export function objectivesMail(objs: Objective[]): void {
  sendMail({
    from: DANA, subject: `Today’s priorities, ${fmtDate(gameDate(G.day))}`, tag: 'objectives',
    body: [
      G.day === 1 ? 'Your onboarding goals for today:' : 'Three things I will look at in your review tonight:',
      ...objs.map(o => `• ${o.text}`),
      'Lunch rush runs 11:30 to 13:30, after-work rush from 15:30. Plan your breaks around them.',
    ],
    silent: G.day === 1,
  });
}

export const TUTORIAL_MAILS: Record<string, { from: string; subject: string; body: string[] }> = {
  restock: {
    from: DANA, subject: 'Restocking 101 (WMS)',
    body: ['Whole Milk is almost gone. PlormOS → Inventory shows shelf, backroom and on-order stock for every item.',
      'Walk to the backroom racks, pick up a case of Whole Milk, carry it to the dairy cooler and press E to fill the shelf.',
      'Empty shelves cost us sales and annoy shoppers. Keep an eye on the red rows.'],
  },
  receive: {
    from: DANA, subject: 'The 10:30 truck (goods receipt)',
    body: ['The scheduled truck is at the loading dock, west side of the backroom.',
      'Count each line before you post the receipt. Suppliers short-ship more than you would think, and posting blind leaves phantom stock in the records.'],
  },
  repair: {
    from: 'Sam Okafor <sam.okafor@plormmart.com>', subject: 'Freezer alarm: your first work order (CMMS)',
    body: ['Freezer F-01 tripped its temperature alarm and the CMMS raised a work order automatically.',
      'The relay you need is in the parts cabinet in the backroom. Then go to F-01 and follow the procedure.',
      'Lock out the power before you touch anything inside. Every time. Frozen stock starts spoiling above −10 °C.'],
  },
  ticket: {
    from: IT, subject: 'Your first incident (ITSM)',
    body: ['Lane 1’s receipt printer just raised a ticket. In PlormOS → IT service, triage it: pick impact and urgency, and the priority follows.',
      'The knowledge base tells you the fix. Receipt rolls live on the IT supplies shelf in the office.',
      'Every priority has an SLA clock. P1 gets 40 minutes, P4 gets five hours.'],
  },
  po: {
    from: DANA, subject: 'Cola is out in the backroom (Purchasing)',
    body: ['We have no Cola left in the backroom. Raise a purchase order in PlormOS → Purchasing.',
      'Standard orders ride the next scheduled truck and are cheap. QuickShip Express arrives within the hour but costs more. Mind the daily budget.'],
  },
  desk: {
    from: DANA, subject: 'Service desk (CRM)',
    body: ['A customer is waiting at the service desk with a return. The policy card on the desk is the rulebook.',
      'Refund, store credit or decline: follow the policy even when the customer is lovely. Especially then.'],
  },
  reset: {
    from: MIA, subject: 'Locked out of POS-2!!',
    body: ['Typed my PIN wrong three times and now Lane 2 is locked. IT logged a request for me.',
      'Can you reset it from PlormOS → IT service? They make you confirm it is really me, there are two Mias here.'],
  },
};
export function tutorialMail(key: string): void { sendMail({ ...TUTORIAL_MAILS[key], tag: `tut-${key}` }); }

// Day 2: Omar from Finance shows you the back office.
export const OMAR_MAILS: Record<string, { subject: string; body: string[]; silent?: boolean }> = {
  hello: {
    subject: 'Back office day: I’m your guide today', silent: true,
    body: ['Hi, I’m Omar from Finance. Today you learn the other half of the store: the money.',
      'Everything you do on the floor already posts to the ledger: every sale, every case of milk, every refund. PlormOS → Ledger shows the journal.',
      'Posting in Ledger and Finance needs the back-office PC in the office. Your handheld shows them read-only.'],
  },
  ap: {
    subject: 'Your first supplier invoice (three-way match)',
    body: ['Plorm Distribution invoiced yesterday’s delivery. Open PlormOS → Ledger → AP inbox at the back-office PC.',
      'Compare three documents: what we ordered (PO), what we received (goods receipt) and what they bill (invoice).',
      'If all three agree, approve it. Approved invoices join the payment run.'],
  },
  bank: {
    subject: 'Yesterday’s takings reached the bank',
    body: ['The cash deposit from yesterday’s cash-up is on the bank statement now. Finance → Bank.',
      'The ledger already holds it as a deposit in transit, so the right action is to match it. Post only what the ledger does not have yet; flag what nobody recognises.'],
  },
  quotes: {
    subject: 'Coffee just jumped: buy smart',
    body: ['Frost in the coffee regions: the COFFEE index is up about 6%. Markets → Commodities shows it live.',
      'Ground coffee runs low by the afternoon. In Purchasing, request quotes: Plorm Distribution fixed its price at 09:00 and passes on only half of market moves, Harbor Wholesale prices live, QuickShip is fast and dear.',
      'Order from the best quote for what you need, and mind your approval limit.'],
  },
  settle: {
    subject: 'Card money and a bank charge',
    body: ['At 12:00 the card processor paid out the morning’s card takings, less its 1.8% fee: match that line.',
      'The monthly service charge is on the statement too. The ledger does not have it yet, so post it.'],
  },
  payrun: {
    subject: 'Payment run before 15:00',
    body: ['Finance → Payments lists the approved invoices. Plorm Distribution gives 2% off if we pay within 10 days: take every discount that ends today.',
      'Pay anything overdue, too. Keep at least $2,000 in the bank, and remember the bank’s cutoff is 15:00.'],
  },
  mismatch: {
    subject: 'This one does not match',
    body: ['A new invoice is in the AP inbox and something is off. Check price and quantity line by line against the PO and the receipt.',
      'Contract prices are contract prices: if the price is over by more than 2%, dispute it. Short deliveries get short-paid. Duplicates get rejected.'],
  },
  espp: {
    subject: 'Own a piece of the company',
    body: ['The ticker board in the break room shows PlormEx live, PLRM included. The store’s results move our share price.',
      'Join the employee share plan (ESPP) there: 10% of your gross pay buys PLRM at 15% below the closing price, every pay day.',
      'One rule matters more than any other: never trade on confidential information.'],
  },
  cashup: {
    subject: 'Cash-up, then the safe',
    body: ['Doors are locked. When the last shopper is gone, use Lane 1 to count the drawer: count each note and coin.',
      'The drawer should hold the $150 float plus cash sales, less cash refunds. Post the count, then carry the deposit bag to the safe in the office.'],
  },
  close: {
    subject: 'Close the day',
    body: ['Last step: Ledger → Close at the back-office PC. The checklist shows anything still open.',
      'Closing produces the trial balance, the P&L and the balance sheet, and moves today’s profit into retained earnings. Then clock out.'],
  },
};
export function omarMail(key: string): void { sendMail({ from: OMAR, ...OMAR_MAILS[key], tag: `omar-${key}` }); }

/** A business-email-compromise attempt that goes with a supplier invoice. */
export function becMail(inv: Invoice, supplierName: string): void {
  const bc = inv.bankChange;
  if (!bc) return;
  sendMail({
    from: `${supplierName} Accounts <${bc.from}>`, kind: 'bec', inv: inv.id,
    subject: `URGENT: new bank details for invoice ${inv.ref}`,
    body: [`Please note we have changed banks. Pay invoice ${inv.ref} and all future invoices to account ${bc.acct}.`,
      'Our old account is closed and payments to it will be returned. Please update your records today.',
      'Kind regards, Accounts Receivable'],
  });
}

export function insiderMail(label: string, until: number): void {
  sendMail({
    from: DANA, kind: 'confidential', subject: 'CONFIDENTIAL: do not forward',
    body: [`Strictly between us until the announcement at ${fmtTime(until)}: ${label}.`,
      'Head office wants store managers ready for questions from staff. You are on the insider list from now on.',
      'Insider list means: no trading in the companies involved until the news is public.'],
  });
}

export function complianceMail(tr: Trade): void {
  sendMail({
    from: COMPLIANCE, kind: 'normal', subject: `Your ${tr.ticker} trade was reversed`,
    body: [`You traded ${tr.ticker} while on the insider list for confidential news about it. That is insider dealing.`,
      `The trade has been cancelled and a fine of $${((tr.fine ?? 0) / 100).toFixed(2)} taken from your account. This goes on your review.`],
  });
}

export function memo(kind: MemoKind): void {
  if (kind === 'break') sendMail({ from: HR, subject: 'Reminder: take your break', body: ['Shifts over six hours include a 30-minute break between 11:00 and 15:00.', 'Use the table in the break room. The coffee machine is next to it.'] });
  if (kind === 'close') sendMail({ from: DANA, subject: 'Closing at 17:00', body: ['Doors lock at 17:00. Finish the shoppers in store, then clock out at the time clock.'] });
  if (kind === 'miaBreak') sendMail({ from: MIA, subject: 'Lunch 12:30–12:50', body: ['Heading to lunch at 12:30, Lane 2 will be closed for 20 minutes.', 'Can you open Lane 1 so the queue does not pile up? Thanks!'] });
  if (kind === 'knownIssue') sendMail({ from: IT, subject: 'Tip: repeat incidents are problems', body: ['When the same device fails twice in a day, raise a Problem from the CMDB tab in IT service.', 'Find the root cause once and the fault stops coming back, here and in future shifts.'] });
}

const PHISH = [
  { from: 'Payroll Team <payroll@plormmart-hr.co>', subject: 'ACTION REQUIRED: your December pay is on hold', body: ['Your payroll profile failed verification.', 'Confirm your password within 1 hour or your salary will be delayed.'], link: 'Verify my account' },
  { from: 'IT Helpdesk <it-support@plorm-mart.help>', subject: 'Mailbox full: re-validate to keep receiving mail', body: ['Your mailbox is 99% full and will stop receiving messages today.', 'Re-validate your account to get 50 GB of free space.'], link: 'Re-validate now' },
  { from: 'Dana Reyes <dana.reyes.manager@gmail.com>', subject: 'Quick favour, need it now', body: ['In a meeting with regional, can’t talk.', 'Log in to the gift card portal for me and send me the codes. I’ll explain later.'], link: 'Open gift card portal' },
];
export function phishMail(): void {
  const p = pick(PHISH);
  sendMail({ ...p, kind: 'phish' });
}

export function reportPhish(m: Mail): void {
  if (m.reported || m.clicked) return;
  m.reported = true;
  if (m.kind === 'phish') {
    G.kpi.phishReported++;
    toast('Reported. IT blocked the sender and thanked you.', 'ok');
    sfx('success');
  } else if (m.kind === 'bec') {
    G.kpi.phishReported++;
    toast('Reported. IT confirms a look-alike domain: report that invoice as fraud in Ledger → AP inbox.', 'ok');
    sfx('success');
  } else {
    toast('Reported, but that one was genuine. No harm done.', 'info');
  }
  changed();
}
export function clickLink(m: Mail): void {
  if (m.clicked || m.reported) return;
  m.clicked = true;
  if (m.kind === 'phish') {
    G.kpi.phishClicked++;
    toast('That page was fake. Your password may be stolen.', 'crit');
    raiseSecurity();
  }
  changed();
}
export const mailTime = (m: Mail): string => fmtTime(m.t);
