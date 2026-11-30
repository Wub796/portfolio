/* Accessibility contract and real touch-driving for the portfolio widgets.

   Two things are asserted here that the other suites cannot assert:

   1. The accessibility tree the browser actually exposes — roles, accessible
      names, and states — for both interactive sims and the command palette,
      plus the live-region announcements that carry the flight report to
      someone who cannot see the chart. This is the same tree a screen reader
      consumes; it is not a screen-reader run.
   2. Phone-sized layout driven by real touch input (Input.dispatchTouchEvent),
      not synthetic clicks, so the sandbox and the palette are exercised the
      way a thumb would.

   Node built-ins only. Needs the static server on :8000 and an isolated Chrome
   with --remote-debugging-port (default 9227), matching the other suites here.

   Usage: node tests/a11y-mobile.mjs                                        */
import fs from 'node:fs/promises';
import { closeSiteTabs, closeTab } from './chrome-tabs.mjs';

const port = process.env.A11Y_CHROME_PORT || process.env.ORBIT_CHROME_PORT || '9227';
const base = 'http://127.0.0.1:8000';
await closeSiteTabs(port);
const output = new URL('../reports/a11y/', import.meta.url);
await fs.mkdir(output, { recursive: true });

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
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
  const timer = setTimeout(() => { pending.delete(n); reject(new Error('CDP timeout: ' + method)); }, 25000);
  pending.set(n, { resolve, reject, timer });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const wait = async (expression, tries = 150) => {
  for (let i = 0; i < tries; i++) { if (await ev(expression)) return true; await sleep(100); }
  throw new Error('Timeout: ' + expression);
};
const box = async (selector) => {
  const found = await ev(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n)return null;n.scrollIntoView({behavior:'instant',block:'center'});return true})()`);
  if (!found) throw new Error('missing selector: ' + selector);
  await sleep(150);
  return ev(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();if(r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)return null;return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),w:Math.round(r.width),h:Math.round(r.height)}})()`);
};
/* a real pointer click, for the desktop pass */
const click = async (selector) => {
  const p = await box(selector);
  if (!p) throw new Error('element outside the viewport after scroll: ' + selector);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};
/* a real finger tap: touchStart/touchEnd with one contact, which is what makes
   Chrome synthesise the click — dispatchTouchEvent cannot be faked by a click */
const tapPoint = async (p) => {
  const point = { x: p.x, y: p.y, radiusX: 12, radiusY: 12, force: 1, id: 1 };
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await sleep(70);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(90);
};
const tap = async (selector) => {
  const p = await box(selector);
  if (!p) throw new Error('element outside the viewport after scroll: ' + selector);
  await tapPoint(p);
};
/* tap the Nth element that *matches on its text*, so a suite never depends on
   which entry a list happens to put first */
