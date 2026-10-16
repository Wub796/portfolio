/* Real-hardware motion evidence for the scene and the two portfolio canvases.

   Every other suite runs on the listener that deliberately has no GPU, which
   is the right listener for compositor correctness but proves nothing about
   how the page paces on a real machine. This one drives a Chrome with the GPU
   enabled, asserts the renderer is hardware rather than SwiftShader, and then
   measures frame pacing, layout work and canvas paint rate.

   Node built-ins only. Needs the static server on :8000 and a Chrome started
   with the GPU live (see reports/orbit/REPORT.md).

   Usage: node tests/gpu-motion.mjs                                          */
import fs from 'node:fs/promises';

const port = process.env.GPU_CHROME_PORT || '9229';
const base = 'http://127.0.0.1:8000';
const output = new URL('../reports/orbit/', import.meta.url);
const diag = new URL('../reports/orbit/diag/', import.meta.url);
await fs.mkdir(output, { recursive: true });
await fs.mkdir(diag, { recursive: true });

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
  const timer = setTimeout(() => { pending.delete(n); reject(new Error('CDP timeout: ' + method)); }, 40000);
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
  for (let i = 0; i < tries; i++) { if (await ev(expression)) return true; await sleep(100); }
  throw new Error('Timeout: ' + expression);
};
const metrics = async () => {
  const { metrics: list } = await send('Performance.getMetrics');
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(new URL(name + '.png', diag), Buffer.from(s.data, 'base64'));
};
/* frame pacing, sampled by the page's own rAF clock */
const pace = (ms) => ev(`new Promise((resolve) => {
  const gaps = [];
  const start = performance.now();
  let last = start;
  const tick = (now) => {
    gaps.push(now - last);
    last = now;
    if (now - start < ${ms}) { requestAnimationFrame(tick); return; }
    const sorted = gaps.slice().sort((a, b) => a - b);
    const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] || 0;
    resolve({
      frames: gaps.length,
      seconds: (now - start) / 1000,
      fps: Math.round((gaps.length / ((now - start) / 1000)) * 10) / 10,
      meanGap: Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 100) / 100,
      p95Gap: Math.round(at(0.95) * 100) / 100,
      maxGap: Math.round(Math.max(...gaps) * 100) / 100,
      longFrames: gaps.filter((g) => g > 25).length,
    });
  };
  requestAnimationFrame(tick);
})`);

