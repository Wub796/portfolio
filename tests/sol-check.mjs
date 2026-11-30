/* SOL — the immersive hero contract.

   Real CDP input against the running site: no nav in the DOM, a star-particle
   name that holds still, deforms under the pointer and returns, a nebula burst
   on the comet canvas, the satellite panel's aria/focus contract, a real mouse
   click on a projected planet, and the reduced-motion fallback.

   Needs http.server:8000 and an isolated Chrome with WebGL on :9228
   (SwiftShader is fine).

   Usage: node tests/sol-check.mjs                                        */
import fs from 'node:fs/promises';

const port = process.env.SOL_CHROME_PORT || process.env.ORBIT_CHROME_PORT || '9228';
const base = 'http://127.0.0.1:8000';
const output = new URL('../reports/sol/', import.meta.url);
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
const consoleErrors = [];
ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value || a.description).join(' '));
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
const wait = async (expression, tries = 140) => {
  for (let i = 0; i < tries; i++) { if (await ev(expression)) return true; await sleep(100); }
  throw new Error('Timeout: ' + expression);
};

const report = { at: new Date().toISOString(), environment: 'Headless Chrome 1440×1000, real CDP input, port ' + port, checks: [], failures: [] };
const check = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) });
  if (!pass) report.failures.push(name + (detail === undefined ? '' : ' → ' + JSON.stringify(detail)));
  console.log(pass ? 'PASS' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail));
};
const box = async (selector) => ev(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n)return null;const r=n.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),w:Math.round(r.width),h:Math.round(r.height)}})()`);
const clickAt = async (p) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};
const key = async (key, code, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
};
const sig = (selector) => ev(`(()=>{const c=document.querySelector(${JSON.stringify(selector)});const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let a=0,b=0,ink=0;for(let i=3;i<d.length;i+=53){a=(a+d[i]*31+i)%1000000007;b=(b+d[i-1]*17+i)%1000000007;if(d[i]>10)ink++;}return {sig:a+':'+b,ink}})()`);

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  const url = base + '/index.html?sol-check=' + Date.now();
  await send('Page.navigate', { url });
  await wait(`document.readyState==='complete' && document.documentElement.classList.contains('sol-ready') && document.documentElement.classList.contains('sol-motion') && !document.documentElement.classList.contains('sol-intro') && window.__scene3d?.ok===true && window.__scene3d.arrival===1`);

  check('The top nav is gone from the document', await ev(`!document.querySelector('.nav') && !document.getElementById('navToggle') && !document.getElementById('navLinks')`));
  check('The fixed Dossier / Command cluster is suppressed on Sol', await ev(`getComputedStyle(document.getElementById('navTools')).display==='none'`));

  /* The warp now tracks the live orbits, so stability is measured on the
     particles' home offsets rather than on a frozen canvas signature. */
  let rest = null;
  for (let i = 0; i < 18; i++) {
    const before = await ev(`window.__getSolField ? window.__getSolField() : null`);
    const shot = await sig('#solField');
    await sleep(650);
    const after = await ev(`window.__getSolField ? window.__getSolField() : null`);
    if (before && after && before.maxOffset < 0.6 && after.maxOffset < 0.6 && shot.ink > 600) {
      rest = { ink: shot.ink, maxOffset: after.maxOffset, pulls: after.pulls };
      break;
    }
  }
  check('The star-particle name has ink at rest', rest && rest.ink > 600, rest && { ink: rest.ink });
  check('The particle field holds its rest positions while the orbits move', !!rest && rest.maxOffset < 0.6 && rest.pulls > 0, rest);
  if (!rest) throw new Error('field never settled');
  const trackA = await sig('#solField');
  await sleep(900);
  const trackB = await sig('#solField');
  check('The settled name keeps its warp in step with the orbiting system', trackA.sig !== trackB.sig, { before: trackA.sig, after: trackB.sig });

  const railNames = await ev(`[...document.querySelectorAll('.rail__node')].map(n=>n.innerText.trim()).join(' | ')`);
  check('The orbit rail announces every world by name', /01 · Mission/.test(railNames) && /09 · Deadlines/.test(railNames), railNames);
  await ev(`document.querySelector('.rail__node[data-planet="college"]').focus()`);
  await sleep(400);
  const railPeek = await ev(`(()=>{const p=document.getElementById('solPeek');return{on:p.classList.contains('is-on'),name:document.getElementById('solPeekName').textContent}})()`);
  check('Rail focus introduces and previews the matching world', railPeek.on && railPeek.name === 'College', railPeek);
  await ev(`document.activeElement.blur()`);
  await sleep(250);
  const flagship = await box('.sol-work');
  check('The landing exposes one legible path to the work', !!flagship && flagship.w > 120 && await ev(`getComputedStyle(document.querySelector('.sol-work')).visibility!=='hidden'`), flagship);

  const stage = await ev(`document.querySelector('#solStage').getBoundingClientRect().toJSON()`);
  const inside = { x: Math.round(stage.x + stage.width * 0.52), y: Math.round(stage.y + stage.height * 0.38) };
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: inside.x, y: inside.y });
  await sleep(550);
  const deformed = await sig('#solField');
  check('Pointer movement deforms the name field', deformed.sig !== rest.sig, { before: rest.sig, after: deformed.sig });

  await ev(`document.dispatchEvent(new MouseEvent('mouseleave'))`);
  let returned = null;
  for (let i = 0; i < 45; i++) {
    await sleep(150);
    const field = await ev(`window.__getSolField ? window.__getSolField() : null`);
    const shot = await sig('#solField');
    if (field && field.maxOffset < 0.6 && shot.ink > 600) { returned = { maxOffset: field.maxOffset, ink: shot.ink }; break; }
  }
  check('Particles spring home after the pointer leaves', !!returned, returned);

  /* Click inside the name: a burst on #comet, never a route change.
     Planets orbit through the stage, so choose a point clear of every disc;
     a planet under the click would warp instead of bursting. */
  const burstAt = await ev(`(()=>{
    const r=document.querySelector('#solStage').getBoundingClientRect();
    const picks=window.__getPlanetPicks()||[];
    const spots=[[.52,.38],[.42,.34],[.62,.42],[.45,.46],[.58,.3],[.36,.44],[.66,.34],[.5,.5]];
    for(const [fx,fy] of spots){
      const x=Math.round(r.x+r.width*fx), y=Math.round(r.y+r.height*fy);
      if(!picks.some(p=>Math.hypot(p.x-x,p.y-y)<p.r+40)) return {x,y};
    }
    return {x:Math.round(r.x+r.width*.52),y:Math.round(r.y+r.height*.38)};
  })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: burstAt.x, y: burstAt.y });
  await sleep(700);
  const beforeBurst = await sig('#comet');
  await clickAt(burstAt);
  await sleep(220);
  const afterBurst = await sig('#comet');
  check('Clicking the name bursts the star cursor into a nebula', afterBurst.sig !== beforeBurst.sig, { before: beforeBurst.sig, after: afterBurst.sig });
  check('Clicking the name scatters instead of navigating', await ev(`document.body.dataset.planet==='sol'`));

  /* The landing portal is the second solar system, reached through the jump. */
  const portal = await box('#farPortal');
  check('The landing exposes a clickable Deep Field portal', !!portal && portal.w > 90 && portal.h > 90, portal);
  await clickAt(portal);
  await sleep(150);
  check('The portal plays the space-jump overlay', await ev(`document.documentElement.classList.contains('is-jumping') && document.getElementById('spaceJump').classList.contains('is-on')`));
  await wait(`document.documentElement.classList.contains('is-world') && !document.getElementById('worldView').hidden`, 70);
  await wait(`!document.documentElement.classList.contains('is-jumping')`, 70);
  check('The Deep Field view opens its own solar system', await ev(`getComputedStyle(document.querySelector('.world-hero')).display!=='none' && getComputedStyle(document.getElementById('solStation')).display!=='none'`));

  /* Satellite panel: one open section, real aria, Escape restores focus.
     The satellite is orbiting, so hover first (which pauses it) and re-read
     its box before clicking; a stale box misses the moving target. */
  let sat = await box('[data-sol-open="signals"]');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sat.x, y: sat.y });
  await sleep(120);
  sat = await box('[data-sol-open="signals"]');
  await clickAt(sat);
  await wait(`document.getElementById('solInfo').classList.contains('is-open')`);
  const opened = await ev(`(()=>{const b=document.querySelector('[data-sol-open="signals"]');return{expanded:b.getAttribute('aria-expanded'),controls:b.getAttribute('aria-controls'),openSections:[...document.querySelectorAll('.sol-info:not([hidden])')].map(n=>n.dataset.solInfo),focus:document.activeElement.className,visibility:getComputedStyle(document.getElementById('solInfo')).visibility,text:document.querySelector('#solInfo-signals').innerText.length}})()`);
  check('A satellite opens exactly its own section', opened.openSections.length === 1 && opened.openSections[0] === 'signals' && opened.text > 40, opened);
  check('The satellite reports expanded state and controls', opened.expanded === 'true' && opened.controls === 'solInfo-signals', { expanded: opened.expanded, controls: opened.controls });
  check('The reading panel is visible and takes focus', opened.visibility === 'visible' && /sol-panel__close/.test(opened.focus), { visibility: opened.visibility, focus: opened.focus });

  await key('Escape', 'Escape', 27);
  await wait(`!document.getElementById('solInfo').classList.contains('is-open')`);
  const closed = await ev(`(()=>({expanded:document.querySelector('[data-sol-open="signals"]').getAttribute('aria-expanded'),focus:document.activeElement.getAttribute('data-sol-open'),hidden:document.querySelectorAll('.sol-info:not([hidden])').length}))()`);
  check('Escape closes the panel and restores focus to its satellite', closed.expanded === 'false' && closed.focus === 'signals' && closed.hidden === 0, closed);

  /* The big Sol system is the return control from the Deep Field. */
  const back = await box('#solReturn');
  await clickAt(back);
  await sleep(160);
  check('The parked Sol system plays the return jump', await ev(`document.documentElement.classList.contains('is-jumping')`));
  await wait(`!document.documentElement.classList.contains('is-world') && document.getElementById('worldView').hidden`, 70);
  await sleep(1000);
  check('The landing returns with its hero and portal', await ev(`getComputedStyle(document.getElementById('hero')).display!=='none' && getComputedStyle(document.getElementById('farPortal')).display!=='none'`));

  /* A real mouse click at a projected planet centre must route to that page. */
  const pick = await ev(`(()=>{
    const picks=window.__getPlanetPicks()||[];
    for(const p of picks){
      if(p.x<12||p.x>innerWidth-12||p.y<70||p.y>innerHeight-12) continue;
      const el=document.elementFromPoint(p.x,p.y);
      if(!el||el.closest('a,button,input,textarea,select,.sol-panel')) continue;
      if(window.__pickPlanetAt(p.x,p.y)!==p.slug) continue;
      return p;
    }
    return null;
  })()`);
  check('A clickable planet is exposed through the hero copy', !!pick, pick);
  if (pick) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pick.x, y: pick.y });
    await sleep(450);
    check('Hovering a planet publishes the WARP lock', await ev(`window.__planetHover===${JSON.stringify(pick.slug)}`), pick.slug);
    const peek = await ev(`(()=>{const p=document.getElementById('solPeek');return{on:p.classList.contains('is-on'),name:document.getElementById('solPeekName').textContent,role:document.getElementById('solPeekRole').textContent}})()`);
    check('Hovering a planet introduces it before the warp', peek.on && peek.name === pick.name && peek.role.length > 4, peek);
    let hud = '';
    for (let i = 0; i < 20; i++) {
      hud = await ev(`document.getElementById('cursorHud').innerHTML`);
      if (/WARP/.test(hud)) break;
      await sleep(100);
    }
    check('The HUD names the planet under the cursor', /WARP/.test(hud), hud);
    await clickAt(pick);
    await sleep(120);
    const capture = await ev(`(()=>{const j=document.getElementById('recordJump');if(!j)return {on:false};return {on:j.classList.contains('is-on'),title:j.querySelector('.record-jump__title').textContent,x:parseFloat(j.style.getPropertyValue('--rj-x')),y:parseFloat(j.style.getPropertyValue('--rj-y'))};})()`);
    check('The Sol jump opens a planet-origin record capture', capture.on && capture.title.includes(pick.num) && Math.hypot(capture.x - pick.x, capture.y - pick.y) < pick.r, capture);
    await wait(`document.body.dataset.planet===${JSON.stringify(pick.slug)}`, 90);
    const landed = await ev(`({planet:document.body.dataset.planet,path:location.pathname,nav:!!document.querySelector('.nav'),tools:getComputedStyle(document.getElementById('navTools')).display})`);
    check('A real planet click lands on that planet page', landed.planet === pick.slug && landed.path.endsWith('/' + pick.slug + '.html'), landed);
    check('Planet pages keep the fixed chrome and no top nav', landed.nav === false && landed.tools !== 'none', landed);

    /* A focused planet page still lets the reader pick a different planet. */
    await wait(`window.__scene3d?.arrival===1`, 100);
    await sleep(600);
    const nextPick = await ev(`(()=>{
      const picks=window.__getPlanetPicks()||[];
      for(const p of picks){
        if(p.x<12||p.x>innerWidth-12||p.y<70||p.y>innerHeight-12) continue;
        const el=document.elementFromPoint(p.x,p.y);
        if(el&&el.closest('a,button,input,textarea,select,.rail,#orbitLayer,.sol-panel')) continue;
        if(window.__pickPlanetAt(p.x,p.y)!==p.slug) continue;
        return p;
      }
      return null;
    })()`);
    check('A focused planet page exposes another planet to click', !!nextPick, nextPick);
    if (nextPick) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nextPick.x, y: nextPick.y });
      await sleep(450);
      check('Hovering another planet from a focused page publishes the WARP lock', await ev(`window.__planetHover===${JSON.stringify(nextPick.slug)}`), nextPick.slug);
      await clickAt(nextPick);
      await wait(`document.body.dataset.planet===${JSON.stringify(nextPick.slug)}`, 100);
      const nextLanded = await ev(`({planet:document.body.dataset.planet,path:location.pathname})`);
      check('Clicking another planet while one is focused navigates to it', nextLanded.planet === nextPick.slug && nextLanded.path.endsWith('/' + nextPick.slug + '.html'), nextLanded);
    }

    /* SPA return: the hero module must rebuild, not leave a dead canvas. */
    const home = await box('.rail__node[href="index.html"]');
    if (home) {
      await clickAt(home);
      await wait(`document.body.dataset.planet==='sol' && document.documentElement.classList.contains('sol-motion')`, 100);
      await sleep(1200);
      const rebuilt = await sig('#solField');
      check('Sol rebuilds its field after an SPA round trip', rebuilt.ink > 600 && await ev(`document.querySelectorAll('.sol-sat').length===5 && document.querySelector('#solField').width>300`), { ink: rebuilt.ink });
    }
  }

  /* Reduced motion: real text, no canvas, no field loop. */
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.navigate', { url: base + '/index.html?reduced=' + Date.now() });
  await wait(`document.readyState==='complete' && document.documentElement.classList.contains('sol-ready')`);
  const reduced = await ev(`(()=>{const n=document.querySelector('.sol-name'),c=document.querySelector('#solField'),r=n.getBoundingClientRect();return{motion:document.documentElement.classList.contains('sol-motion'),canvas:getComputedStyle(c).display,width:Math.round(r.width),text:n.innerText.replace(/\\s+/g,' ').trim(),portal:getComputedStyle(document.getElementById('farPortal')).display}})()`);
  check('Reduced motion shows the real name instead of the canvas', reduced.motion === false && reduced.canvas === 'none' && reduced.width > 80 && /BENJAMIN WU/.test(reduced.text), reduced);
  check('Reduced motion still exposes the Deep Field portal', reduced.portal !== 'none', { portal: reduced.portal });
  await clickAt(await box('#farPortal'));
  await wait(`document.documentElement.classList.contains('is-world') && !document.getElementById('worldView').hidden`, 30);
  const reducedWorld = await ev(`(()=>{const st=document.getElementById('solStation');return{sats:[...st.querySelectorAll('.sol-sat')].every(b=>getComputedStyle(b).display==='flex'),title:getComputedStyle(document.querySelector('.world-title')).display!=='none',jump:document.documentElement.classList.contains('is-jumping')}})()`);
  check('Reduced motion skips the jump but opens the second solar system', reducedWorld.sats && reducedWorld.title && !reducedWorld.jump, reducedWorld);

  check('No runtime exceptions', exceptions.length === 0, exceptions.slice(0, 3));
  check('No console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3));
} catch (error) {
  report.failures.push(error.message);
  console.error(error);
} finally {
  await send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
  await fs.writeFile(new URL('check.json', output), JSON.stringify(report, null, 2));
  ws.close();
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
}

console.log(report.failures.length ? `FAIL: ${report.failures.length} check(s)` : 'OK: all Sol checks passed');
if (report.failures.length) process.exitCode = 1;
