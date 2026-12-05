// ShopPlorm: boot, the shift lifecycle (title demo → shift → review) and the frame loop.
import { G, R, CFG, CAREER, loadCareer, saveCareer, newShift, hasPerk, level } from './core/state.ts';
import type { Career, Mode } from './core/state.ts';
import { on, emit, toast } from './core/bus.ts';
import { initAudio, setMuted, isMuted } from './core/audio.ts';
import { $ } from './core/util.ts';
import { P, PRODUCTS } from './data/catalog.ts';
import { PLAYER_START, LANES, USE } from './data/layout.ts';
import { initScene, webgpuPresents, setTimeOfDay, updateCamera, render, resize, camera, cam, gpu, scene, renderer, backendOf } from './world/scene.ts';
import { buildStore, updateStore } from './world/store.ts';
import { PL, initPlayer, placePlayer, updatePlayer, playerPos, stopWalking } from './world/player.ts';
import { initCustomers, clearCustomers, updateCustomers } from './world/customers.ts';
import { initStaff, updateStaff, resetStaff } from './world/staff.ts';
import { initPins, updatePins, clearPins } from './world/pins.ts';
import { initInventory, onMinuteInventory, pickCase, restock, returnToBack } from './systems/inventory.ts';
import { initProcurement, onMinuteProcurement } from './systems/procurement.ts';
import { initCMMS, onMinuteCMMS } from './systems/cmms.ts';
import { initITSM, onMinuteITSM } from './systems/itsm.ts';
import { initPOS, tickPOS, leaveLane } from './systems/pos.ts';
import { finishCustomer, adjustMood } from './systems/shopper.ts';
import { initHR, onMinuteHR, clockOut, endBreak } from './systems/hr.ts';
import { initCRM } from './systems/crm.ts';
import { initMail, sendMail, welcomeMail, objectivesMail } from './systems/mail.ts';
import { initGuide, tickGuide } from './systems/guide.ts';
import { planDay, onMinuteDirector } from './systems/director.ts';
import { pickObjectives, computeReview, applyReview } from './systems/review.ts';
import { initModals, closeModal, tickModal, tickAction, cancelAction } from './ui/dom.ts';
import { initHUD, updateHUD, clearToasts } from './ui/hud.ts';
import { initOS, closeOS, tickOS } from './ui/os.ts';
import './ui/apps/index.ts';
import { initInteract, updateInteract, refreshPins, currentPins, clearSpills, resolve, goto } from './ui/interact.ts';
import { initInput, updateInput } from './ui/input.ts';
import { openMenu, openHelp, openQuiz, openRCA, resetStations, closeMenu } from './ui/modals.ts';
import { initTitle, showTitle, hideTitle } from './ui/title.ts';
import { initReview, showReview, hideReview } from './ui/review.ts';
import { chance } from './core/rng.ts';
import { startCompute, compute } from './gpu/engine.ts';
import { isSoftwareAdapter } from './gpu/webgpu.ts';
import { initMarkets, onMinuteMarket, commitMarketDay } from './markets/market.ts';
import { planMarketDay } from './markets/news.ts';
import { onCompliance, wallet } from './markets/wallet.ts';
import { initFinance, closeDay } from './fin/close.ts';
import { onMinuteAp, onApMail } from './fin/ap.ts';
import { onMinuteBank } from './fin/bank.ts';
import { refreshForecast } from './fin/forecast.ts';
import { SUPPLIERS } from './fin/purchase.ts';
import { becMail, insiderMail, complianceMail } from './systems/mail.ts';
import { workedHours, wage } from './systems/hr.ts';

/** What a hot reload hands back: the snapshot taken in start. */
interface HotData { career?: Partial<Career> }
declare global {
  interface Window {
    /** The page host's hot-reload hooks, when it has them. */
    claude?: { hot?: { data?: HotData | null; ready?: (fn: (data: HotData | null) => void) => void; snapshot?: (fn: () => HotData) => void } };
    /** The ?debug test hook. */
    ShopPlorm?: Record<string, unknown>;
  }
}

let last = 0;
const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? { matches: false };
let pinT = 0;
let booted = false;
let sid = 0;   // shift id: async results (market steps, forecasts) from an earlier shift are dropped

