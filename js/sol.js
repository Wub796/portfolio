/* Sol hero: the star-particle name field and the satellite station.
   The real heading and copy stay in the DOM; the canvas samples them. */
const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
const compactQuery = matchMedia("(max-width: 760px)");
const INTRO_SECONDS = 1.5;
const INTRO_STAGGER = 0.18;
let active = null;
let fontsReady = null;
let introPlayed = false;

function loadFonts() {
  if (fontsReady) return fontsReady;
  if (!document.fonts || !document.fonts.load) {
    fontsReady = Promise.resolve();
    return fontsReady;
  }
  fontsReady = Promise.all([
    document.fonts.load('700 100px Rader'),
    document.fonts.load('500 20px Supply-Mono'),
  ]).catch(() => {});
  return fontsReady;
}

function initStation(station, cleanups) {
  const buttons = Array.from(station.querySelectorAll("[data-sol-open]"));
  const panel = station.querySelector("#solInfo");
  const sections = Array.from(panel.querySelectorAll("[data-sol-info]"));
  const close = panel.querySelector(".sol-panel__close");
  let open = null;
  let trigger = null;

  sections.forEach((section) => { section.hidden = true; });

  function openInfo(id, button) {
    if (open === id) {
      closeInfo(true);
      return;
    }
    open = id;
    trigger = button;
    sections.forEach((section) => { section.hidden = section.dataset.solInfo !== id; });
    buttons.forEach((item) => {
      const current = item === button;
      item.setAttribute("aria-expanded", String(current));
      item.classList.toggle("is-open", current);
    });
    panel.classList.add("is-open");
    station.dataset.open = id;
    if (close) close.focus({ preventScroll: true });
  }

  function closeInfo(refocus) {
    if (!open) return;
    open = null;
    panel.classList.remove("is-open");
    delete station.dataset.open;
    buttons.forEach((item) => {
      item.setAttribute("aria-expanded", "false");
      item.classList.remove("is-open");
    });
    sections.forEach((section) => { section.hidden = true; });
    if (refocus && trigger && trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  function onStationClick(event) {
    const button = event.target.closest("[data-sol-open]");
    if (!button) return;
    openInfo(button.dataset.solOpen, button);
  }

  function onKey(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      closeInfo(true);
    }
  }

  function onClose() {
    closeInfo(true);
  }

  station.addEventListener("click", onStationClick);
  document.addEventListener("keydown", onKey);
  if (close) close.addEventListener("click", onClose);

  cleanups.push(() => {
    station.removeEventListener("click", onStationClick);
    document.removeEventListener("keydown", onKey);
    if (close) close.removeEventListener("click", onClose);
  });
}

/* The world preview: a compact in-world plate that follows the projected
   planet. Rail hover/focus drives it too, so keyboard readers get the same
   identification as the pointer. The rail itself carries the real names. */
function initPeek(cleanups) {
  const peek = document.getElementById("solPeek");
  const hero = document.querySelector(".hero--sol");
  if (!peek || !hero) return;
  const nameEl = document.getElementById("solPeekName");
  const roleEl = document.getElementById("solPeekRole");
  const numEl = document.getElementById("solPeekNum");
  const flagEl = document.getElementById("solPeekFlag");
  let shown = null;

  function hide() {
    if (!shown) return;
    shown = null;
    peek.classList.remove("is-on");
  }

  function pickFor(slug) {
    if (typeof window.__getPlanetPicks !== "function") return null;
    return (window.__getPlanetPicks() || []).find((pick) => pick.slug === slug) || null;
  }

  function show(slug) {
    const pick = pickFor(slug);
    if (!pick) { hide(); return; }
    if (shown !== slug) {
      shown = slug;
      nameEl.textContent = pick.name;
      roleEl.textContent = pick.role;
      numEl.textContent = pick.num;
      flagEl.textContent = pick.flag || "WORLD";
      flagEl.classList.toggle("is-flag", !!pick.flag);
      peek.classList.add("is-on");
    }
    const gap = Math.max(16, pick.r * 0.5);
    const above = pick.y - pick.disc - gap;
    const below = pick.y + pick.disc + gap;
    const placeBelow = above < 96 && below < innerHeight - 96;
    peek.dataset.side = placeBelow ? "below" : "above";
    peek.style.setProperty("--peek-x", Math.round(pick.x) + "px");
    peek.style.setProperty("--peek-y", Math.round(placeBelow ? below : above) + "px");
  }

  function refresh() {
    if (hero.hidden || document.documentElement.classList.contains("is-world")) { hide(); return; }
    const slug = window.__planetHover
      || (typeof window.__getPlanetFocus === "function" ? window.__getPlanetFocus() : null);
    if (!slug) { hide(); return; }
    show(slug);
  }

  const timer = setInterval(refresh, 140);
  cleanups.push(() => clearInterval(timer));
}

/* Rail focus/hover selects the matching world so sighted keyboard users can
   connect the named destination to the body it belongs to. */
function initRail(cleanups) {
  const nodes = Array.from(document.querySelectorAll(".rail__node"));
  const bound = [];
  nodes.forEach((node) => {
    const slug = node.dataset.planet;
    if (!slug || slug === "sol") return;
    const select = () => { if (window.__focusPlanet) window.__focusPlanet(slug); };
    const clear = () => { if (window.__focusPlanet) window.__focusPlanet(null); };
    node.addEventListener("mouseenter", select);
    node.addEventListener("focus", select);
    node.addEventListener("mouseleave", clear);
    node.addEventListener("blur", clear);
    bound.push({ node, select, clear });
  });
  cleanups.push(() => {
    bound.forEach(({ node, select, clear }) => {
      node.removeEventListener("mouseenter", select);
      node.removeEventListener("focus", select);
      node.removeEventListener("mouseleave", clear);
      node.removeEventListener("blur", clear);
    });
    if (window.__focusPlanet) window.__focusPlanet(null);
  });
}

function initField(stage, cleanups) {
  const canvas = stage.querySelector("#solField");
  const heading = stage.querySelector(".sol-name");
  const ctx = canvas && canvas.getContext("2d");
  if (!canvas || !heading || !ctx) {
    document.documentElement.classList.remove("sol-boot");
    return;
  }

  const palette = getComputedStyle(document.body);
  const colors = [
    (palette.getPropertyValue("--text") || "#381f13").trim(),
    (palette.getPropertyValue("--accent") || "#a26833").trim(),
    "#fffaf0",
  ];
  /* The glyph ink stays in the warm palette but drops the cream tone, so the
     name reads as dark brown stipple instead of dissolving into the hero. */
  const inks = [colors[0], "#7f3b2d", "#4a2a1a"];
  const nameText = heading.textContent.replace(/\s+/g, " ").trim() || "BENJAMIN WU";

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const coarse = matchMedia("(pointer: coarse)").matches;
  const cap = coarse ? 2600 : 6400;
  const sprites = makeSprites(colors);
  const forced = forcedBodies();

  let particles = [];
  let width = 1;
  let height = 1;
  let rect = null;
  let raf = 0;
  let visible = true;
  let destroyed = false;
  let rebuildTimer = 0;
  let intro = false;
  let introTime = 0;
  let last = 0;
  let lastPulls = null;
  let warpTimer = 0;
  const pointer = { x: 0, y: 0, active: false };

  function refreshRect() {
    rect = stage.getBoundingClientRect();
  }

  function measure() {
    refreshRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function fitFont(offCtx, text, maxWidth, startSize) {
    try { offCtx.letterSpacing = "-0.02em"; } catch (_) {}
    offCtx.font = '700 ' + startSize + 'px Rader, sans-serif';
    const widthPerPx = offCtx.measureText(text).width / startSize;
    return widthPerPx ? Math.min(startSize, maxWidth / widthPerPx) : startSize;
  }

  function sample() {
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(width));
    off.height = Math.max(1, Math.round(height));
    const offCtx = off.getContext("2d");
    if (!offCtx) return [];

    const startSize = Math.min(width * 0.42, height * 0.46);
    const nameSize = fitFont(offCtx, nameText, width * 0.96, startSize);
    const x = width * 0.02;
    const baseline = height * (width < 560 ? 0.22 : width < 940 ? 0.32 : 0.48);
    offCtx.fillStyle = "#000";
    offCtx.textBaseline = "alphabetic";
    offCtx.font = '700 ' + nameSize + 'px Rader, sans-serif';
    offCtx.fillText(nameText, x, baseline);

    const data = offCtx.getImageData(0, 0, off.width, off.height).data;
    let points = [];
    const step = coarse ? 5 : width > 1050 ? 3 : 4;
    for (let py = 0; py < height; py += step) {
      for (let px = 0; px < width; px += step) {
        if (data[(Math.floor(py) * off.width + Math.floor(px)) * 4 + 3] > 90) {
          points.push({ x: px, y: py });
        }
      }
    }
    if (points.length > cap) {
      const stride = points.length / cap;
      points = points.filter((_, index) => index % stride < 1);
    }
    return points;
  }

  function makeParticle(point, index) {
    const seed = (index * 2654435761 + 1013904223) >>> 0;
    const roll = seed % 100;
    const kind = roll < 2 ? 3 : roll < 5 ? 2 : roll < 13 ? 1 : 0;
    const color = kind === 3 ? (seed % 3 === 0 ? 2 : 1) : seed % 17 === 0 ? 1 : seed % 31 === 0 ? 2 : 0;
    const size = kind === 3 ? 3.4 + (seed % 17) / 5 : kind === 2 ? 2.2 + (seed % 9) / 5 : kind === 1 ? 2.1 : 1.4 + (seed % 7) / 7;
    return {
      hx: point.x,
      hy: point.y,
      x: point.x,
      y: point.y,
      vx: 0,
      vy: 0,
      size,
      kind,
      color,
      seed,
    };
  }

  /* Spawn on the viewport edge so every particle enters from outside the screen. */
  function launch(p, index) {
    const along = (index * 0.6180339887) % 1;
    const pad = 20 + (index % 7) * 9;
    const edge = index % 4;
    let x, y;
    if (edge === 0) { x = innerWidth * along; y = -pad; }
    else if (edge === 1) { x = innerWidth + pad; y = innerHeight * along; }
    else if (edge === 2) { x = innerWidth * (1 - along); y = innerHeight + pad; }
    else { x = -pad; y = innerHeight * (1 - along); }
    p.sx = x - rect.left;
    p.sy = y - rect.top;
    p.x = p.sx;
    p.y = p.sy;
    p.delay = ((index * 37) % 100) / 100 * INTRO_STAGGER;
  }

  function build() {
    measure();
    const points = sample();
    const animateIn = !introPlayed;
    introPlayed = true;
    particles = points.map(makeParticle);
    forced.forEach((spot, index) => {
      const body = makeParticle({ x: width * spot[0], y: height * spot[1] }, 900 + index);
      body.kind = index % 2 ? 3 : 2;
      body.size = body.kind === 3 ? 4.5 + (index % 3) : 3.2 + (index % 2);
      body.color = index % 3;
      particles.push(body);
    });
    intro = animateIn;
    document.documentElement.classList.toggle("sol-intro", intro);
    if (intro) {
      introTime = 0;
      particles.forEach(launch);
    }
  }

  function bodySprite(color, planet) {
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = 64;
    const c = sprite.getContext("2d");
    if (!c) return sprite;
    c.translate(32, 32);
    c.fillStyle = color;
    c.strokeStyle = color;
    if (planet) {
      c.globalAlpha = 0.9;
      c.beginPath();
      c.ellipse(0, 0, 22, 7, -0.35, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
      c.beginPath();
      c.arc(0, 0, 11, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = colors[2];
      c.globalAlpha = 0.6;
      c.beginPath();
      c.arc(-3, -3, 3.2, 0, Math.PI * 2);
      c.fill();
    } else {
      c.beginPath();
      c.moveTo(-10, -3);
      c.lineTo(-2, -9);
      c.lineTo(8, -5);
      c.lineTo(11, 4);
      c.lineTo(1, 10);
      c.lineTo(-9, 5);
      c.closePath();
      c.fill();
      c.globalAlpha = 0.45;
      c.fillStyle = colors[0];
      c.beginPath();
      c.arc(1, 1, 3, 0, Math.PI * 2);
      c.fill();
    }
    return sprite;
  }

  function makeSprites(paletteColors) {
    const out = [];
    for (let color = 0; color < 3; color++) {
      out[color] = [bodySprite(paletteColors[color], false), bodySprite(paletteColors[color], true)];
    }
    return out;
  }

  function halo(cx, cy, radius, color) {
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    grad.addColorStop(0, color + "55");
    grad.addColorStop(1, color + "00");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function getPulls() {
    if (typeof window.__getNameDistorters !== "function" || !rect) return [];
    /* Keep the warp proportional to the name as the field narrows. */
    const scale = Math.min(1, width / 1440);
    return window.__getNameDistorters().map(({ x, y, reach, pull, clear }) => ({
      x: x - rect.left,
      y: y - rect.top,
      reach: reach * scale,
      pull: pull * scale,
      clear,
    }));
  }

  function warp(p, pulls) {
    let dx = 0;
    let dy = 0;
    for (const pull of pulls) {
      const ox = p.x - pull.x;
      const oy = p.y - pull.y;
      const distance = Math.hypot(ox, oy) || 1;
      let nx = ox / distance;
      let ny = oy / distance;
      if (distance < 2) {
        const angle = (p.seed % 360) * Math.PI / 180;
        nx = Math.cos(angle);
        ny = Math.sin(angle);
      }
      /* Keep a soft hole at each planet's disc and lens the letters around
         its rim; gravitational pull resumes outside the clearance. */
      if (pull.clear && distance < pull.clear) {
        const push = pull.clear - distance + 4;
        dx += nx * push - ny * 3.5;
        dy += ny * push + nx * 3.5;
        continue;
      }
      if (distance > pull.reach) continue;
      const force = (1 - distance / pull.reach) ** 2 * pull.pull;
      dx += nx * force - ny * force * 0.22;
      dy += ny * force + nx * force * 0.22;
    }
    return [dx, dy];
  }

  function draw(activePulls) {
    ctx.clearRect(0, 0, width, height);
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    const pulls = activePulls || getPulls();
    lastPulls = pulls;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const offset = pulls.length ? warp(p, pulls) : [0, 0];
      p.dx = p.x + offset[0];
      p.dy = p.y + offset[1];
      if (p.kind > 1) continue;
      const path = paths[p.color];
      const s = p.size;
      if (p.kind === 1) {
        path.rect(p.dx - s * 1.7, p.dy - 0.5, s * 3.4, 1);
        path.rect(p.dx - 0.5, p.dy - s * 1.7, 1, s * 3.4);
      } else {
        path.rect(p.dx, p.dy, s, s);
      }
    }
    ctx.globalAlpha = 0.95;
    for (let color = 0; color < 3; color++) {
      ctx.fillStyle = inks[color];
      ctx.fill(paths[color]);
    }
    ctx.globalAlpha = 0.98;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.kind < 2) continue;
      const sprite = sprites[p.color][p.kind === 3 ? 1 : 0];
      ctx.save();
      ctx.translate(p.dx, p.dy);
      ctx.rotate((p.seed % 360) * Math.PI / 180);
      ctx.drawImage(sprite, -p.size, -p.size, p.size * 2, p.size * 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (pointer.active) {
      ctx.globalCompositeOperation = "lighter";
      halo(pointer.x, pointer.y, 38, colors[1]);
      ctx.globalCompositeOperation = "source-over";
    }
  }

  /* Planets keep orbiting after the particles settle. Redraw the warp only
     when a distorter has actually moved a visible amount, at 4 Hz. */
  function pullsMoved() {
    const next = getPulls();
    if (!lastPulls || next.length !== lastPulls.length) return next.length || lastPulls.length ? next : null;
    for (let i = 0; i < next.length; i++) {
      if (Math.abs(next[i].x - lastPulls[i].x) > 1.2 || Math.abs(next[i].y - lastPulls[i].y) > 1.2) return next;
    }
    return null;
  }

  function step(frames) {
    const on = pointer.active && visible && !document.hidden;
    if (intro) introTime += frames / 60;
    const elapsed = introTime;
    if (intro && elapsed >= INTRO_SECONDS + INTRO_STAGGER) {
      particles.forEach((p) => { p.x = p.hx; p.y = p.hy; p.vx = 0; p.vy = 0; });
      intro = false;
      document.documentElement.classList.remove("sol-intro");
    }
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (intro) {
        const t = Math.min(1, Math.max(0, (elapsed - p.delay) / INTRO_SECONDS));
        const e = t * t * (3 - 2 * t);
        p.x = p.sx + (p.hx - p.sx) * e;
        p.y = p.sy + (p.hy - p.sy) * e;
        p.vx = 0;
        p.vy = 0;
        if (t < 1) continue;
      }
      let fx = (p.hx - p.x) * 0.055;
      let fy = (p.hy - p.y) * 0.055;
      if (on) {
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const distance = Math.hypot(dx, dy) || 1;
        if (distance < 128) {
          const falloff = 1 - distance / 128;
          fx += (dx / distance) * falloff * 1.7 - (dy / distance) * falloff * 0.9;
          fy += (dy / distance) * falloff * 1.7 + (dx / distance) * falloff * 0.9;
          if (distance < 58) {
            const ring = 32 + (p.seed % 16);
            fx += (dx / distance) * (ring - distance) * 0.022;
            fy += (dy / distance) * (ring - distance) * 0.022;
          }
        }
      }
      p.vx = (p.vx + fx * frames) * Math.pow(0.9, frames);
      p.vy = (p.vy + fy * frames) * Math.pow(0.9, frames);
      p.x += p.vx * frames;
      p.y += p.vy * frames;
      const ox = p.x - p.hx;
      const oy = p.y - p.hy;
      const offset = Math.hypot(ox, oy);
      if (offset > 42) {
        p.x = p.hx + (ox / offset) * 42;
        p.y = p.hy + (oy / offset) * 42;
        p.vx *= 0.7;
        p.vy *= 0.7;
      }
      if (!on && Math.abs(ox) < 0.4 && Math.abs(oy) < 0.4) {
        p.x = p.hx;
        p.y = p.hy;
        p.vx = 0;
        p.vy = 0;
      }
    }
  }

  function moving() {
    if (intro || pointer.active) return true;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.x !== p.hx || p.y !== p.hy || p.vx || p.vy) return true;
    }
    return false;
  }

  function loop(now) {
    raf = 0;
    if (destroyed) return;
    const frames = Math.min(2, Math.max(0.25, (now - (last || now)) / 16.667));
    last = now;
    step(frames);
    draw();
    if (visible && !document.hidden && moving()) raf = requestAnimationFrame(loop);
  }

  function start() {
    if (!raf && visible && !document.hidden && !destroyed) {
      last = 0;
      raf = requestAnimationFrame(loop);
    }
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function burst(x, y) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const dx = p.x - x;
      const dy = p.y - y;
      const distance = Math.hypot(dx, dy) || 1;
      if (distance > 230) continue;
      const force = (1 - distance / 230) * 4.6;
      p.vx += (dx / distance) * force;
      p.vy += (dy / distance) * force;
    }
  }

  function onPointerMove(event) {
    if (!rect) refreshRect();
    const lx = event.clientX - rect.left;
    const ly = event.clientY - rect.top;
    const inside = lx >= 0 && ly >= 0 && lx <= width && ly <= height;
    pointer.active = inside;
    if (inside) {
      pointer.x = lx;
      pointer.y = ly;
      start();
    }
  }

  function onPointerDown(event) {
    if (event.target.closest("a,button,input,textarea,select,[contenteditable]")) return;
    if (!rect) refreshRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x > width || y > height) return;
    pointer.x = x;
    pointer.y = y;
    pointer.active = true;
    burst(x, y);
    start();
  }

  function onLeave() {
    pointer.active = false;
  }

  function onScroll() {
    refreshRect();
    if (pointer.active) {
      const inside = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= width && pointer.y <= height;
      if (!inside) pointer.active = false;
    }
  }

  function rebuild() {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => {
      if (destroyed) return;
      if (intro) return rebuild();
      build();
      refreshRect();
      start();
    }, 120);
  }

  const resizeObserver = "ResizeObserver" in window ? new ResizeObserver(rebuild) : null;
  const intersection = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
      visible = entries[0] ? entries[0].isIntersecting : true;
      if (visible) start(); else stop();
    }, { threshold: 0 })
    : null;

  if (resizeObserver) resizeObserver.observe(stage);
  if (intersection) intersection.observe(stage);

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("blur", onLeave);
  document.addEventListener("mouseleave", onLeave);
  window.addEventListener("scroll", onScroll, { passive: true });

  const onVisibility = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener("visibilitychange", onVisibility);

  cleanups.push(() => {
    destroyed = true;
    document.documentElement.classList.remove("sol-intro", "sol-boot");
    stop();
    clearTimeout(rebuildTimer);
    clearInterval(warpTimer);
    if (window.__getSolField) delete window.__getSolField;
    if (resizeObserver) resizeObserver.disconnect();
    if (intersection) intersection.disconnect();
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("blur", onLeave);
    document.removeEventListener("mouseleave", onLeave);
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("visibilitychange", onVisibility);
  });

  window.__getSolField = () => {
    let maxOffset = 0;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const offset = Math.hypot(p.x - p.hx, p.y - p.hy);
      if (offset > maxOffset) maxOffset = offset;
    }
    return { count: particles.length, maxOffset, intro, moving: moving(), pulls: lastPulls ? lastPulls.length : 0 };
  };

  warpTimer = setInterval(() => {
    if (destroyed || document.hidden || !visible || intro || raf || !particles.length) return;
    const next = pullsMoved();
    if (next) draw(next);
  }, 240);

  function startField() {
    if (destroyed) return;
    try {
      build();
      document.documentElement.classList.add("sol-motion");
      start();
    } catch (error) {
      document.documentElement.classList.remove("sol-motion", "sol-intro");
      console.warn("Sol name field disabled:", error);
    } finally {
      document.documentElement.classList.remove("sol-boot");
    }
  }

  loadFonts().then(startField, startField);
}

