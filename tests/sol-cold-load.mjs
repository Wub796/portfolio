/* Sol cold load: cache-disabled, throttled desktop visits must keep the landing
   stable in the particle-field, no-JS, and reduced-motion paths.

   Node built-ins only. Needs the static server on :8000 and an isolated Chrome
   with --remote-debugging-port (default 9227).

   Usage: node tests/sol-cold-load.mjs                                */
import { closeSiteTabs, closeTab } from './chrome-tabs.mjs';

const port = process.env.SOL_CHROME_PORT || process.env.ORBIT_CHROME_PORT || '9227';
const base = 'http://127.0.0.1:8000';
const debug = `http://127.0.0.1:${port}`;
const throttle = {
  offline: false,
  latency: 300,
  downloadThroughput: 200 * 1024,
  uploadThroughput: 100 * 1024,
  connectionType: 'cellular4g'
};
await closeSiteTabs(port);

const headingSource = String.raw`
  const headingSource = (node) => {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return el && el.closest('.sol-name') ? 'heading' : (el ? el.id || String(el.className || el.nodeName) : null);
  };
`;

const snapshotFn = String.raw`() => {
  const doc = document.documentElement;
  const heading = document.querySelector('.sol-name');
  const stage = document.getElementById('solStage');
  if (!doc || !heading) return null;
  const box = (node) => {
    const r = node.getBoundingClientRect();
    return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) };
  };
  return {
    at: +performance.now().toFixed(1),
    classes: doc.className,
    heading: { ...box(heading), position: getComputedStyle(heading).position },
    stage: box(stage),
    docHeight: doc.scrollHeight
  };
}`;
const snapshot = `(${snapshotFn})()`;

const probe = String.raw`
(() => {
  const probe = window.__solCold = { shifts: [], states: [] };
  ${headingSource}
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) {
        probe.shifts.push({ at: entry.startTime, value: entry.value, sources: (entry.sources || []).map((source) => headingSource(source.node)).filter(Boolean) });
      }
    }
  }).observe({ type: 'layout-shift', buffered: true });

  const snapshot = ${snapshotFn};
  const take = (label) => {
    const state = snapshot();
    if (state) probe.states.push({ label, ...state });
  };
  probe.take = take;
  const arm = () => {
    if (!document.documentElement) { setTimeout(arm, 0); return; }
    new MutationObserver(() => take('classes')).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    requestAnimationFrame(() => {
      take('first-frame');
      requestAnimationFrame(() => take('second-frame'));
    });
  };
  arm();
  document.addEventListener('DOMContentLoaded', () => take('domcontentloaded'), { once: true });
})();
`;

const observer = String.raw`
(() => {
  const probe = window.__solCold = { shifts: [] };
  ${headingSource}
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) {
        probe.shifts.push({ at: entry.startTime, value: entry.value, sources: (entry.sources || []).map((source) => headingSource(source.node)).filter(Boolean) });
      }
    }
  }).observe({ type: 'layout-shift', buffered: true });
})();
`;