// ------------------------------------------------------------------ shift lifecycle
function initSystems(day: number, mode: Mode): void {
  initMarkets(day, mode);
  initInventory(day, mode);
  initProcurement(day, mode);
  initCMMS(day, mode);
  initITSM();
  initPOS(mode);
  initHR();
  initCRM();
  initMail();
  initGuide(day, mode);
  G.spills = [];
}

/** The books and the market news, after the director has planned (and seeded) the day. */
function initBooks(day: number, mode: Mode): void {
  const fraudDay = mode !== 'demo' && (mode === 'quick' || day >= 3) && chance(0.4);
  initFinance(day, mode, fraudDay);
  planMarketDay(day, mode);
}

function resetWorld(): void {
  closeModal(true);
  closeMenu();
  closeOS();
  clearToasts();
  cancelAction();
  stopWalking();
  clearCustomers();
  clearSpills();
  clearPins();
  resetStations();
}

function startDemo(): void {
  newShift(1, 'demo');
  G.sid = ++sid;
  initSystems(1, 'demo');
  planDay(1, 'demo', 4242);
  initBooks(1, 'demo');
  placePlayer(LANES[1].sx, LANES[1].payZ);
  PL.heading = -Math.PI / 2;
  resetStaff();
  Object.assign(cam, { yaw: 0.65, pitch: 0.82, dist: innerWidth < 700 ? 36 : 31 });
  cam.want.set(-2, 0, 1.5);
  cam.target.copy(cam.want);
  setTimeOfDay(G.t, 1);
}

function enterTitle(): void {
  resetWorld();
  hideReview();
  startDemo();
  document.body.classList.remove('review-mode');
  document.body.classList.add('title-mode');
  showTitle();
}

function morningMail(day: number, mode: Mode): void {
  sendMail({
    from: 'Dana Reyes <dana.reyes@plormmart.com>', silent: true, tag: 'morning',
    subject: mode === 'quick' ? 'Quick shift: it is a busy one' : `Good morning! Day ${day}`,
    body: [
      mode === 'quick'
        ? 'No onboarding today. Clock in by 09:00, open Lane 1, and keep everything running until 17:00.'
        : `Day ${day} at PlormMart. Clock in by 09:00, open Lane 1, and keep the whole store running.`,
      'Lunch rush 11:30 to 13:30, after-work rush from 15:30. Take your 30-minute break between 11:00 and 15:00.',
      'PlormOS → Performance shows the live scorecard your review will use.',
    ],
  });
}

function startShift(mode: Exclude<Mode, 'demo'>): void {
  initAudio();
  resetWorld();
  hideTitle();
  hideReview();
  document.body.classList.remove('title-mode', 'review-mode');
  const day = mode === 'career' ? CAREER.day : 3;
  newShift(day, mode);
  G.sid = ++sid;
  initSystems(day, mode);
  planDay(day, mode);
  initBooks(day, mode);
  void refreshForecast();
  const objs = pickObjectives(day);
  if (mode === 'career' && day === 1) welcomeMail(); else morningMail(day, mode);
  objectivesMail(objs);
  placePlayer(PLAYER_START[0], PLAYER_START[1]);
  PL.heading = -Math.PI / 2;
  resetStaff();
  Object.assign(cam, { yaw: 0, pitch: 0.95, dist: innerWidth < 700 ? 25 : 21 });
  cam.want.set(PL.x, 0, PL.z);
  cam.target.copy(cam.want);
  setTimeOfDay(G.t, 1);
}

function endShift(): void {
  if (G.phase !== 'shift' || G.mode === 'demo') return;
  if (G.hr.onBreak) endBreak();
  if (G.hr.clockIn == null) G.kpi.late = CFG.CLOSE - CFG.OPEN;
  else if (G.hr.clockOut == null) clockOut();
  G.phase = 'review';
  closeModal(true);
  closeMenu();
  closeOS();
  clearToasts();
  cancelAction();
  stopWalking();
  const lvTitle = level().title;
  closeDay(false, workedHours(), wage());
  commitMarketDay();
  const r = computeReview();
  const res = applyReview(r);
  document.body.classList.add('review-mode');
  showReview(r, res, lvTitle);
}