const report = {
  at: new Date().toISOString(),
  environment: `Chrome with the GPU enabled (port ${port}), 1440x1000, real Metal/ANGLE renderer`,
  checks: [], failures: [], measurements: {},
};
const check = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) });
  if (!pass) report.failures.push(name + (detail === undefined ? '' : ' → ' + JSON.stringify(detail)));
  console.log(pass ? 'PASS' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail));
};

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Performance.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
  await send('Page.navigate', { url: base + '/index.html?gpu=' + Date.now() });
  await wait(`document.readyState==='complete' && !!window.__scene3d`);

  /* ---------- 1. This is a real renderer, not a software rasteriser ---------- */
  const gpu = await ev(`(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { renderer: 'none', vendor: 'none' };
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      version: gl.getParameter(gl.VERSION),
    };
  })()`);
  report.measurements.gpu = gpu;
  check('The listener is running on hardware acceleration, not SwiftShader',
    !!gpu.renderer && !/swiftshader|software|llvmpipe/i.test(gpu.renderer), gpu);

  /* the scene itself is drawing into a real WebGL context */
  const sceneGpu = await ev(`(() => {
    const c = document.getElementById('scene3d');
    if (!c) return null;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { context: 'none' };
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return { context: 'live', renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), lost: gl.isContextLost() };
  })()`);
  report.measurements.sceneGpu = sceneGpu;
  check('The planet canvas holds a live WebGL context on that renderer',
    sceneGpu && sceneGpu.context === 'live' && !sceneGpu.lost, sceneGpu);

  /* ---------- 2. Frame pacing on the landing scene ----------
     Measured after the scene has booted: module fetch, shader compile and the
     first procedural planet build are start-up cost, not steady-state pacing,
     and folding them into the sample would measure the network, not the page. */
  await sleep(2500);
  const skyPace = await pace(2500);
  report.measurements.solPace = skyPace;
  check('The landing scene paces at display rate on real hardware',
    skyPace.fps >= 55 && skyPace.longFrames <= 2, skyPace);
  await shot('gpu-sol');

  /* ---------- 3. A docked planet: does the orbital rig cost layout? ---------- */
  await send('Page.navigate', { url: base + '/studies.html?gpu=' + Date.now() });
  await wait(`document.readyState==='complete' && window.__orbitDock && document.querySelector('.orb__body[tabindex="0"]')`);
  await sleep(1200);
  const idleBefore = await metrics();
  const idlePace = await pace(2000);
  const idleAfter = await metrics();
  const layoutCount = idleAfter.LayoutCount - idleBefore.LayoutCount;
  const layoutDuration = +(idleAfter.LayoutDuration - idleBefore.LayoutDuration).toFixed(4);
  report.measurements.idleFlight = { ...idlePace, layoutCount, layoutDuration };
  check('Orbital flight subscribes to the compositor, not to layout, on real hardware',
    layoutCount === 0 && layoutDuration === 0, { layoutCount, layoutDuration });
  check('The docked-planet scene holds display rate', idlePace.fps >= 50 && idlePace.longFrames <= 2, idlePace);

  /* open a vessel and repeat: reading a planet must not add layout either */
  await ev(`document.querySelector('.orb__body[tabindex="0"]').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(`window.__orbitDock.getState().openIndex >= 0`);
  /* the open transition mounts the reading panel, which costs layout once.
     That is mounting, not animation, so it is measured separately and the
     steady-state window starts after it has settled. */
  const openBefore = await metrics();
  await sleep(1400);
  const openAfter = await metrics();
  const openingLayouts = openAfter.LayoutCount - openBefore.LayoutCount;
  await sleep(800);
  const dockedBefore = await metrics();
  const dockedPace = await pace(2500);
  const dockedAfter = await metrics();
  const dockedLayout = dockedAfter.LayoutCount - dockedBefore.LayoutCount;
  report.measurements.dockedFlight = {
    ...dockedPace,
    openingLayouts,
    layoutCount: dockedLayout,
    layoutDuration: +(dockedAfter.LayoutDuration - dockedBefore.LayoutDuration).toFixed(4),
  };
  check('Reading a docked planet adds no recurring layout work',
    dockedLayout === 0 && dockedPace.fps >= 55 && dockedPace.longFrames <= 2, report.measurements.dockedFlight);
  check('Opening the reading panel lays out once to mount, and never again',
    openingLayouts <= 2, { openingLayouts });
  await shot('gpu-docked');

  /* ---------- 4. The two portfolio canvases, measured rather than asserted ---------- */
  await send('Page.navigate', { url: base + '/index.html?gpu-canvas=' + Date.now() });
  await wait(`document.readyState==='complete' && !!document.getElementById('airbrakeCanvas')`);
  await ev(`document.getElementById('airbrakeCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(700);
  /* count real draw calls by instrumenting the widget's own clear, which is the
     first statement of every frame it paints */
  await ev(`(() => {
    const c = document.getElementById('airbrakeCanvas');
    const ctx = c.getContext('2d');
    if (!ctx.__paced) {
      const real = ctx.clearRect.bind(ctx);
      window.__abPaints = 0;
      ctx.clearRect = function () { window.__abPaints++; return real.apply(ctx, arguments); };
      ctx.__paced = true;
    }
    window.__abPaints = 0;
    return true;
  })()`);
  const canvasPace = await pace(2500);
  const paints = await ev(`window.__abPaints`);
  report.measurements.airbrakeCanvas = { paints, pace: canvasPace, paintsPerSecond: Math.round((paints / canvasPace.seconds) * 10) / 10 };
  check('The airbrake sandbox redraws once per displayed frame on real hardware',
    paints >= Math.floor(canvasPace.frames * 0.9) && paints <= Math.ceil(canvasPace.frames * 1.1),
    { paints, frames: canvasPace.frames });
  check('The sandbox does not cost frames on real hardware', canvasPace.fps >= 50 && canvasPace.longFrames <= 2, canvasPace);
  await shot('gpu-airbrake');

  await ev(`document.getElementById('trajCanvas').scrollIntoView({behavior:'instant',block:'center'})`);
  await sleep(900);
  const transferPace = await pace(2000);
  report.measurements.transferCanvas = transferPace;
  check('The transfer console also holds display rate while it animates',
    transferPace.fps >= 50 && transferPace.longFrames <= 2, transferPace);

  /* ---------- 5. Paused-animation reads inside a single page expression ----------
     The earlier report claimed computed transforms of a paused animation go
     stale unless every sample crosses the CDP boundary. That would make any
     in-page motion probe untrustworthy, so it is measured here directly:
     seek a running animation to four points and read its computed transform
     and clip-path in place, then repeat one seek with the read in a separate
     expression and compare. */
  const inPage = await ev(`(() => {
    const running = document.getAnimations().filter((a) => a.effect && a.effect.target && a.playState === 'running');
    const a = running.find((an) => {
      const t = getComputedStyle(an.effect.target);
      return t.transform !== 'none' && t.transform !== 'matrix(1, 0, 0, 1, 0, 0)';
    }) || running[0];
    if (!a) return { error: 'no running animation found', running: 0 };
    const target = a.effect.target;
    const timing = a.effect.getTiming();
    const dur = timing.duration;
    a.pause();
    const read = (fraction) => {
      a.currentTime = dur * fraction;
      const cs = getComputedStyle(target);
      return { at: Math.round(fraction * 100) / 100, transform: cs.transform, clipPath: cs.clipPath, opacity: cs.opacity };
    };
    const samples = [0.1, 0.35, 0.6, 0.85].map(read);
    a.play();
    return {
      name: a.animationName || a.id || 'waapi:' + (a.constructor && a.constructor.name),
      target: (target.className || '').toString().slice(0, 40),
      duration: dur,
      samples,
      distinctTransforms: new Set(samples.map((s) => s.transform)).size,
      distinctClips: new Set(samples.map((s) => s.clipPath)).size,
    };
  })()`);
  report.measurements.pausedSeek = inPage;
  check('A paused animation seeks to distinct transforms inside one page expression',
    !inPage.error && inPage.distinctTransforms >= 3, inPage.error || { name: inPage.name, distinctTransforms: inPage.distinctTransforms, distinctClips: inPage.distinctClips });

  /* the same seek, but read from a separate expression: the two must agree */
  const crossing = await ev(`(() => {
    const running = document.getAnimations().filter((a) => a.effect && a.effect.target);
    const a = running.find((an) => getComputedStyle(an.effect.target).transform !== 'none') || running[0];
    if (!a) return { error: 'no animation' };
    const dur = a.effect.getTiming().duration;
    a.pause();
    a.currentTime = dur * 0.6;
    return { transform: getComputedStyle(a.effect.target).transform };
  })()`);
  const same = inPage.samples ? inPage.samples[2].transform : null;
  report.measurements.crossingRead = crossing;
  check('An in-expression read agrees with a read from a separate expression',
    !!crossing.transform && crossing.transform === same, { inExpression: same, acrossCDP: crossing.transform });

  await send('Page.navigate', { url: base + '/index.html?gpu-clean=' + Date.now() });
  await sleep(1500);
  check('No uncaught exceptions with the GPU live', exceptions.length === 0, exceptions.slice(0, 3));
} catch (err) {
  report.failures.push(String((err && err.message) || err));
  console.error(err);
}

await fs.writeFile(new URL('gpu-motion.json', output), JSON.stringify(report, null, 2));
console.log('\n' + JSON.stringify(report.measurements, null, 1));
console.log(report.failures.length ? `FAIL: ${report.failures.length} check(s)` : 'OK: all real-hardware motion checks passed');
ws.close();
if (report.failures.length) process.exitCode = 1;