function forcedBodies() {
  return [
    [0.82, 0.14], [0.91, 0.24], [0.86, 0.72], [0.7, 0.86], [0.08, 0.86],
    [0.18, 0.12], [0.95, 0.54], [0.03, 0.56], [0.62, 0.07], [0.52, 0.92],
  ];
}

/* Split once so hover can scatter the ASCII; the plain-text layer handles reading. */
function splitNotes() {
  document.querySelectorAll(".sol-rock__fill").forEach((pre) => {
    if (pre.classList.contains("is-split")) return;
    const frag = document.createDocumentFragment();
    let n = 0;
    for (const ch of pre.textContent) {
      if (ch === "\n") {
        frag.append("\n");
        continue;
      }
      const span = document.createElement("span");
      span.textContent = ch === " " ? "\u00a0" : ch;
      const seed = (n * 2654435761 + 1013904223) >>> 0;
      const angle = (seed % 360) * (Math.PI / 180);
      const dist = 8 + (seed % 24);
      span.style.setProperty("--dx", `${(Math.cos(angle) * dist).toFixed(1)}px`);
      span.style.setProperty("--dy", `${(Math.sin(angle) * dist).toFixed(1)}px`);
      span.style.setProperty("--rot", `${(seed % 80) - 40}deg`);
      span.style.setProperty("--d", `${(seed % 10) * 8}ms`);
      frag.append(span);
      n++;
    }
    pre.textContent = "";
    pre.append(frag);
    pre.classList.add("is-split");
  });
}

