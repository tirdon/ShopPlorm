// ITSM: configuration items, incidents with ITIL priority + SLA, service requests, problems, knowledge base.
import { CIS, CI, INCIDENTS, PRIORITY, SLA, STAFF, PW_RESETS, RCA, IT_ACTIONS, SUPPLIES } from '../data/catalog.js';
import { G, CAREER, nextId, hasPerk } from '../core/state.js';
import { toast, sfx, changed } from '../core/bus.js';
import { postCardSpend } from '../fin/close.ts';
import { fmtTime } from '../core/util.js';

export const LANE_NAME = { 1: 'Lane 1', 2: 'Lane 2' };

export function initITSM() {
  const cis = {};
  for (const c of CIS) cis[c.id] = { status: 'ok', effect: null, ticket: null, count: 0, fixed: !!CAREER.knownErrors[c.type] };
  G.itsm = { cis, tickets: [], problems: [], supplies: { paper: 2, cable: 1, reader: 1 } };
}

export const ciEffect = id => G.itsm?.cis[id]?.effect || null;
export const anyEffect = eff => !!G.itsm && Object.values(G.itsm.cis).some(c => c.effect === eff)
  || (eff === 'miaLock' && !!G.itsm?.tickets.some(t => t.effect === 'miaLock' && t.status !== 'resolved'));

function syncEnv() {
  G.env.network = ciEffect('SW-1') !== 'network';
  G.env.wifi = G.env.network && ciEffect('AP-1') !== 'wifi';
}
export const handheldOnline = () => G.env.wifi;

export function raiseIncident(tplKey, ciId, reporter = 'Monitoring') {
  const tpl = INCIDENTS[tplKey];
  const ci = G.itsm.cis[ciId];
  if (!tpl || !ci || ci.ticket) return null;
  const def = CI[ciId];
  const fill = s => s.replace('{ci}', ciId).replace('{lane}', LANE_NAME[def.lane] || 'the store');
  const pr = PRIORITY[tpl.impact + tpl.urgency];
  const t = {
    id: nextId('INC'), kind: 'incident', tpl: tplKey, ci: ciId, title: fill(tpl.title), desc: fill(tpl.desc),
    trueImpact: tpl.impact, trueUrgency: tpl.urgency, truePriority: pr, priority: null, triaged: false,
    status: 'new', createdAt: G.t, due: G.t + SLA[pr], attempts: 0, breached: false, notes: [], reporter,
    fix: tpl.fix, supply: tpl.supply || null, options: tpl.options, signs: tpl.signs, kb: tpl.kb, remote: !!tpl.remote,
  };
  G.itsm.tickets.unshift(t);
  ci.status = 'down'; ci.effect = tpl.effect; ci.ticket = t.id; ci.count++;
  G.kpi.incidents++;
  syncEnv();
  toast(`${t.id} ${t.title}`, pr <= 2 ? 'crit' : 'warn', { pin: `ci:${ciId}` });
  sfx(pr === 1 ? 'alarm' : 'chime');
  changed();
  return t;
}

export function raiseRequest(idx) {
  const r = PW_RESETS[idx];
  const emp = STAFF.find(s => s.id === r.who);
  const pr = PRIORITY[r.impact + r.urgency];
  const t = {
    id: nextId('SR'), kind: 'request', tpl: 'pwReset', ci: null,
    title: `Password reset: ${emp.name.split(' ')[0]} locked out`,
    desc: `${emp.name.split(' ')[0]} (${emp.role.toLowerCase()}) is locked out of ${r.system} after three wrong PINs. ${r.note}`,
    who: r.who, hint: `${emp.name.split(' ')[0]}, ${emp.role.toLowerCase()}, ${emp.dept}`,
    trueImpact: r.impact, trueUrgency: r.urgency, truePriority: pr, priority: null, triaged: false,
    status: 'new', createdAt: G.t, due: G.t + SLA[pr], attempts: 0, breached: false, notes: [], reporter: emp.name,
    effect: r.effect, remote: true,
  };
  G.itsm.tickets.unshift(t);
  G.kpi.incidents++;
  toast(`${t.id} ${t.title}`, pr <= 2 ? 'crit' : 'info');
  sfx('chime');
  changed();
  return t;
}