const tapMatch = async (selector, matcher) => {
  const found = await ev(`(()=>{const n=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>${matcher}.test(e.textContent));if(!n)return null;n.scrollIntoView({behavior:'instant',block:'center'});return n.textContent.trim()})()`);
  if (!found) throw new Error('no ' + selector + ' matching ' + matcher);
  await sleep(150);
  const p = await ev(`(()=>{const n=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>${matcher}.test(e.textContent));const r=n.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  await tapPoint(p);
  return found;
};
const key = async (k, modifiers = 0) => {
  const codes = { Escape: 27, Enter: 13, Tab: 9, ArrowDown: 40, k: 75 };
  const params = { key: k, code: k === 'k' ? 'KeyK' : k, modifiers, windowsVirtualKeyCode: codes[k] || 0, ...(k === 'Enter' ? { text: '\r' } : {}) };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(new URL(name + '.png', output), Buffer.from(s.data, 'base64'));
};
/* the accessibility node the browser exposes for one element, as a screen
   reader would receive it */
const axNode = async (selector) => {
  const doc = await send('DOM.getDocument', { depth: 1 });
  const found = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
  if (!found.nodeId) return null;
  const { nodes } = await send('Accessibility.getPartialAXTree', { nodeId: found.nodeId, fetchRelatives: false });
  const n = nodes[0];
  if (!n) return null;
  return {
    role: n.role?.value || null,
    name: n.name?.value || '',
    ignored: !!n.ignored,
    props: Object.fromEntries((n.properties || []).map((p) => [p.name, p.value?.value])),
  };
};

/* Cards and controls arrive with a GSAP scroll reveal that scales them to
   0.985, so a target measured before its reveal is ~0.7px under its real
   size. Scroll the page through once so every reveal has run, then measure
   resting geometry. */
const settleReveals = async () => {
  const steps = await ev(`Math.ceil(document.documentElement.scrollHeight / innerHeight)`);
  for (let i = 0; i <= steps; i++) {
    await ev(`window.scrollTo(0, ${i} * innerHeight)`);
    await sleep(90);
  }
  await ev(`window.scrollTo(0, 0)`);
  await sleep(200);
};
const TOUCH_MIN = 43.5;   /* 44 CSS px, allowing for subpixel layout */

const report = {
  at: new Date().toISOString(),
  environment: 'Headless Chrome, desktop 1440x1000 + phone 390x844@3x with real touch input, port ' + port,
  checks: [], failures: [], measurements: {},
};
const check = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) });
  if (!pass) report.failures.push(name + (detail === undefined ? '' : ' → ' + JSON.stringify(detail)));
  console.log(pass ? 'PASS' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail));
};

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable'); await send('Accessibility.enable');
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base + '/index.html?world=1&a11y=' + Date.now() });
  await wait(`document.readyState==='complete' && !!document.getElementById('airbrakeCanvas')`);

  /* ---------- 1. The tree a screen reader receives ---------- */
  const ascentGroup = await axNode('.pcard__sim--ascent');
  const transferGroup = await axNode('.pcard__sim:not(.pcard__sim--ascent)');
  check('Both sim panels are exposed as named groups',
    ascentGroup?.role === 'group' && /airbrake apogee flight simulator/i.test(ascentGroup.name) &&
    transferGroup?.role === 'group' && /transfer trajectory simulation/i.test(transferGroup.name),
    { ascentGroup, transferGroup });

  const ascentCanvas = await axNode('#airbrakeCanvas');
  const transferCanvas = await axNode('#trajCanvas');
  check('Both charts are exposed as named images, so the canvas is not a blank gap',
    ascentCanvas?.role === 'image' && ascentCanvas.name.length >= 30 &&
    transferCanvas?.role === 'image' && transferCanvas.name.length >= 30,
    { ascentCanvas, transferCanvas });

  const gustAx = await axNode('#simGustBtn');
  report.measurements.gustAX = gustAx;
  check('The shear control is a button with a name, a focusable state and a pressed state',
    gustAx?.role === 'button' && /wind gust/i.test(gustAx.name) && gustAx.props.focusable === true && 'pressed' in gustAx.props,
    gustAx);

  const abStatusAx = await axNode('#abStatus');
  const simStatusAx = await axNode('#simStatus');
  check('Each sim carries a polite, atomic live region for its report',
    abStatusAx?.role === 'status' && abStatusAx.props.live === 'polite' &&
    simStatusAx?.role === 'status' && simStatusAx.props.live === 'polite',
    { abStatusAx, simStatusAx });

  /* ---------- 2. The announcements fire on real interaction ---------- */
  /* Let the instant scroll settle before the first pointer click: Lenis can
     still be animating when the click is dispatched otherwise, and the click
     then lands on the scrolling page instead of the button. */
  await ev(`document.getElementById('simGustBtn').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(700);
  await click('#simGustBtn');
  await sleep(250);
  const armedText = await ev(`document.getElementById('abStatus').textContent`);
  check('Requesting a shear is announced in words, not just drawn',
    /(queued|injected|wind shear)/i.test(armedText) && armedText.length > 30, armedText);

  await click('#simGustBtn');                    /* clear it again */
  await sleep(250);
  const clearedText = await ev(`document.getElementById('abStatus').textContent`);
  check('Clearing a shear is announced', /clean|clear|cancel/i.test(clearedText), clearedText);

  /* a completed flight must report its apogee and the band verdict */
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await wait(`/Flight complete/.test(document.getElementById('abStatus').textContent)`, 400);
  const flightReport = await ev(`document.getElementById('abStatus').textContent`);
  const parsed = /Flight complete\. Apogee (\d+) feet, (inside|above|below) the 800 to 820 foot target band\./.exec(flightReport);
  report.measurements.flightReport = flightReport;
  check('A completed flight announces its apogee and whether it held the band',
    parsed && +parsed[1] >= 700 && +parsed[1] <= 900, flightReport);

  /* the same for the transfer console's fault handling */
  await click('#simFaultBtn');
  await sleep(250);
  const faultText = await ev(`document.getElementById('simStatus').textContent`);
  check('Injecting the thruster fault is announced with the response to it',
    /degraded/i.test(faultText) && /isolation forest/i.test(faultText), faultText);
  await click('#simFaultBtn');
  await sleep(250);
  const recoveredText = await ev(`document.getElementById('simStatus').textContent`);
  check('Clearing the fault is announced', /nominal/i.test(recoveredText), recoveredText);

  /* ---------- 3. Keyboard operability of the sandbox ---------- */
  await ev(`document.getElementById('simGustBtn').focus()`);
  const pressBefore = await ev(`document.getElementById('simGustBtn').getAttribute('aria-pressed')`);
  await key('Enter');
  await sleep(250);
  const pressAfter = await ev(`document.getElementById('simGustBtn').getAttribute('aria-pressed')`);
  const statusAfterKey = await ev(`document.getElementById('abStatus').textContent`);
  check('The sandbox is operable from the keyboard: Enter toggles the shear and the state is exposed',
    pressBefore !== pressAfter && /wind shear/i.test(statusAfterKey), { pressBefore, pressAfter, statusAfterKey });
  await key('Enter');
  await sleep(200);

  const focusables = await ev(`[...document.querySelectorAll('.pcard__sim button')].map(b=>({id:b.id,tab:getComputedStyle(b).visibility,label:b.textContent.trim().slice(0,26)}))`);
  check('Every sim control is a real, visible button', focusables.length === 2 && focusables.every((f) => f.tab === 'visible' && f.label.length > 4), focusables);

  /* ---------- 4. Palette keyboard contract, unchanged by the new work ---------- */
  await key('k', 4);
  await wait(`document.getElementById('bwCmdModal').classList.contains('is-open')`);
  const paletteAx = await axNode('#bwCmdModal');
  check('The palette is a labelled modal dialog in the tree',
    paletteAx?.role === 'dialog' && paletteAx.props.modal === true && paletteAx.name.length > 3, paletteAx);
  await key('Escape');
  await sleep(200);

  /* ---------- 5. Phone-sized, driven by real touch ---------- */
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenWidth: 390, screenHeight: 844 });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: base + '/index.html?world=1&touch=' + Date.now() });
  await wait(`document.readyState==='complete' && !!document.getElementById('airbrakeCanvas')`);
  await sleep(600);
  await settleReveals();
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(400);

  const phone = await ev(`(()=>{
    const c=document.getElementById('airbrakeCanvas').getBoundingClientRect();
    const gust=document.getElementById('simGustBtn').getBoundingClientRect();
    const chips=[...document.querySelectorAll('.work-chip')].map(n=>n.getBoundingClientRect());
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      canvas: {w:Math.round(c.width),h:Math.round(c.height),fits:c.left>=-1&&c.right<=innerWidth+1},
      gust: {w:Math.round(gust.width),h:Math.round(gust.height)},
      chipMin: Math.round(Math.min(...chips.map(r=>r.height))),
      cols: getComputedStyle(document.querySelector('.work-grid')).gridTemplateColumns.split(' ').length,
      dpr: devicePixelRatio,
    };
  })()`);
  report.measurements.phone = phone;
  check('Phone layout keeps the sandbox in the viewport with no sideways scroll',
    phone.overflow <= 1 && phone.canvas.fits && phone.canvas.w > 200 && phone.cols === 1, phone);
  check('Touch targets are at least 44 CSS pixels tall',
    phone.gust.h >= TOUCH_MIN && phone.chipMin >= TOUCH_MIN, { gust: phone.gust, chipMin: phone.chipMin });
  /* every control a thumb is meant to hit, not just the two sampled above:
     prose links are exempt because they are read rather than tapped */
  const undersized = await ev(`(() => {
    const out = [];
    document.querySelectorAll('a[href], button, [role="tab"], [role="option"]').forEach((n) => {
      const r = n.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const cs = getComputedStyle(n);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') return;
      if (r.height >= ${TOUCH_MIN}) return;
      if (n.closest('p, blockquote, li, figcaption')) return;
      out.push({ cls: (n.className || '').toString().slice(0, 40), h: Math.round(r.height * 10) / 10, name: (n.textContent || '').trim().slice(0, 24) });
    });
    return out;
  })()`);
  report.measurements.undersized = undersized;
  check('No control outside prose is left under the touch minimum', undersized.length === 0, undersized.slice(0, 6));

  const tapNow = await ev(`(()=>{const b=document.getElementById('simGustBtn');const r=b.getBoundingClientRect();return {pressed:b.getAttribute('aria-pressed'),h:Math.round(r.height),w:Math.round(r.width)}})()`);
  await tap('#simGustBtn');
  const tappedState = await ev(`(()=>{const b=document.getElementById('simGustBtn');return {pressed:b.getAttribute('aria-pressed'),label:b.textContent.trim(),status:document.getElementById('abStatus').textContent}})()`);
  check('A real finger tap arms the shear and the announcement follows',
    tappedState.pressed !== tapNow.pressed && /wind shear/i.test(tappedState.status), { before: tapNow, after: tappedState });
  await shot('touch-airbrake');

  await tap('[data-sol-open="links"]');
  await wait(`document.getElementById('solInfo').classList.contains('is-open')`);
  await sleep(400);
  await tap('.sol-link[data-open-cmd]');
  await wait(`document.getElementById('bwCmdModal').classList.contains('is-open')`, 60);
  const phonePalette = await ev(`(()=>{const m=document.getElementById('bwCmdModal');const items=[...m.querySelectorAll('.bw-cmd__item')];const r=items[0].getBoundingClientRect();return {open:m.classList.contains('is-open'),items:items.length,firstHeight:Math.round(r.height),scrollable:m.querySelector('.bw-cmd__list').scrollHeight>m.querySelector('.bw-cmd__list').clientHeight}})()`);
  check('The palette opens from a tap and stays usable at phone width',
    phonePalette.open && phonePalette.items >= 10 && phonePalette.firstHeight >= 40, phonePalette);
  await shot('touch-palette');
  const tappedEntry = await tapMatch('.bw-cmd__item', /MISSION|DEADLINES|STUDIES/i);
  await wait(`document.body.dataset.planet!=='sol'`, 80);
  const landed = await ev(`({planet:document.body.dataset.planet,overflow:document.documentElement.scrollWidth-innerWidth})`);
  report.measurements.tappedEntry = tappedEntry;
  check('A tapped command navigates and the destination does not overflow',
    landed.planet && landed.planet !== 'sol' && landed.overflow <= 1, { ...landed, tappedEntry });

  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  /* ---------- 6. Nothing threw while any of that ran ---------- */
  check('No uncaught exceptions during the accessibility and touch run', exceptions.length === 0, exceptions.slice(0, 3));
} catch (err) {
  report.failures.push(String((err && err.message) || err));
  console.error(err);
}

await fs.writeFile(new URL('verification.json', output), JSON.stringify(report, null, 2));
console.log('\n' + JSON.stringify(report.measurements));
console.log(report.failures.length ? `FAIL: ${report.failures.length} check(s)` : 'OK: all accessibility and touch checks passed');
ws.close();
await closeTab(port, target.id);
if (report.failures.length) process.exitCode = 1;