function leoRestock(): void {
  const p = PRODUCTS.filter(x => G.inv[x.id].backActual > 0 && G.inv[x.id].shelf < x.cap)
    .sort((a, b) => G.inv[a.id].shelf / a.cap - G.inv[b.id].shelf / b.cap)[0];
  if (!p) return;
  const qty = pickCase(p.id);
  if (!qty) return;
  const moved = restock(p.id, qty);
  if (qty > moved) returnToBack(p.id, qty - moved);
  toast(`Leo restocked ${p.name} for you.`, 'info');
}

function onMinute(m: number): void {
  onMinuteMarket(m);
  onMinuteDirector(m);
  onMinuteInventory();
  onMinuteProcurement(m);
  onMinuteCMMS(m);
  onMinuteITSM(m);
  setTimeOfDay(m, G.env.light);
  if (G.mode === 'demo') {
    if (m >= 16 * 60) { clearCustomers(); startDemo(); }
    return;
  }
  onMinuteHR();
  onMinuteAp(m);
  onMinuteBank(m);
  const ins = G.mkt?.insider;
  if (ins && m === ins.from) insiderMail(ins.label, ins.until);
  if (m % 15 === 0 && m < CFG.LAST_ENTRY) void refreshForecast();
  if (m % 60 === 0 && hasPerk('leo')) leoRestock();
  if (m === CFG.OPEN) toast('09:00: doors open. PlormMart is trading.', 'info');
  if (m === CFG.CLOSE) toast('17:00: doors locked. Finish the last shoppers, then clock out.', 'info', { pin: 'timeclock' });
  if (m === CFG.CLOSE + 20) sweepStore();
  if (m >= CFG.AUTO_END) { toast('Dana clocked you out and sent you home.', 'info'); endShift(); }
}

/** 17:20: Dana walks out anyone still inside (a stalled register, say) so the cash-up and the close can happen. */
function sweepStore(): void {
  const left = R.customers.filter(c => !c.finished);
  if (!left.length) return;
  for (const c of left) {
    G.kpi.lostSales += c.basket.reduce((s, sku) => s + P[sku].price, 0);
    for (const sku of c.basket) returnToBack(sku, 1);
    c.basket.length = 0;
    adjustMood(c, -20, 'The store closed before I could pay.');
    leaveLane(c);
    finishCustomer(c, 'lost');
  }
  toast(`17:20: Dana walked out the last ${left.length > 1 ? `${left.length} shoppers` : 'shopper'}. Their baskets go back to the backroom.`, 'warn');
}

// ------------------------------------------------------------------ frame loop
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (!G.phase) return;
  const demo = G.mode === 'demo';
  const live = G.phase === 'shift';
  const focus = live && !demo && (R.modalOpen || R.osOpen);
  let k = 0;
  if (live) k = demo ? 1 : G.paused ? 0 : G.hr.onBreak ? 6 * G.speed : G.speed * (focus ? 0.25 : 1);
  const worldDt = dt * k;
  const dtMin = worldDt * CFG.MIN_PER_SEC;
  if (live && dtMin > 0) {
    const before = Math.floor(G.t);
    G.t += dtMin;
    for (let m = before + 1; m <= Math.floor(G.t); m++) {
      onMinute(m);
      if (G.phase !== 'shift' || Math.floor(G.t) < m) break;
    }
  }
  if (G.phase === 'shift') {
    updateInput(dt);
    if (demo || !G.paused) updatePlayer(dt);
    tickPOS(dtMin);
    updateCustomers(worldDt, dtMin);
    if (!demo) {
      if (!G.paused) tickAction(dt);
      tickModal(dt);
      tickOS();
      updateInteract();
      updateHUD();
    }
  }
  updateStaff(dt, worldDt);
  pinT += dt;
  if (pinT > 0.2) {
    pinT = 0;
    if (G.phase === 'shift' && !demo) tickGuide();
    refreshPins();
  }
  updatePins(currentPins());
  document.body.classList.toggle('slowmo', focus && !G.paused && !G.hr?.onBreak);
  document.body.classList.toggle('paused', live && !demo && !!G.paused);
  if (demo) { if (!calm.matches) cam.yaw += dt * 0.035; updateCamera(dt, null); } else updateCamera(dt, PL);
  updateStore(dt, worldDt, camera.position, demo ? null : playerPos());
  render();
}