export function raiseSecurity() {
  const t = {
    id: nextId('INC'), kind: 'security', tpl: 'phish', ci: 'PC-1',
    title: 'Possible credential theft: your account',
    desc: 'You entered your password on a fake payroll page. Reset it and sign out every session before anyone uses it.',
    trueImpact: 'H', trueUrgency: 'H', truePriority: 1, priority: null, triaged: false,
    status: 'new', createdAt: G.t, due: G.t + SLA[1], attempts: 0, breached: false, notes: [], reporter: 'Security monitoring', remote: true,
  };
  G.itsm.tickets.unshift(t);
  G.kpi.incidents++;
  toast(`${t.id} ${t.title}`, 'crit');
  sfx('alarm');
  changed();
  return t;
}

export const openTickets = () => G.itsm.tickets.filter(t => t.status !== 'resolved')
  .sort((a, b) => (a.priority ?? a.truePriority + 0.5) - (b.priority ?? b.truePriority + 0.5) || a.due - b.due);
export const ticketById = id => G.itsm.tickets.find(t => t.id === id);
export const ticketForCI = ciId => G.itsm.tickets.find(t => t.ci === ciId && t.status !== 'resolved' && t.kind === 'incident');

export function triage(t, impact, urgency) {
  const p = PRIORITY[impact + urgency];
  t.triaged = true;
  t.impact = impact; t.urgency = urgency;
  G.kpi.triaged++;
  const ok = p === t.truePriority;
  if (ok) { G.kpi.triageCorrect++; t.notes.push(`${fmtTime(G.t)} Triaged as P${p}.`); }
  else t.notes.push(`${fmtTime(G.t)} You set P${p}. Service desk lead corrected it to P${t.truePriority}.`);
  t.priority = t.truePriority;
  if (t.status === 'new') t.status = 'assigned';
  sfx(ok ? 'success' : 'error');
  changed();
  return { ok, p, truth: t.truePriority };
}

export const needsSupply = t => t.supply && !(G.player.belt.supplies[t.supply] > 0);

export function attemptFix(t, action) {
  if (t.status === 'resolved' || t.status === 'escalated') return { ok: false };
  if (action === 'vendor') {
    t.status = 'escalated';
    t.vendorAt = G.t + 60;
    G.kpi.escalated++;
    t.notes.push(`${fmtTime(G.t)} Escalated to vendor support.`);
    sfx('click');
    changed();
    return { ok: true, escalated: true };
  }
  if (action === t.fix && t.supply && !(G.player.belt.supplies[t.supply] > 0)) {
    return { ok: false, need: t.supply, msg: `You need a ${SUPPLIES[t.supply].name.toLowerCase()} from the IT supplies shelf in the office.` };
  }
  if (t.status === 'new' || t.status === 'assigned') t.status = 'in progress';
  if (action !== t.fix) {
    t.attempts++;
    G.kpi.wrongActions++;
    t.notes.push(`${fmtTime(G.t)} Tried: ${IT_ACTIONS[action]}. No change.`);
    sfx('error');
    changed();
    return { ok: false, msg: 'No change. The fault is still there. Check the knowledge base.' };
  }
  if (t.supply) {
    G.player.belt.supplies[t.supply]--;
    if (G.player.belt.supplies[t.supply] <= 0) delete G.player.belt.supplies[t.supply];
  }
  resolve(t, `${IT_ACTIONS[action]}.`);
  return { ok: true };
}

