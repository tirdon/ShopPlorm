// HR: time clock, breaks, energy, training courses and payroll.
import { COURSES } from '../data/catalog.ts';
import { G, CFG, CAREER, level, saveCareer } from '../core/state.ts';
import { toast, sfx, changed } from '../core/bus.ts';
import { fmtTime, clamp } from '../core/util.ts';
import { assetDown } from './cmms.ts';
import { postPayroll } from '../fin/close.ts';

export interface Break { start: number; end: number }
export interface HrState {
  clockIn: number | null; clockOut: number | null;
  late: number;               // minutes late clocking in
  breaks: Break[]; onBreak: Break | null; coffees: number;
}

export function initHR(): void {
  G.hr = { clockIn: null, clockOut: null, late: 0, breaks: [], onBreak: null, coffees: 0 };
}

export function clockIn(): void {
  if (G.hr.clockIn != null) return;
  G.hr.clockIn = G.t;
  G.hr.late = Math.max(0, Math.round(G.t - CFG.OPEN));
  G.kpi.late = G.hr.late;
  toast(G.hr.late ? `Clocked in ${fmtTime(G.t)}, ${G.hr.late} min late.` : `Clocked in at ${fmtTime(G.t)}. Have a good shift!`, G.hr.late ? 'warn' : 'ok');
  sfx('beep');
  changed();
}

export function clockOut(): boolean {
  if (G.hr.clockIn == null || G.hr.clockOut != null) return false;
  G.hr.clockOut = G.t;
  if (G.t < CFG.CLOSE) G.kpi.earlyOut = true;
  postPayroll(workedHours(), wage());
  sfx('beep');
  changed();
  return true;
}

export const inBreakWindow = (t: number): boolean => t >= 11 * 60 && t <= 15 * 60;

export function startBreak(): void {
  if (G.hr.onBreak) return;
  G.hr.onBreak = { start: G.t, end: G.t + 30 };
  toast('On break for 30 minutes. The store keeps running without you.', 'info');
  changed();
}
export function endBreak(): void {
  const b = G.hr.onBreak; if (!b) return;
  const dur = G.t - b.start;
  G.hr.breaks.push({ start: b.start, end: G.t });
  if (dur >= 15 && inBreakWindow(b.start)) G.kpi.breakTaken = true; // policy: 11:00 to 15:00
  G.hr.onBreak = null;
  toast(`Back from a ${Math.round(dur)} min break.`, 'ok');
  changed();
}

export function coffee(): { ok: true } | { ok: false; msg: string } {
  if (assetDown('CM-1')) { sfx('error'); return { ok: false, msg: 'The coffee machine is out of order. Raise or check its work order.' }; }
  G.player.energy = clamp(G.player.energy + 25, 0, 100);
  G.hr.coffees++;
  sfx('success');
  changed();
  return { ok: true };
}

export function onMinuteHR(): void {
  const p = G.player;
  if (G.hr.onBreak) {
    p.energy = clamp(p.energy + 2, 0, 100);
    if (G.t >= G.hr.onBreak.end) endBreak();
    return;
  }
  if (G.hr.clockIn != null && G.hr.clockOut == null) p.energy = clamp(p.energy - (p.carry?.type === 'case' ? 0.2 : 0.11), 0, 100);
}

export const workedHours = (): number => {
  if (G.hr.clockIn == null) return 0;
  const end = G.hr.clockOut ?? G.t;
  const breaks = G.hr.breaks.reduce((s, b) => s + (b.end - b.start), 0);
  return Math.max(0, (end - G.hr.clockIn - Math.max(0, breaks - 30)) / 60);
};

export function completeCourse(id: string, score: number): boolean {
  const c = COURSES.find(x => x.id === id);
  if (!c) return false;
  const passed = score >= c.qs.length - 1;
  if (passed && !CAREER.training[id]) {
    CAREER.training[id] = { at: G.day, score };
    CAREER.xp += c.xp;
    saveCareer();
    toast(`Certificate earned: ${c.title} (+${c.xp} XP)`, 'ok');
    sfx('success');
  }
  changed();
  return passed;
}

export const wage = () => level().wage;