// ------------------------------------------------------------------ boot
function wire(): void {
  on('speed', n => {
    if (G.phase !== 'shift' || G.mode === 'demo') return;
    if (n === 0) G.paused = true;
    else { G.paused = false; G.speed = n; }
  });
  on('mute', () => { setMuted(!isMuted()); CAREER.settings.muted = isMuted(); saveCareer(); });
  on('menu', () => { if (G.phase === 'shift' && G.mode !== 'demo') openMenu({ onQuit: enterTitle }); });
  on('ui:quiz', id => openQuiz(id));
  onApMail((_kind, inv) => becMail(inv, SUPPLIERS[inv.sup].name));
  onCompliance(tr => complianceMail(tr));
  on('market:news', n => {
    if (G.mode === 'demo' || n.id === 'N-results') return;
    toast(`${n.inst}: ${n.head}`, 'news', { pin: 'ticker' });
  });
  on('ui:rca', id => openRCA(id));
  on('shift:end', endShift);
  on('break:start', () => {
    stopWalking();
    cancelAction();
    placePlayer(USE.breakTable[0], USE.breakTable[1]);
    PL.heading = Math.PI;
  });
  $('#break').addEventListener('click', e => { if ((e.target as Element).closest('[data-brk]')) endBreak(); });
  window.addEventListener('resize', resize);
}

function fatal(msg: string): void {
  const l = $('#loading');
  if (l) { l.classList.add('fatal'); l.querySelector('p')!.textContent = msg; }
}

async function start(hot: HotData | null): Promise<void> {
  if (booted) return;
  booted = true;
  loadCareer(hot && typeof hot === 'object' ? hot : null);
  setMuted(!!CAREER.settings.muted);
  const canvas = $<HTMLCanvasElement>('#scene');
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const q = CAREER.settings.quality && CAREER.settings.quality !== 'auto' ? CAREER.settings.quality
    : coarse || Math.min(innerWidth, innerHeight) < 560 ? 'medium' : 'high';
  // WebGPU by default; three.js falls back to WebGL2 by itself. ?webgl2 or the pause-menu setting forces WebGL2.
  const qs = new URLSearchParams(location.search);
  let forceGL = CAREER.settings.renderer === 'webgl2' || qs.has('webgl2');
  if (!forceGL && !qs.has('webgpu') && !(await webgpuPresents())) { forceGL = true; gpu.fallback = 'WebGPU could not draw here'; }
  try { await initScene(canvas, q, forceGL); } catch (err) {
    console.error(err);
    fatal('ShopPlorm needs WebGPU or WebGL 2, and this browser could not start either. Try another browser or turn on hardware acceleration.');
    return;
  }
  // Simulations: WebGPU compute (sharing the renderer's device when it has one), else the CPU. Starts in the background.
  const softwareGpu = gpu.backend === 'webgpu' && isSoftwareAdapter(renderer ? backendOf(renderer).adapter ?? null : null);
  void startCompute(gpu.device, CAREER.settings.compute === 'cpu' ? 'cpu' : 'auto', softwareGpu)
    .then(st => { gpu.compute = st.label; emit('compute', st); });
  buildStore();
  initPlayer();
  initCustomers();
  initStaff();
  initPins($('#pins'));
  initModals($('#modal-root'));
  initHUD();
  initOS();
  initInteract();
  initInput(canvas);
  initTitle({ onStart: startShift, onHelp: () => openHelp() });
  initReview({ next: () => startShift('career'), again: () => startShift('quick'), title: enterTitle });
  wire();
  window.claude?.hot?.snapshot?.(() => ({ career: JSON.parse(JSON.stringify(CAREER)) }));
  if (new URLSearchParams(location.search).has('debug')) {
    // Test hook: inspect state, start or end shifts, and use any station without walking to it.
    const useAt = (key: string): boolean => {
      const r = resolve(key);
      if (!r) return false;
      stopWalking();
      placePlayer(r.use[0], r.use[1]);
      goto(key);
      return true;
    };
    window.ShopPlorm = { G, R, CAREER, PL, gpu, compute, wallet, scene, cam, renderer: () => renderer, startShift, endShift, enterTitle, emit, useAt };
  }
  enterTitle();
  requestAnimationFrame(t => {
    last = t;
    frame(t);
    const l = $('#loading');
    l.classList.add('done');
    setTimeout(() => l.remove(), 600);
  });
}

const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data ?? null);
