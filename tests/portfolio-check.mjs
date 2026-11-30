/* Portfolio showcase checks: command palette, dossier modal, domain filters,
   the Ares 1 transfer console, and the SYS-03 airbrake ascent sandbox.

   Node built-ins only. Needs the static server on :8000 and an isolated Chrome
   with --remote-debugging-port (default 9227), matching the other suites here.

   Usage: node tests/portfolio-check.mjs                                  */
import fs from 'node:fs/promises';
import { closeSiteTabs, closeTab } from './chrome-tabs.mjs';

const port = process.env.PORTFOLIO_CHROME_PORT || process.env.ORBIT_CHROME_PORT || '9227';
const base = 'http://127.0.0.1:8000';
const output = new URL('../reports/portfolio/', import.meta.url);
await fs.mkdir(output, { recursive: true });

const debug = `http://127.0.0.1:${port}`;
await closeSiteTabs(port);

const target = await (await fetch(`${debug}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let id = 0;
const pending = new Map();
const exceptions = [];
ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params.exceptionDetails.text + ': ' + (m.params.exceptionDetails.exception?.description || ''));
  }
  if (!pending.has(m.id)) return;
  const p = pending.get(m.id);
  pending.delete(m.id);
  clearTimeout(p.timer);
  m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => { pending.delete(n); reject(new Error('CDP timeout: ' + method)); }, 20000);
  pending.set(n, { resolve, reject, timer });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const wait = async (expression, tries = 120) => {
  for (let i = 0; i < tries; i++) { if (await ev(expression)) return true; await sleep(80); }
  throw new Error('Timeout: ' + expression);
};
/* Real pointer input, so pointer-driven behaviour (tilt, spotlight, hit
   testing) is genuinely exercised. The element is scrolled into the viewport
   first: a synthetic click at off-screen coordinates lands on nothing. */
const click = async (selector) => {
  const found = await ev(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n)return null;n.scrollIntoView({behavior:'instant',block:'center'});return true})()`);
  if (!found) throw new Error('missing selector: ' + selector);
  await sleep(120);
  const p = await ev(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();if(r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)return null;return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  if (!p) throw new Error('element outside the viewport after scroll: ' + selector);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 });
};
const key = async (k, modifiers = 0) => {
  const codes = { Escape: 27, Enter: 13, ArrowDown: 40, ArrowUp: 38, k: 75 };
  const params = { key: k, code: k === 'k' ? 'KeyK' : k, modifiers, windowsVirtualKeyCode: codes[k] || 0, ...(k === 'Enter' ? { text: '\r' } : {}) };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(new URL(name + '.png', output), Buffer.from(s.data, 'base64'));
};

const report = { at: new Date().toISOString(), environment: 'Headless Chrome 1440x1000, real CDP input, port ' + port, checks: [], failures: [], measurements: {} };
const check = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) });
  if (!pass) report.failures.push(name + (detail === undefined ? '' : ' → ' + JSON.stringify(detail)));
  console.log(pass ? 'PASS' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail));
};