const report = {
  environment: 'headless Chrome 1440x1000, cache disabled, 1.6 Mbps down / 800 kbps up / 300ms RTT',
  cases: {},
  checks: [],
  failures: []
};
const check = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass });
  if (!pass) {
    report.failures.push(name);
    console.error('FAIL', name, detail === undefined ? '' : JSON.stringify(detail));
  } else {
    console.log('PASS', name);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sameBox = (a, b) => !!a && !!b && ['x', 'y', 'w', 'h'].every((key) => Math.abs(a[key] - b[key]) <= 0.5);
const inFlow = (state) => !!state && state.heading.position === 'static' && state.heading.w > 100 && state.heading.h > 100;
const hidden = (state) => !!state && state.heading.position === 'absolute' && state.heading.w <= 1.5 && state.heading.h <= 1.5;
const onlyHeading = (shifts) => shifts.every((shift) => shift.sources.length > 0 && shift.sources.every((source) => source === 'heading'));

async function session({ scripts = true, reduced = false, init = null } = {}) {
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
      exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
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
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const onceLifecycle = (names) => new Promise((resolve) => {
    const handler = ({ data }) => {
      const m = JSON.parse(data);
      if (m.method !== 'Page.lifecycleEvent' || !names.includes(m.params.name)) return;
      ws.removeEventListener('message', handler);
      resolve(m.params.name);
    };
    ws.addEventListener('message', handler);
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.clearBrowserCache');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Network.emulateNetworkConditions', throttle);
  await send('Emulation.setScriptExecutionDisabled', { value: !scripts });
  if (reduced) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (init) await send('Page.addScriptToEvaluateOnNewDocument', { source: init });

  return {
    send,
    ev,
    onceLifecycle,
    exceptions,
    close: async () => {
      ws.close();
      await closeTab(port, target.id);
    }
  };
}

async function waitFor(c, expression) {
  let state;
  for (let i = 0; i < 450; i++) {
    state = await c.ev(expression);
    if (state.done) return state;
    await sleep(100);
  }
  throw new Error('Timeout: ' + JSON.stringify(state));
}

/* Field path: the particle field replaces the hidden heading. */
{
  const c = await session({ init: probe });
  try {
    const started = Date.now();
    await c.send('Page.navigate', { url: `${base}/index.html?cold-load-field=${Date.now()}` });
    await waitFor(c, `(() => {
      const d = document.documentElement;
      const cls = d ? d.className : '';
      return { done: cls.includes('sol-motion') && !cls.includes('sol-boot') };
    })()`);
    const fieldReadyMs = Date.now() - started;
    await c.ev(`window.__solCold.take('takeover')`);
    await sleep(1200);
    await c.ev(`window.__solCold.take('settled')`);
    const data = await c.ev(`(() => {
      const p = window.__solCold;
      const boot = p.states.filter((s) => s.classes.split(' ').includes('sol-boot') && !s.classes.split(' ').includes('sol-motion'));
      const field = p.states.filter((s) => s.classes.split(' ').includes('sol-motion') && !s.classes.split(' ').includes('sol-boot'));
      return {
        boot: boot[boot.length - 1] || null,
        field: field[0] || null,
        shifts: p.shifts,
        cls: +p.shifts.reduce((sum, s) => sum + s.value, 0).toFixed(6)
      };
    })()`);
    report.cases.field = { fieldReadyMs, cls: data.cls, shifts: data.shifts, boot: data.boot, field: data.field };
    check('[field] heading stays hidden before and after takeover', hidden(data.boot) && hidden(data.field), { boot: data.boot, field: data.field });
    check('[field] stage box is unchanged at takeover', sameBox(data.boot?.stage, data.field?.stage), { boot: data.boot?.stage, field: data.field?.stage });
    check('[field] page height is unchanged at takeover', !!data.boot && !!data.field && data.boot.docHeight === data.field.docHeight, { boot: data.boot?.docHeight, field: data.field?.docHeight });
    check('[field] cold load records no CLS', data.cls === 0, data.shifts);
    check('[field] no uncaught exceptions', c.exceptions.length === 0, c.exceptions);
  } catch (error) {
    report.failures.push('[field] ' + String(error?.message || error));
    console.error(error);
  } finally {
    await c.close();
  }
}

/* No JavaScript: the solid heading is the first paint and never leaves flow. */
{
  const c = await session({ scripts: false });
  try {
    await c.send('Page.setLifecycleEventsEnabled', { enabled: true });
    const painted = c.onceLifecycle(['firstPaint', 'firstContentfulPaint']);
    await c.send('Page.navigate', { url: `${base}/index.html?cold-load-no-js=${Date.now()}` });
    const paintEvent = await Promise.race([painted, sleep(10000)]);
    const early = await c.ev(snapshot);
    // Page scripts are off, so the shift observer can only start after first paint.
    await c.ev(observer);
    await c.ev(`document.fonts.ready.then(() => true)`);
    await sleep(1000);
    const late = await c.ev(snapshot);
    const data = await c.ev(`(() => {
      const p = window.__solCold;
      return { shifts: p.shifts, cls: +p.shifts.reduce((sum, s) => sum + s.value, 0).toFixed(6) };
    })()`);
    report.cases.noJs = { firstPaint: paintEvent, cls: data.cls, shifts: data.shifts, early, late };
    check('[no-js] first paint is observed', !!paintEvent, paintEvent);
    check('[no-js] heading is in flow at first paint and after fonts settle', inFlow(early) && inFlow(late), { early, late });
    check('[no-js] stage box is unchanged from first paint', sameBox(early?.stage, late?.stage), { early: early?.stage, late: late?.stage });
    check('[no-js] page height is unchanged from first paint', early?.docHeight === late?.docHeight, { early: early?.docHeight, late: late?.docHeight });
    check('[no-js] no layout shift after first paint', data.cls === 0, data.shifts);
  } catch (error) {
    report.failures.push('[no-js] ' + String(error?.message || error));
    console.error(error);
  } finally {
    await c.close();
  }
}

/* Reduced motion: the field is skipped; only the heading's small font swap
   is allowed to shift, never the stage or the page. */
{
  const c = await session({ reduced: true, init: probe });
  try {
    await c.send('Page.navigate', { url: `${base}/index.html?cold-load-reduced=${Date.now()}` });
    const status = await waitFor(c, `(() => {
      const d = document.documentElement;
      const cls = d ? d.className : '';
      return {
        done: document.readyState === 'complete' && cls.includes('sol-ready') && !cls.includes('sol-boot') && !cls.includes('sol-motion'),
        classes: cls
      };
    })()`);
    await c.ev(`document.fonts.ready.then(() => true)`);
    await sleep(1200);
    await c.ev(`window.__solCold.take('settled')`);
    const data = await c.ev(`(() => {
      const p = window.__solCold;
      return { states: p.states, shifts: p.shifts, cls: +p.shifts.reduce((sum, s) => sum + s.value, 0).toFixed(6) };
    })()`);
    const early = data.states.find((state) => state.heading) || null;
    const late = data.states[data.states.length - 1] || null;
    report.cases.reduced = { classes: status.classes, cls: data.cls, shifts: data.shifts, early, late };
    check('[reduced] particle field is skipped', !status.classes.includes('sol-boot') && !status.classes.includes('sol-motion'), status);
    check('[reduced] heading is in flow at first paint and after fonts settle', inFlow(early) && inFlow(late), { early, late });
    check('[reduced] stage box is unchanged from first paint', sameBox(early?.stage, late?.stage), { early: early?.stage, late: late?.stage });
    check('[reduced] page height is unchanged from first paint', early?.docHeight === late?.docHeight, { early: early?.docHeight, late: late?.docHeight });
    check('[reduced] layout shifts are heading-only and at most 0.01 CLS', data.cls <= 0.01 && onlyHeading(data.shifts), { cls: data.cls, shifts: data.shifts });
    check('[reduced] no uncaught exceptions', c.exceptions.length === 0, c.exceptions);
  } catch (error) {
    report.failures.push('[reduced] ' + String(error?.message || error));
    console.error(error);
  } finally {
    await c.close();
  }
}

console.log(JSON.stringify(report, null, 2));
console.log(report.failures.length ? `FAIL: ${report.failures.length} check(s)` : 'OK: throttled Sol cold load passed in field, no-JS, and reduced-motion modes');
if (report.failures.length) process.exitCode = 1;
