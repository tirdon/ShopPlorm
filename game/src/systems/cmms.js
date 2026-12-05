// CMMS: assets, breakdowns, work orders, preventive maintenance, spare parts.
import { ASSETS, A, FAULTS, PMS, PARTS, STEP_TEXT, BAD_STEPS, SAFETY_STEPS } from '../data/catalog.js';
import { G, nextId, hasPerk } from '../core/state.js';
import { randi, pick, shuffle, sample } from '../core/rng.js';
import { toast, sfx, changed } from '../core/bus.js';
import { postCardSpend } from '../fin/close.ts';
import { fmtTime, clamp } from '../core/util.js';
import { spoil } from './inventory.js';

export const WO_PRIO = { freezer: 'Emergency', cooler: 'Emergency', hvac: 'High', door: 'High', conveyor: 'Medium', lighting: 'High', coffee: 'Low' };
const PRIO_RANK = { Emergency: 0, High: 1, Medium: 2, Low: 3 };

export function initCMMS(day, mode) {
  const assets = {};
  for (const a of ASSETS) {
    assets[a.id] = {
      health: randi(45, 92), status: 'ok', fault: null, faultAt: null, wo: null,
      temp: a.type === 'freezer' ? -18 : a.type === 'cooler' ? 3 : null,
      spoilAcc: 0,
    };
  }
  const parts = {};
  for (const k of Object.keys(PARTS)) parts[k] = randi(0, 2);
  Object.assign(parts, { relay: Math.max(parts.relay, 1), fuse: Math.max(parts.fuse, 2), filter: Math.max(parts.filter, 1), descaler: Math.max(parts.descaler, 1) });
  if (day >= 3) parts[pick(['gasket', 'fanbelt', 'driver', 'fanmotor'])] = 0;
  G.cmms = { assets, wos: [], parts, partOrders: [] };
  if (mode === 'demo') return;
}

export const assetDown = id => G.cmms?.assets[id]?.status !== 'ok' && G.cmms?.assets[id]?.status != null;
export const assetFault = id => G.cmms.assets[id].fault;

export function triggerFault(assetId, faultKey, reporter = 'BMS alarm') {
  const st = G.cmms.assets[assetId];
  if (!st || st.status !== 'ok') return null;
  const def = A[assetId];
  st.status = 'fault'; st.fault = faultKey; st.faultAt = G.t;
  st.health = Math.min(st.health, 35);
  const f = FAULTS[faultKey];
  const wo = {
    id: nextId('WO'), type: 'CM', asset: assetId, task: faultKey, title: f.name,
    prio: WO_PRIO[def.type], status: 'open', createdAt: G.t, reporter, part: f.part,
  };
  G.cmms.wos.unshift(wo);
  st.wo = wo.id;
  G.kpi.faults++;
  const crit = wo.prio === 'Emergency' || wo.prio === 'High';
  toast(`${wo.id} ${def.name}: ${f.name}`, crit ? 'crit' : 'warn', { pin: `asset:${assetId}` });
  sfx(crit ? 'alarm' : 'chime');
  changed();
  return wo;
}

export function schedulePM(assetId, pmKey, due) {
  const pm = PMS[pmKey];
  const wo = {
    id: nextId('WO'), type: 'PM', asset: assetId, task: pmKey, title: pm.name,
    prio: 'Low', status: 'scheduled', createdAt: G.t, due, reporter: 'PM schedule', part: pm.part,
  };
  G.cmms.wos.push(wo);
  G.kpi.pmDue++;
  return wo;
}

export const activeWOs = () => G.cmms.wos.filter(w => w.status !== 'done')
  .sort((a, b) => PRIO_RANK[a.prio] - PRIO_RANK[b.prio] || a.createdAt - b.createdAt);
export const woFor = assetId => G.cmms.wos.find(w => w.asset === assetId && w.status !== 'done' && (w.type === 'CM' || G.t >= w.due - 240));
export const pmsDue = () => G.cmms.wos.filter(w => w.type === 'PM' && w.status !== 'done');

export function procedure(wo) {
  const def = wo.type === 'CM' ? FAULTS[wo.task] : PMS[wo.task];
  const steps = def.steps.slice();
  const bad = sample(BAD_STEPS, 2);
  const options = shuffle([...steps.map(k => ({ key: k, text: STEP_TEXT[k] })), ...bad.map(t => ({ key: 'bad', text: t }))]);
  return { steps, options, part: def.part };
}

export function startWO(wo) {
  if (wo.status === 'open' || wo.status === 'scheduled' || wo.status === 'overdue') {
    wo.status = 'in progress';
    wo.startedAt = G.t;
    changed();
  }
}

// result of choosing a step in the repair mini-game
export function checkStep(wo, steps, doneCount, key) {
  const expected = steps[doneCount];
  if (key === expected) return { ok: true };
  G.kpi.stepMistakes++;
  if (SAFETY_STEPS.includes(expected) && key !== 'bad') {
    G.kpi.safety++;
    sfx('error');
    return { ok: false, safety: true, msg: `Safety violation: ${STEP_TEXT[expected].toLowerCase()} must come first.` };
  }
  sfx('error');
  return { ok: false, msg: key === 'bad' ? 'That is not an acceptable step. Logged as a mistake.' : 'Out of order. Think about what has to happen before that.' };
}