/* canvas content fingerprint — a real pixel comparison, not a timer */
const canvasHash = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).toDataURL().length + ':' + document.querySelector(${JSON.stringify(sel)}).toDataURL().slice(-64)`);

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base + '/index.html?world=1&portfolio=' + Date.now() });
  await wait(`document.readyState==='complete' && !!window.__scene3d`);

  /* ---------- 1. Command palette ---------- */
  await key('k', 4);                                   /* Meta+K */
  await wait(`document.getElementById('bwCmdModal').classList.contains('is-open')`);
  const listed = await ev(`document.querySelectorAll('.bw-cmd__item').length`);
  check('Meta+K opens Mission Control with commands listed', listed >= 10, listed);
  await ev(`document.getElementById('bwCmdInput').focus()`);
  await send('Input.insertText', { text: 'deadlines' });
  await sleep(200);
  const filtered = await ev(`[...document.querySelectorAll('.bw-cmd__item .bw-cmd__title')].map(n=>n.textContent).join(' | ')`);
  check('Typing filters the command list to matching entries', /09/.test(filtered) && filtered.split('|').length <= 3, filtered);
  await key('Enter');
  await wait(`document.body.dataset.planet==='deadlines'`);
  check('Enter executes the highlighted command (SPA navigation)', true);
  await ev(`document.querySelector('.rail__node[data-planet="sol"]').click()`);
  await wait(`document.body.dataset.planet==='sol'`);
  await ev(`document.getElementById('farPortal').click()`);
  await wait(`document.documentElement.classList.contains('is-world')`);
  await key('k', 4);
  await wait(`document.getElementById('bwCmdModal').classList.contains('is-open')`);
  await key('Escape');
  check('Escape closes the palette', await ev(`!document.getElementById('bwCmdModal').classList.contains('is-open')`));

  /* ---------- 2. Dossier modal ---------- */
  await ev(`document.querySelector('[data-sol-open="links"]').click()`);
  await wait(`document.getElementById('solInfo').classList.contains('is-open')`);
  await click('.sol-link[data-open-dossier]');
  await wait(`document.getElementById('bwDossierModal').classList.contains('is-open')`);
  const dossier = await ev(`(()=>{const m=document.getElementById('bwDossierModal');return {sections:m.querySelectorAll('.bw-dossier__sec').length,items:m.querySelectorAll('.bw-dossier__list li').length,print:!!m.querySelector('#bwPrintDossier')}})()`);
  check('Dossier opens with all four sections and a print control', dossier.sections === 4 && dossier.items >= 16 && dossier.print, dossier);
  await click('#bwPrintDossier');
  check('Print control survives a click', await ev(`document.getElementById('bwDossierModal').classList.contains('is-open')`));
  await click('#bwDossierModal [data-close-modal]');
  await sleep(120);
  check('Dossier closes from its own Close control', await ev(`!document.getElementById('bwDossierModal').classList.contains('is-open')`));

  /* ---------- 3. Domain filters ---------- */
  await ev(`document.getElementById('work').scrollIntoView({behavior:'instant',block:'start'})`);
  await sleep(300);
  const counts = {};
  for (const filter of ['all', 'aerospace', 'hardware', 'ai']) {
    await click(`[data-work-filter="${filter}"]`);
    await sleep(220);
    counts[filter] = await ev(`document.querySelectorAll('.pcard:not(.is-hidden)').length`);
  }
  const total = await ev(`document.querySelectorAll('.pcard').length`);
  check('Every domain filter shows a non-empty subset of the six systems',
    counts.all === total && counts.aerospace > 0 && counts.hardware > 0 && counts.ai > 0 &&
    counts.aerospace + counts.hardware >= 1 && Object.values(counts).every((n) => n <= total), counts);
  await click('[data-work-filter="all"]'); await sleep(200);

  /* ---------- 4. Ares 1 transfer console ---------- */
  await ev(`document.getElementById('trajCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(500);
  const before = await canvasHash('#trajCanvas');
  await sleep(500);
  const after = await canvasHash('#trajCanvas');
  check('Transfer console repaints while on screen', before !== after);
  const policyBefore = await ev(`document.getElementById('simPolicy').textContent`);
  await click('#simFaultBtn');
  await sleep(400);
  const fault = await ev(`(()=>{const s=document.activeElement;return {policy:document.getElementById('simPolicy').textContent,dv:document.getElementById('simDv').textContent,thrust:document.getElementById('simThrust').textContent,pressed:document.getElementById('simFaultBtn').classList.contains('is-fault')}})()`);
  check('Thruster fault injection switches the controller readout to the isolation-forest policy',
    policyBefore === 'PPO-CONV' && /IF-DETECT/.test(fault.policy) && /DEGRADED/.test(fault.thrust) && fault.pressed, fault);
  await click('#simFaultBtn');
  await sleep(200);
  check('Fault clears back to the nominal policy',
    await ev(`document.getElementById('simPolicy').textContent==='PPO-CONV' && document.getElementById('simThrust').textContent==='NOMINAL 100%'`));

  /* ---------- 5. Airbrake ascent sandbox ---------- */
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(400);
  const inBand = (text) => {
    const m = /(\d+)\s*ft/.exec(text || '');
    return m ? +m[1] >= 800 && +m[1] <= 820 : false;
  };
  /* The APOGEE readout is a running peak, so a single sample taken while the
     vehicle is still climbing would pass on a trajectory that overshoots later.
     Wait for a fresh flight and take the maximum over its ascent: that maximum
     IS the flight's peak, which is what the controller has to hold in band. */
  const waitFresh = () => wait(`document.getElementById('abBrake').textContent==='0%' && /^\u2014$/.test(document.getElementById('abApogee').textContent)`, 150);
  const peakOver = async (ms) => {
    let best = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const n = await ev(`(()=>{const m=/(\\d+)\\s*ft/.exec(document.getElementById('abApogee').textContent);return m?+m[1]:0})()`);
      if (n > best) best = n;
      await sleep(100);
    }
    return best;
  };
  await waitFresh();
  const calmPeak = await peakOver(6500);
  const calm = calmPeak + ' ft (peak, calm) ' + await ev(`document.getElementById('abApogee').textContent`);
  report.measurements.calmPeak = calmPeak;
  check('Calm flight trims its true peak into the 800–820 ft band', calmPeak >= 800 && calmPeak <= 820, calm);
  const sim1 = await canvasHash('#airbrakeCanvas');
  await sleep(500);
  const sim2 = await canvasHash('#airbrakeCanvas');
  check('Airbrake canvas is animating while on screen', sim1 !== sim2);

  /* a shear injected into a fresh flight must still be answered by the brake */
  await waitFresh();
  await click('#simGustBtn');
  const armedEarly = await ev(`document.getElementById('simGustBtn').textContent`);
  check('A shear requested before the trim window opens is queued, not dropped', /armed/i.test(armedEarly) || /Clear/.test(armedEarly), armedEarly);
  await wait(`document.getElementById('abWind').textContent!=='calm'`, 60);
  const gustPeak = await peakOver(6200);
  const gusted = await ev(`(()=>({apogee:document.getElementById('abApogee').textContent,wind:document.getElementById('abWind').textContent,label:document.getElementById('simGustBtn').textContent,armed:document.getElementById('simGustBtn').classList.contains('is-fault')}))()`);
  report.measurements.gustPeak = gustPeak;
  check('Injected shear is reported in the wind telemetry', /mph/.test(gusted.wind), gusted.wind);
  check('The brake law holds the band through the shear peak', gustPeak >= 800 && gustPeak <= 820, { peak: gustPeak, ...gusted });
  await shot('airbrake-gust');

  /* clearing puts the flight report back to calm, and the control that cleared
     it goes back to offering a new shear */
  await click('#simGustBtn');
  await sleep(250);
  const cleared = await ev(`(()=>({wind:document.getElementById('abWind').textContent,label:document.getElementById('simGustBtn').textContent}))()`);
  check('A shear on the current flight can be cleared', cleared.wind === 'calm' && /Inject/.test(cleared.label), cleared);

  /* a shear requested past the trim window queues for the next flight */
  await ev(`window.scrollTo(0, document.querySelector('#airbrakeCanvas').getBoundingClientRect().top + window.scrollY - 380)`);
  await sleep(300);
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await wait(`document.getElementById('abBrake').textContent==='0%'`, 90);   /* a fresh flight */
  await sleep(3600);                                                        /* past apogee (~2.9 s wall) */
  const late = await ev(`(()=>{const b=document.getElementById('simGustBtn');b.click();return b.textContent})()`);
  check('A shear requested after apogee is queued for the next flight', /armed/i.test(late), late);
  await ev(`document.getElementById('simGustBtn').click()`);
  await sleep(150);
  check('A queued shear can be cancelled', await ev(`!/armed/i.test(document.getElementById('simGustBtn').textContent)`));

  /* ---------- 6. Both canvases stop when scrolled away ---------- */
  await ev(`window.scrollTo(0,0)`);
  await sleep(500);
  const off1 = await canvasHash('#airbrakeCanvas');
  const trj1 = await canvasHash('#trajCanvas');
  await sleep(800);
  const off2 = await canvasHash('#airbrakeCanvas');
  const trj2 = await canvasHash('#trajCanvas');
  check('Airbrake canvas stops painting while off screen', off1 === off2);
  check('Transfer console stops painting while off screen', trj1 === trj2);
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(600);
  const back1 = await canvasHash('#airbrakeCanvas');
  await sleep(500);
  const back2 = await canvasHash('#airbrakeCanvas');
  check('Airbrake canvas resumes when scrolled back into view', back1 !== back2);

  /* ---------- 7. Reduced motion ---------- */
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.navigate', { url: base + '/index.html?world=1&portfolio-reduced=' + Date.now() });
  await wait(`document.readyState==='complete'`);
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(400);
  const frozenA = await canvasHash('#airbrakeCanvas');
  const frozenText = await ev(`document.getElementById('abApogee').textContent`);
  await sleep(900);
  const frozenB = await canvasHash('#airbrakeCanvas');
  report.measurements.reducedApogee = frozenText;
  check('Reduced motion still paints a completed flight profile', inBand(frozenText), frozenText);
  check('Reduced motion holds the profile still instead of animating', frozenA === frozenB);
  await ev(`document.getElementById('simGustBtn').click()`);
  await sleep(300);
  const frozenGust = await ev(`(()=>({wind:document.getElementById('abWind').textContent,apogee:document.getElementById('abApogee').textContent,label:document.getElementById('simGustBtn').textContent}))()`);
  const frozenC = await canvasHash('#airbrakeCanvas');
  await sleep(700);
  check('Reduced-motion shear is still computed and reported', /mph/.test(frozenGust.wind) && inBand(frozenGust.apogee), frozenGust);
  check('Reduced-motion shear portrait is also static', frozenC === await canvasHash('#airbrakeCanvas'));
  check('Reduced-motion shear can be cleared back to calm',
    await (async () => { await ev(`document.getElementById('simGustBtn').click()`); await sleep(250); return ev(`document.getElementById('abWind').textContent==='calm'`); })());
  await send('Emulation.setEmulatedMedia', { features: [] });

  /* ---------- 8. Accessibility contract ----------
     Not a screen-reader run: what is asserted is the contract a screen reader
     consumes — roles, names, and states that are actually wired to behaviour. */
  await send('Emulation.setEmulatedMedia', { features: [] });
  await send('Page.navigate', { url: base + '/index.html?world=1&portfolio-a11y=' + Date.now() });
  await wait(`document.readyState==='complete'`);
  await key('k', 4);
  await wait(`document.getElementById('bwCmdModal').classList.contains('is-open')`);
  const a11y = await ev(`(()=>{
    const m=document.getElementById('bwCmdModal');
    const list=document.getElementById('bwCmdList');
    const items=[...list.querySelectorAll('[role=option]')];
    const canvases=[...document.querySelectorAll('.pcard__sim canvas')].map(c=>({id:c.id,label:(c.getAttribute('aria-label')||'').length}));
    const sims=[...document.querySelectorAll('.pcard__sim')].map(s=>({label:(s.getAttribute('aria-label')||'').length}));
    const cards=[...document.querySelectorAll('.pcard')].map(c=>({title:!!c.querySelector('h3'),links:c.querySelectorAll('a[href]').length}));
    return {
      role:m.getAttribute('role'), modal:m.getAttribute('aria-modal'), labelled:!!m.getAttribute('aria-label'),
      listRole:list.getAttribute('role'), options:items.length, selected:items.filter(i=>i.getAttribute('aria-selected')==='true').length,
      canvases, sims, cards,
      gustPressed:document.getElementById('simGustBtn').getAttribute('aria-pressed'),
    };
  })()`);
  check('Command palette exposes a labelled modal dialog with a listbox of options',
    a11y.role === 'dialog' && a11y.modal === 'true' && a11y.labelled && a11y.listRole === 'listbox' && a11y.options >= 10 && a11y.selected === 1, { role: a11y.role, options: a11y.options, selected: a11y.selected });
  const firstActive = await ev(`document.querySelector('.bw-cmd__item.is-active .bw-cmd__title').textContent`);
  await key('ArrowDown');
  const secondActive = await ev(`document.querySelector('.bw-cmd__item.is-active .bw-cmd__title').textContent`);
  check('Arrow keys move the palette selection', firstActive !== secondActive, { firstActive, secondActive });
  await key('Escape');
  check('Both sim canvases and both sim panels carry accessible names',
    a11y.canvases.length === 2 && a11y.canvases.every((c) => c.label > 10) && a11y.sims.length === 2 && a11y.sims.every((s) => s.label > 10), { canvases: a11y.canvases, sims: a11y.sims });
  check('The brake control exposes a pressed state', a11y.gustPressed === 'false' || a11y.gustPressed === 'true', a11y.gustPressed);
  check('Every system card keeps its heading and outbound links',
    a11y.cards.length === 6 && a11y.cards.every((c) => c.title && c.links >= 1), a11y.cards);

  /* ---------- 9. Mobile layout ---------- */
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base + '/index.html?world=1&portfolio-mobile=' + Date.now() });
  await wait(`document.readyState==='complete'`);
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(600);
  const mobile = await ev(`(()=>{
    const r=document.getElementById('airbrakeCanvas').getBoundingClientRect();
    const grid=getComputedStyle(document.querySelector('.work-grid')).gridTemplateColumns.split(' ').length;
    return {cols:grid, fits:r.left>=-1&&r.right<=innerWidth+1&&r.width>0, overflow:document.documentElement.scrollWidth-innerWidth,
      header:document.querySelector('.pcard--featured .pcard__sim-head span').textContent.slice(0,24)};
  })()`);
  check('Narrow layout stacks the showcase into one column', mobile.cols === 1, mobile.cols);
  check('Narrow layout keeps the sandbox inside the viewport with no sideways scroll', mobile.fits && mobile.overflow <= 1, mobile);
  await shot('airbrake-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  /* ---------- 10. Custom cursor on newly added modals, inputs & controls ---------- */
  await send('Page.navigate', { url: base + '/index.html?world=1&portfolio-cursor=' + Date.now() });
  await wait(`document.readyState==='complete'&&document.body.classList.contains('has-cursor')`);
  await key('k', 4);
  await wait(`document.getElementById('bwCmdModal').classList.contains('is-open')`);
  const cmdItemPt = await ev(`(()=>{const r=document.querySelector('.bw-cmd__item').getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cmdItemPt.x, y: cmdItemPt.y });
  await sleep(120);
  const cursorModal = await ev(`(()=>{
    const dot=document.getElementById('cursorDot');
    const ret=document.getElementById('cursorReticle');
    const hud=document.getElementById('cursorHud');
    const modalZ=parseInt(getComputedStyle(document.getElementById('bwCmdModal')).zIndex)||0;
    const itemCursor=getComputedStyle(document.querySelector('.bw-cmd__item')).cursor;
    return {
      dotDisplay:getComputedStyle(dot).display,
      dotZ:parseInt(getComputedStyle(dot).zIndex)||0,
      retZ:parseInt(getComputedStyle(ret).zIndex)||0,
      hudZ:parseInt(getComputedStyle(hud).zIndex)||0,
      modalZ,
      itemCursor,
      locked:ret.classList.contains('is-target'),
      hudText:hud.textContent
    };
  })()`);
  check('Custom cursor dot, reticle, and HUD remain visible and above newly added modals',
    cursorModal.dotDisplay === 'block' && cursorModal.dotZ > cursorModal.modalZ && cursorModal.retZ > cursorModal.modalZ && cursorModal.hudZ > cursorModal.modalZ && cursorModal.itemCursor === 'none' && cursorModal.locked && /LOCK \/\/ SYSTEM OVERVIEW/.test(cursorModal.hudText),
    cursorModal);
  const cmdInputPt = await ev(`(()=>{const r=document.getElementById('bwCmdInput').getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cmdInputPt.x, y: cmdInputPt.y });
  await sleep(80);
  const cursorText = await ev(`({
    isText:document.getElementById('cursorDot').classList.contains('is-text')&&document.getElementById('cursorReticle').classList.contains('is-text'),
    inputCursor:getComputedStyle(document.getElementById('bwCmdInput')).cursor
  })`);
  check('Hovering a text input switches the custom cursor to .is-text while preserving I-beam input cursor',
    cursorText.isText && cursorText.inputCursor === 'text', cursorText);
  await key('Escape');

  /* ---------- 11. No uncaught exceptions from any of it ---------- */
  check('No uncaught exceptions during the portfolio run', exceptions.length === 0, exceptions.slice(0, 3));
} catch (err) {
  report.failures.push(String(err && err.message || err));
  console.error(err);
}

await fs.writeFile(new URL('verification.json', output), JSON.stringify(report, null, 2));
console.log('\n' + JSON.stringify(report.measurements));
console.log(report.failures.length ? `FAIL: ${report.failures.length} check(s)` : 'OK: all portfolio checks passed');
ws.close();
await closeTab(port, target.id);
if (report.failures.length) process.exitCode = 1;