function initRocks(cleanups) {
  const hero = document.querySelector(".hero--sol");
  const layer = document.querySelector(".sol-rocks");
  const canvas = layer ? layer.querySelector(".sol-rock-dust") : null;
  const ctx = canvas ? canvas.getContext("2d") : null;
  const rocks = layer ? Array.from(layer.querySelectorAll(".sol-rock")) : [];
  if (!hero || !layer || !rocks.length || motionQuery.matches || !matchMedia("(min-width: 941px)").matches) return;

  const paths = [
    { ax: 0.54, ay: 0.32, period: 22, phase: 0.4 },
    { ax: 0.56, ay: 0.3, period: 18, phase: 2.2 },
    { ax: 0.52, ay: 0.34, period: 24, phase: 4.1 },
  ];
  const dustChars = [".", ".", "'", ":", ",", "`", "-", "~", "+", "*"];
  const wakeLife = 3.2;
  const pointer = { x: 0, y: 0, active: false };
  const reach = 300;
  const pull = 26;
  let width = 0;
  let height = 0;
  let raf = 0;
  let last = 0;
  let state = [];
  let dustColor = "";
  let dustGlow = "";

  function measure() {
    width = layer.clientWidth;
    height = layer.clientHeight;
    if (!width || !height) return;
    if (ctx && canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      dustColor = getComputedStyle(layer).getPropertyValue("--text").trim() || "#3a2418";
      dustGlow = getComputedStyle(layer).getPropertyValue("--accent").trim() || "#a26833";
    }
    state = rocks.map((rock, i) => {
      const p = paths[i] || paths[0];
      return {
        rock,
        cx: rock.offsetLeft + rock.offsetWidth / 2,
        cy: rock.offsetTop + rock.offsetHeight / 2,
        ax: width * p.ax,
        ay: height * p.ay,
        period: p.period,
        phase: p.phase,
        t: 0,
        gx: 0, gy: 0, wake: [], lastWakeX: 0, lastWakeY: 0,
      };
    });
  }

  function updatePointer(event) {
    const box = layer.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    pointer.x = x;
    pointer.y = y;
    pointer.active = x >= 0 && y >= 0 && x <= box.width && y <= box.height;
  }

  function clearPointer() {
    pointer.active = false;
  }

  function drawWake(dt) {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    for (const s of state) {
      for (const p of s.wake) p.age += dt;
      s.wake = s.wake.filter((p) => p.age < wakeLife);
      for (let i = 0; i < s.wake.length; i++) {
        const p = s.wake[i];
        const next = s.wake[i + 1] || p;
        const dx = p.x - next.x;
        const dy = p.y - next.y;
        const length = Math.hypot(dx, dy) || 1;
        const px = -dy / length;
        const py = dx / length;
        const fade = 1 - p.age / wakeLife;
        const spread = 6 + fade * 26;
        ctx.font = `${Math.max(8, p.size * (0.4 + fade * 0.24)).toFixed(1)}px ui-monospace, Menlo, monospace`;
        ctx.fillStyle = i % 3 === 0 ? dustGlow : dustColor;
        ctx.globalAlpha = fade * 0.95;
        ctx.fillText(p.chars[0], p.x, p.y);
        const side = i % 2 === 0 ? 1 : -1;
        ctx.fillStyle = dustGlow;
        ctx.globalAlpha = fade * 0.65;
        ctx.font = `${Math.max(7, p.size * (0.35 + fade * 0.1)).toFixed(1)}px ui-monospace, Menlo, monospace`;
        ctx.fillText(p.chars[1], p.x + px * spread * 0.5, p.y + py * spread * 0.5);
        ctx.fillStyle = dustColor;
        ctx.globalAlpha = fade * 0.55;
        ctx.fillText(p.chars[2], p.x - px * spread * 0.5, p.y - py * spread * 0.5);
        if (i < 7) {
          ctx.fillStyle = dustGlow;
          ctx.globalAlpha = fade * 0.4;
          ctx.fillText(p.chars[2], p.x + px * spread * 0.85, p.y + py * spread * 0.85);
          ctx.fillText(p.chars[2], p.x - px * spread * 0.85, p.y - py * spread * 0.85);
        }
        if (i % 2 === 0) {
          ctx.fillStyle = dustGlow;
          ctx.globalAlpha = fade * 0.32;
          ctx.font = `${Math.max(5, p.size * 0.28).toFixed(1)}px ui-monospace, Menlo, monospace`;
          ctx.fillText(p.chars[3], p.x + px * spread * 0.95 * side, p.y + py * spread * 0.95 * side);
        }
      }
      const head = s.wake[0];
      if (head) {
        const marks = ["*", "+", ".", "*", "+"];
        ctx.fillStyle = dustGlow;
        ctx.globalAlpha = 0.7;
        ctx.font = `${(head.size * 0.62).toFixed(1)}px ui-monospace, Menlo, monospace`;
        marks.forEach((char, i) => {
          const angle = (i / marks.length) * Math.PI * 2 - Math.PI / 2;
          ctx.fillText(char, head.x + Math.cos(angle) * 17, head.y + Math.sin(angle) * 17);
        });
      }
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (hero.hidden || document.hidden) {
      pointer.active = false;
      return;
    }
    if (!width) {
      measure();
      if (!width) return;
    }
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    for (const s of state) {
      /* a hovered asteroid parks in place so its field note can be read */
      const hovered = s.rock.matches(":hover");
      if (!hovered) s.t += dt;
      const a = (s.t * Math.PI * 2) / s.period + s.phase;
      let x = s.cx + Math.sin(a) * s.ax;
      let y = s.cy + Math.cos(a) * s.ay;
      let gx = 0;
      let gy = 0;
      if (pointer.active && !hovered) {
        const dx = pointer.x - x;
        const dy = pointer.y - y;
        const distance = Math.hypot(dx, dy) || 1;
        if (distance < reach) {
          const force = (1 - distance / reach) ** 2 * pull;
          gx = (dx / distance) * force;
          gy = (dy / distance) * force;
        }
      }
      s.gx += (gx - s.gx) * 0.12;
      s.gy += (gy - s.gy) * 0.12;
      x += s.gx;
      y += s.gy;
      const tx = x - s.cx;
      const ty = y - s.cy;
      s.rock.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
      if (!s.wake.length || Math.hypot(x - s.lastWakeX, y - s.lastWakeY) > 10) {
        const chars = [0, 1, 2, 3].map(() => dustChars[(Math.random() * dustChars.length) | 0]);
        s.wake.unshift({ x, y, age: 0, chars, size: 14 + Math.random() * 6 });
        s.lastWakeX = x;
        s.lastWakeY = y;
      }
    }
    drawWake(dt);
  }

  function start() {
    if (raf) return;
    last = 0;
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  measure();
  start();
  window.addEventListener("pointermove", updatePointer, { passive: true });
  window.addEventListener("resize", measure, { passive: true });
  window.addEventListener("blur", clearPointer);
  hero.addEventListener("pointerleave", clearPointer);
  cleanups.push(() => {
    stop();
    if (ctx) ctx.clearRect(0, 0, width, height);
    window.removeEventListener("pointermove", updatePointer);
    window.removeEventListener("resize", measure);
    window.removeEventListener("blur", clearPointer);
    hero.removeEventListener("pointerleave", clearPointer);
    rocks.forEach((rock) => {
      rock.style.transform = "";
    });
  });
}

function initWorld(cleanups) {
  const hero = document.querySelector(".hero--sol");
  const world = document.getElementById("worldView");
  const portal = document.getElementById("farPortal");
  const back = document.getElementById("solReturn");
  const jump = document.getElementById("spaceJump");
  const jumpLabel = jump ? jump.querySelector(".jump__label") : null;
  const jumpStatus = jump ? jump.querySelector(".jump__status") : null;
  const worldHero = document.querySelector(".world-hero");
  const targetLinks = Array.from(document.querySelectorAll("[data-world-jump]"));
  const timers = [];
  let open = document.documentElement.classList.contains("is-world");
  let jumping = false;
  const JUMP_SWAP_MS = 500;
  const JUMP_END_MS = 1400;

  function resetWorldParallax() {
    if (!worldHero) return;
    worldHero.style.setProperty("--world-x", "0");
    worldHero.style.setProperty("--world-y", "0");
  }

  function onWorldPointer(event) {
    if (!worldHero || event.pointerType !== "mouse" || motionQuery.matches) return;
    const box = worldHero.getBoundingClientRect();
    worldHero.style.setProperty("--world-x", ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
    worldHero.style.setProperty("--world-y", ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
  }

  function syncWorldScroll() {
    document.documentElement.classList.toggle("is-world-scrolled", open && window.scrollY > 24);
  }

  function setWorld(next, focus) {
    open = next;
    document.documentElement.classList.toggle("is-world", open);
    if (world) world.hidden = !open;
    if (hero) hero.hidden = open;
    if (back) back.hidden = !open;
    resetWorldParallax();
    window.scrollTo(0, 0);
    syncWorldScroll();
    if (focus) {
      const heading = open ? world && world.querySelector(".world-title") : portal;
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  function jumpTo(next) {
    if (jumping || open === next) return;
    if (motionQuery.matches) {
      setWorld(next, true);
      return;
    }
    jumping = true;
    document.documentElement.classList.add("is-jumping");
    if (jumpLabel) jumpLabel.textContent = next ? "DEEP FIELD // JUMP" : "SOL // RETURN";
    if (jumpStatus) jumpStatus.textContent = next ? "SOL → DEEP FIELD / 02" : "DEEP FIELD → SOL / 01";
    if (jump) {
      jump.classList.toggle("is-return", !next);
      jump.classList.remove("is-on");
      void jump.offsetWidth;
      jump.classList.add("is-on");
    }
    timers.push(setTimeout(() => setWorld(next, true), JUMP_SWAP_MS));
    timers.push(setTimeout(() => {
      jumping = false;
      document.documentElement.classList.remove("is-jumping");
      if (jump) jump.classList.remove("is-on", "is-return");
    }, JUMP_END_MS));
  }

  function jumpToTarget(link, event) {
    event.preventDefault();
    const target = document.querySelector(link.dataset.worldJump || "");
    if (!target) return;
    if (open) {
      target.scrollIntoView({ behavior: motionQuery.matches ? "auto" : "smooth", block: "start" });
      return;
    }
    jumpTo(true);
    timers.push(setTimeout(() => {
      target.scrollIntoView({ behavior: motionQuery.matches ? "auto" : "smooth", block: "start" });
    }, motionQuery.matches ? 40 : JUMP_END_MS));
  }

  function onPortal() { jumpTo(true); }
  function onBack() { jumpTo(false); }
  function onScroll() { syncWorldScroll(); }
  if (portal) portal.addEventListener("click", onPortal);
  if (back) back.addEventListener("click", onBack);
  if (worldHero) {
    worldHero.addEventListener("pointermove", onWorldPointer, { passive: true });
    worldHero.addEventListener("pointerleave", resetWorldParallax);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  targetLinks.forEach((link) => link.addEventListener("click", (event) => jumpToTarget(link, event)));

  const startOpen = new URLSearchParams(location.search).has("world") || location.hash === "#deep-field";
  if (startOpen || open) setWorld(true, false);

  cleanups.push(() => {
    timers.forEach(clearTimeout);
    if (portal) portal.removeEventListener("click", onPortal);
    if (back) back.removeEventListener("click", onBack);
    if (worldHero) {
      worldHero.removeEventListener("pointermove", onWorldPointer);
      worldHero.removeEventListener("pointerleave", resetWorldParallax);
      resetWorldParallax();
    }
    window.removeEventListener("scroll", onScroll);
    targetLinks.forEach((link) => link.removeEventListener("click", jumpToTarget));
  });
}

export function init() {
  const stage = document.getElementById("solStage");
  if (!stage || document.body.dataset.planet !== "sol") return;
  destroy();
  const useField = !motionQuery.matches && !compactQuery.matches;
  document.documentElement.classList.toggle("sol-boot", useField);
  document.documentElement.classList.add("sol-ready");
  const cleanups = [];
  const station = document.getElementById("solStation");
  if (station) initStation(station, cleanups);
  initPeek(cleanups);
  initRail(cleanups);
  splitNotes();
  initRocks(cleanups);
  initWorld(cleanups);
  active = { cleanups, stage };

  /* Phones and small tablets keep the real heading and skip the particle
     field entirely, so the name is never the scene's hostage. */
  if (!useField) {
    document.documentElement.classList.remove("sol-motion");
    return;
  }

  try {
    initField(document.querySelector(".hero--sol") || stage, cleanups);
  } catch (error) {
    document.documentElement.classList.remove("sol-motion", "sol-boot");
    console.warn("Sol name field disabled:", error);
  }
}

export function destroy() {
  document.documentElement.classList.remove("is-world", "is-world-scrolled", "is-jumping", "sol-intro");
  const back = document.getElementById("solReturn");
  if (back) back.hidden = true;
  /* A breakpoint rebuild must start from the landing, not a half-torn Deep Field. */
  const hero = document.getElementById("hero");
  if (hero) hero.hidden = false;
  const world = document.getElementById("worldView");
  if (world) world.hidden = true;
  const jump = document.getElementById("spaceJump");
  if (jump) jump.classList.remove("is-on", "is-return");
  if (!active) {
    document.documentElement.classList.remove("sol-ready", "sol-motion", "sol-boot");
    return;
  }
  active.cleanups.forEach((fn) => {
    try { fn(); } catch (_) {}
  });
  active = null;
  document.documentElement.classList.remove("sol-ready", "sol-motion", "sol-boot");
}

motionQuery.addEventListener("change", () => {
  if (document.getElementById("solStage")) init();
});
compactQuery.addEventListener("change", () => {
  if (document.getElementById("solStage")) init();
});
document.addEventListener("bw:page-leave", destroy);