export const hasPart = part => !part || (G.player.belt.parts[part] || 0) > 0;
export function usePart(part) {
  if (!part) return;
  G.player.belt.parts[part]--;
  if (G.player.belt.parts[part] <= 0) delete G.player.belt.parts[part];
}

export function completeWO(wo) {
  const st = G.cmms.assets[wo.asset];
  wo.status = 'done';
  wo.doneAt = G.t;
  if (wo.type === 'CM') {
    st.status = 'ok'; st.fault = null; st.wo = null;
    st.health = Math.max(st.health, 78);
    G.kpi.faultsFixed++;
    G.kpi.mttrSum += G.t - st.faultAt;
    toast(`${wo.id} closed. ${A[wo.asset].name} back in service after ${Math.round(G.t - st.faultAt)} min.`, 'ok');
  } else {
    st.health = 100;
    st.pmDoneAt = G.t;
    G.kpi.pmDone++;
    if (G.t <= wo.due) G.kpi.pmOnTime++;
    toast(`${wo.id} PM complete on ${A[wo.asset].name}.`, 'ok');
  }
  sfx('success');
  changed();
}

export function takePart(part) {
  if ((G.cmms.parts[part] || 0) <= 0) return false;
  G.cmms.parts[part]--;
  G.player.belt.parts[part] = (G.player.belt.parts[part] || 0) + 1;
  sfx('click');
  changed();
  return true;
}
export function returnParts() {
  for (const [k, n] of Object.entries(G.player.belt.parts)) G.cmms.parts[k] = (G.cmms.parts[k] || 0) + n;
  G.player.belt.parts = {};
  changed();
}

export function orderPart(part) {
  const cost = PARTS[part].cost;
  if (cost > G.proc.budget - G.proc.spent) return { ok: false, msg: 'Over budget.' };
  G.proc.spent += cost;
  postCardSpend(6100, cost, `Express part: ${PARTS[part].name}`);
  const eta = G.t + 45;
  G.cmms.partOrders.push({ part, eta });
  toast(`Express part ordered: ${PARTS[part].name}, arriving ${fmtTime(eta)}`, 'ok');
  sfx('chime');
  changed();
  return { ok: true };
}

export function onMinuteCMMS(t) {
  const K = G.kpi;
  let down = 0;
  for (const a of ASSETS) {
    const st = G.cmms.assets[a.id];
    st.health = clamp(st.health - 0.025, 0, 100);
    if (st.status !== 'ok') down++;
    if (a.type === 'freezer' || a.type === 'cooler') tickTemp(a, st);
  }
  K.downMinutes += down;
  K.assetMinutes += ASSETS.length;
  // environment
  const hvac = G.cmms.assets['HVAC-1'].status !== 'ok';
  G.env.storeTemp = clamp(G.env.storeTemp + (hvac ? 0.07 : -0.12), 21, 29.5);
  G.env.light = G.cmms.assets['LP-1'].status !== 'ok' ? 0.45 : 1;
  G.env.doorStuck = G.cmms.assets['DR-1'].status !== 'ok';
  // PM due / overdue
  for (const wo of G.cmms.wos) {
    if (wo.type === 'PM' && wo.status === 'scheduled' && t === wo.due - 60) toast(`${wo.id} PM due at ${fmtTime(wo.due)}: ${wo.title} on ${A[wo.asset].name}`, 'info', { pin: `asset:${wo.asset}` });
    if (wo.type === 'PM' && (wo.status === 'scheduled') && t > wo.due) { wo.status = 'overdue'; toast(`${wo.id} is overdue: ${wo.title}`, 'warn'); }
  }
  // part deliveries
  for (const o of G.cmms.partOrders) {
    if (!o.done && t >= o.eta) {
      o.done = true;
      G.cmms.parts[o.part] = (G.cmms.parts[o.part] || 0) + 1;
      toast(`Courier dropped a ${PARTS[o.part].name} in the parts cabinet`, 'ok', { pin: 'parts' });
    }
  }
}

function tickTemp(a, st) {
  const freezer = a.type === 'freezer';
  const normal = freezer ? -18 : 3, max = freezer ? 4 : 14, rise = freezer ? 0.3 : 0.2;
  if (st.status !== 'ok') st.temp = Math.min(max, st.temp + rise);
  else st.temp = Math.max(normal, st.temp - 0.6);
  const danger = freezer ? st.temp > -10 : st.temp > 8;
  if (danger && st.status !== 'ok') {
    st.spoilAcc += 1;
    if (st.spoilAcc >= 4) {
      st.spoilAcc = 0;
      let lost = 0;
      for (const sku of a.skus) lost += spoil(sku, 1);
      if (lost && !st.warnedSpoil) { st.warnedSpoil = true; toast(`${a.name} too warm: stock is spoiling and being binned`, 'crit', { pin: `asset:${a.id}` }); }
    }
  }
}

export const repairSpeed = () => (hasPerk('tools') ? 0.7 : 1) * (G.player.energy < 25 ? 1.3 : 1);
export const stepName = k => STEP_TEXT[k] || k;
