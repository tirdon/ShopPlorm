// Mail: manager briefings, tutorial notes, memos and the occasional phishing attempt.
import { G } from '../core/state.js';
import { toast, sfx, changed } from '../core/bus.js';
import { pick } from '../core/rng.js';
import { fmtDate, gameDate, fmtTime } from '../core/util.js';
import { raiseSecurity } from './itsm.js';

export function initMail() { G.mail = []; }

export function sendMail(m) {
  const mail = { id: `M${G.mail.length + 1}`, t: G.t, read: false, kind: 'normal', ...m };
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

export function welcomeMail() {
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

export function objectivesMail(objs) {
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

export const TUTORIAL_MAILS = {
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
export function tutorialMail(key) { sendMail({ ...TUTORIAL_MAILS[key], tag: `tut-${key}` }); }

export function memo(kind) {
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
export function phishMail() {
  const p = pick(PHISH);
  sendMail({ ...p, kind: 'phish' });
}

export function reportPhish(m) {
  if (m.reported || m.clicked) return;
  m.reported = true;
  if (m.kind === 'phish') {
    G.kpi.phishReported++;
    toast('Reported. IT blocked the sender and thanked you.', 'ok');
    sfx('success');
  } else {
    toast('Reported, but that one was genuine. No harm done.', 'info');
  }
  changed();
}
export function clickLink(m) {
  if (m.clicked || m.reported) return;
  m.clicked = true;
  if (m.kind === 'phish') {
    G.kpi.phishClicked++;
    toast('That page was fake. Your password may be stolen.', 'crit');
    raiseSecurity();
  }
  changed();
}
export const mailTime = m => fmtTime(m.t);