export function resolve(t, note) {
  t.status = 'resolved';
  t.resolvedAt = G.t;
  t.notes.push(`${fmtTime(G.t)} Resolved. ${note || ''}`);
  if (t.ci && G.itsm.cis[t.ci].ticket === t.id) Object.assign(G.itsm.cis[t.ci], { status: 'ok', effect: null, ticket: null });
  G.kpi.resolved++;
  if (t.attempts === 0 && !t.vendorAt) G.kpi.ftf++;
  if (G.t <= t.due) G.kpi.slaMet++;
  syncEnv();
  toast(`${t.id} resolved${G.t <= t.due ? ' within SLA' : ', SLA missed'}`, G.t <= t.due ? 'ok' : 'warn');
  sfx('success');
  changed();
}

export function resetPassword(t, empId) {
  if (empId !== t.who) {
    G.kpi.wrongReset++;
    t.attempts++;
    t.notes.push(`${fmtTime(G.t)} Reset the wrong account (${empId}). Security notified.`);
    toast(`You reset ${STAFF.find(s => s.id === empId)?.name}’s password by mistake. Logged as a security event.`, 'crit');
    sfx('error');
    changed();
    return false;
  }
  resolve(t, 'Identity verified, temporary PIN issued.');
  return true;
}

export function canRemoteFix(t) {
  if (t.kind === 'request' || t.kind === 'security') return true;
  return t.remote && hasPerk('remote');
}

export function onMinuteITSM(t) {
  for (const tk of G.itsm.tickets) {
    if (tk.status === 'resolved') continue;
    if (tk.status === 'escalated' && t >= tk.vendorAt) { resolve(tk, 'Vendor engineer fixed it remotely.'); continue; }
    if (!tk.breached && t > tk.due) {
      tk.breached = true;
      G.kpi.slaBreached++;
      toast(`${tk.id} breached its P${tk.truePriority} SLA`, 'crit', { pin: tk.ci ? `ci:${tk.ci}` : null });
    }
  }
}

// ---------- problem management
export function canRaiseProblem(ciId) {
  const c = G.itsm.cis[ciId];
  return c.count >= 2 && !c.fixed && !G.itsm.problems.some(p => p.ci === ciId && p.status === 'open');
}
export function raiseProblem(ciId) {
  const p = { id: nextId('PRB'), ci: ciId, type: CI[ciId].type, status: 'open', createdAt: G.t, tries: 0 };
  G.itsm.problems.unshift(p);
  sfx('click');
  changed();
  return p;
}
export const rcaOptions = p => RCA[p.type];
export function solveProblem(p, idx) {
  const [text, ok] = RCA[p.type][idx];
  p.tries++;
  if (!ok) { sfx('error'); changed(); return { ok: false, msg: 'The fix went in, but the same fault came back in testing. Try another root cause.' }; }
  p.status = 'resolved'; p.rootCause = text; p.resolvedAt = G.t;
  G.itsm.cis[p.ci].fixed = true;
  for (const c of CIS) if (c.type === p.type) G.itsm.cis[c.id].fixed = true;
  CAREER.knownErrors[p.type] = true;
  G.kpi.problemsFixed++;
  toast(`${p.id} closed. Known error fixed for every ${p.type} in the store.`, 'ok');
  sfx('success');
  changed();
  return { ok: true };
}

export function takeSupply(k) {
  if ((G.itsm.supplies[k] || 0) <= 0) return false;
  G.itsm.supplies[k]--;
  G.player.belt.supplies[k] = (G.player.belt.supplies[k] || 0) + 1;
  sfx('click');
  changed();
  return true;
}
export function orderSupply(k) {
  const cost = { paper: 4, cable: 9, reader: 60 }[k];
  if (cost > G.proc.budget - G.proc.spent) return { ok: false, msg: 'Over budget.' };
  G.proc.spent += cost;
  postCardSpend(6200, cost, `${SUPPLIES[k].name} from the regional IT store`);
  G.itsm.supplies[k] = (G.itsm.supplies[k] || 0) + 1;
  toast(`${SUPPLIES[k].name} restocked from the regional IT store`, 'ok');
  changed();
  return { ok: true };
}
