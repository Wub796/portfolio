/* ============================================================
   SCENE 3D — ONE CONTINUOUS SOLAR SYSTEM, ONE PAGE PER PLANET.
   Every page boots the same WebGL world: a sun at the origin
   and nine planets on live orbits. Each page is a planet; the
   camera starts at the *previous* planet's framing (handed off
   through sessionStorage by main.js) and flies to this one, so
   navigating feels like traveling through a single system —
   no loading screen, no flash, just a continuous journey.
   Loaded as a module after main.js; degrades silently if
   WebGL / the CDN is unavailable.
   ============================================================ */
import * as THREE from "three";
import { createPlanetTexture, createTerrainTexture, createRingTexture } from "./planet-textures.js";
import { createTwinkleStars } from "./twinkle-stars.js";

try {
  const canvas = document.getElementById("scene3d");
  if (!canvas) throw new Error("no canvas");

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const slug = document.body.dataset.planet || "sol";

  /* the scene is transparent — the fluid sky (mounted by main.js)
     provides the background, themed per page. Keep the dark-page
     palette here for stars / planets so they read on the dark fluid. */
  const darkPage = slug === "deadlines";
  const STAR = darkPage ? 0xe8c89b : 0x523122;
  const PATH = darkPage ? 0x3a352f : 0xb09a7f;

  /* light ⇄ dark palettes — boot uses the page's own, then an SPA flight
     into or out of the dark deadlines planet blends between them live */
  const THEME = {
    starLight: new THREE.Color(0x523122), starDark: new THREE.Color(0xe8c89b),
    pathLight: new THREE.Color(0xb09a7f), pathDark: new THREE.Color(0x3a352f),
  };
  let themeK = darkPage ? 1 : 0;
  let themeTarget = themeK;

  /* the renderer is transparent so the generative fluid sky (fluid-bg,
     mounted by main.js) shows through and the system floats inside it */
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !coarse, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearAlpha(0);

  /* Frame budget is sampled rather than guessed. If a coarse-pointer device
     misses 24 ms p95 after a few seconds, drop to 1× DPR once so the system
     stays responsive; the name field and hit targets are left alone. */
  const perf = { frames: 0, p95: 0, tier: 0, started: 0, lastCalc: 0, samples: [] };
  window.__scenePerf = perf;
  let perfLast = 0;
  function noteFrame(now) {
    if (!perf.started) perf.started = now;
    if (!perfLast) { perfLast = now; return; }
    const dt = now - perfLast;
    perfLast = now;
    if (dt <= 0 || dt > 250) return;
    perf.frames++;
    perf.samples.push(dt);
    if (perf.samples.length > 240) perf.samples.shift();
    if (now - perf.started < 2500 || now - perf.lastCalc < 1500) return;
    perf.lastCalc = now;
    const sorted = perf.samples.slice().sort((a, b) => a - b);
    perf.p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
    if (perf.tier === 0 && coarse && perf.p95 > 24) {
      perf.tier = 1;
      renderer.setPixelRatio(1);
      document.documentElement.classList.add("sol-lite");
      document.dispatchEvent(new CustomEvent("bw:scene-tier", { detail: 1 }));
    }
  }

  const scene = new THREE.Scene();

  const SOL_CAM_Y = 18;
  const SOL_LOOK_Y = 0;
  /* Phones get a wider, lower Sol frame: the real heading holds the top band
     and the system settles underneath it instead of crowding the name. */
  function solFrame() {
    const narrow = window.innerWidth < 760;
    return { radius: narrow ? 41 : 30, y: narrow ? 22 : SOL_CAM_Y, look: narrow ? 4.2 : SOL_LOOK_Y };
  }
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, SOL_CAM_Y, 30);

  /* ------------------------------------------------------------
     PLANET CATALOGUE — expansive wide-orbit cosmic distribution
     d = orbit radius · s = radius · cam = framing offset
     ------------------------------------------------------------ */
  const P = {
    sol:              { n: "Sol",           c: 0xe3a458, s: 2.00, d: 0,    sp: 0,     tilt: 0,     ring: false, cam: [0, 6.2, 48] },
    mission:          { n: "Mission",       c: 0xe3a458, s: 1.45, d: 8.5,  sp: 0.042, tilt: 0.16,  ring: true,  terrain: 0.075, cam: [0, 0.9, 7.5], role: "Purpose and direction" },
    studies:          { n: "Studies",       c: 0xa26833, s: 1.60, d: 11.8, sp: 0.035, tilt: -0.10, ring: false, terrain: 0.09,  cam: [1.6, -0.6, 8.2], role: "Coursework · 4.75 GPA" },
    college:          { n: "College",       c: 0x7f3b2d, s: 1.80, d: 15.2, sp: 0.029, tilt: 0.22,  ring: true,  terrain: 0.02,  cam: [0, 2.4, 9.2], role: "Target schools · Class of 2028" },
    applications:     { n: "Applications",  c: 0x523122, s: 1.95, d: 18.8, sp: 0.024, tilt: -0.16, ring: false, terrain: 0.07,  cam: [-1.7, 0.6, 10.0], role: "Essays · decisions" },
    extracurriculars: { n: "Extracurriculars", c: 0xc9a06b, s: 2.10, d: 22.5, sp: 0.020, tilt: 0.08,  ring: false, terrain: 0.04,  cam: [1.0, -1.5, 10.8], role: "Research · rockets · leadership", flag: "FLAGSHIP · ARES 1" },
    schedule:         { n: "Schedule",      c: 0xb98a5a, s: 2.30, d: 26.2, sp: 0.017, tilt: 0.26,  ring: true,  terrain: 0.015, cam: [0, 1.5, 11.8], role: "A day in the system" },
    meal:             { n: "Meal",          c: 0xd9b26a, s: 2.45, d: 30.0, sp: 0.015, tilt: -0.08, ring: false, terrain: 0.06,  cam: [2.0, 1.1, 12.6], role: "Food and fuel" },
    training:         { n: "Training",      c: 0x8a6a4f, s: 2.60, d: 33.8, sp: 0.013, tilt: 0.12,  ring: false, terrain: 0.1,   cam: [-1.4, -1.1, 13.4], role: "Body · flight prep" },
    deadlines:        { n: "Deadlines",     c: 0xe8c89b, s: 2.80, d: 38.0, sp: 0.011, tilt: -0.20, ring: true,  terrain: 0.07,  cam: [0, -2.2, 14.4], role: "Every date that matters" },
  };

  /* Give planet stations more deep-space clearance without changing Sol's
     original catalogue/framing. The dock's pages space world orbits 35% wider. */
  if (slug !== "sol") Object.keys(P).forEach((k) => { if (k !== "sol") P[k].d *= 1.8; });

  /* flight order — scrolling a page flies you toward the next planet */
  const FLIGHT_ORDER = ["sol", "mission", "studies", "college", "applications", "extracurriculars", "schedule", "meal", "training", "deadlines"];
  function nextOf(k) {
    const i = FLIGHT_ORDER.indexOf(k);
    if (i === -1 || i >= FLIGHT_ORDER.length - 1) return null;
    return FLIGHT_ORDER[i + 1];
  }

  /* ---------- lights ---------- */
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const sunLight = new THREE.PointLight(0xe3a458, 140, 260);
  sunLight.position.set(0, 0, 0);
  scene.add(sunLight);
  const rim = new THREE.PointLight(0xe3d3bc, 60, 160);
  rim.position.set(-18, -8, -24);
  scene.add(rim);

  /* ---------- texture helpers ---------- */
  function radial(inner, outer) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, inner);
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }
  const glowTex = radial("rgba(255,255,255,1)", "rgba(255,255,255,0)");

  function aureoleTex() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.translate(128, 128);
    g.strokeStyle = "rgba(227,164,88,0.95)";
    g.lineWidth = 5;
    g.beginPath();
    g.arc(0, 0, 94, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 2;
    g.globalAlpha = 0.6;
    g.setLineDash([5, 11]);
    g.beginPath();
    g.arc(0, 0, 108, 0, Math.PI * 2);
    g.stroke();
    return new THREE.CanvasTexture(c);
  }

  function nebulaTex(stops) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    stops.forEach((s) => gr.addColorStop(s[0], s[1]));
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }

  /* ---------- star shells ---------- */
  const starLayers = [];
  function starShell(count, rMin, rMax, size, opacity) {
    const pos = new Float32Array(count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.randomDirection().multiplyScalar(rMin + Math.random() * (rMax - rMin));
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: STAR, size, map: glowTex, transparent: true, opacity: opacity * (darkPage ? 0.5 : 0.4),
      depthWrite: false, blending: THREE.NormalBlending, sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    starLayers.push({ pts, mat, size, opacity });
  }
  starShell(coarse ? 300 : 800, 40, 150, 0.5, 0.8);
  starShell(coarse ? 200 : 600, 14, 44, 0.26, 0.5);
  starShell(coarse ? 100 : 300, 5, 18, 0.15, 0.35);
  starShell(coarse ? 260 : 720, 26, 90, 0.18, 0.45);

  const twinkle = createTwinkleStars({
    scene, color: STAR, map: glowTex, coarse, dpr: renderer.getPixelRatio(),
  });

  const dust = (() => {
    const count = coarse ? 260 : 760;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 36 + Math.random() * 96;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (Math.random() + Math.random() + Math.random() - 1.5) * 16;
      pos[i * 3 + 2] = Math.sin(a) * r - 18;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: STAR, size: coarse ? 0.4 : 0.24, map: glowTex, transparent: true,
      opacity: darkPage ? 0.2 : 0.3, depthWrite: false, sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    return { pts, mat };
  })();

  /* ---------- nebulae ---------- */
  const nebDefs = darkPage ? [
    [[0, "rgba(232,200,155,0)"], [0.55, "rgba(232,200,155,0.14)"], [1, "rgba(232,200,155,0)"]],
    [[0, "rgba(162,104,51,0)"], [0.5, "rgba(162,104,51,0.2)"], [1, "rgba(162,104,51,0)"]],
    [[0, "rgba(82,49,34,0)"], [0.55, "rgba(82,49,34,0.28)"], [1, "rgba(82,49,34,0)"]],
    [[0, "rgba(58,52,44,0)"], [0.55, "rgba(58,52,44,0.4)"], [1, "rgba(58,52,44,0)"]],
    [[0, "rgba(255,214,120,0)"], [0.55, "rgba(255,214,120,0.1)"], [1, "rgba(255,214,120,0)"]],
    [[0, "rgba(201,160,107,0)"], [0.55, "rgba(201,160,107,0.18)"], [1, "rgba(201,160,107,0)"]],
  ] : [
    [[0, "rgba(227,211,188,0)"], [0.55, "rgba(227,211,188,0.7)"], [1, "rgba(227,211,188,0)"]],
    [[0, "rgba(227,164,88,0)"], [0.5, "rgba(227,164,88,0.4)"], [1, "rgba(227,164,88,0)"]],
    [[0, "rgba(162,104,51,0)"], [0.55, "rgba(162,104,51,0.35)"], [1, "rgba(162,104,51,0)"]],
    [[0, "rgba(127,59,45,0)"], [0.55, "rgba(127,59,45,0.3)"], [1, "rgba(127,59,45,0)"]],
    [[0, "rgba(255,247,230,0)"], [0.5, "rgba(255,247,230,0.55)"], [1, "rgba(255,247,230,0)"]],
    [[0, "rgba(201,160,107,0)"], [0.55, "rgba(201,160,107,0.34)"], [1, "rgba(201,160,107,0)"]],
  ];
  const nebulas = [];
  nebDefs.forEach((stops, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: nebulaTex(stops), transparent: true, opacity: 0.5,
      blending: THREE.NormalBlending, depthWrite: false,
    }));
    const a = (i / nebDefs.length) * Math.PI * 2 + 0.6;
    s.position.set(Math.cos(a) * 46, (i % 2 ? 1 : -1) * 9, Math.sin(a) * 46 - 20);
    s.scale.setScalar(58 + (i % 3) * 22 + (i > 3 ? 14 : 0));
    scene.add(s);
    nebulas.push(s);
  });

  /* ---------- the sun ---------- */
  const sun = new THREE.Group();
  const sunMat = new THREE.MeshBasicMaterial({
    map: createPlanetTexture("schedule", 0xffc470, false),
    color: 0xffd988,
  });
  sun.add(new THREE.Mesh(new THREE.SphereGeometry(P.sol.s, 48, 36), sunMat));
  sun.add(new THREE.Mesh(
    new THREE.IcosahedronGeometry(P.sol.s * 1.28, 3),
    new THREE.MeshBasicMaterial({ wireframe: true, color: 0xffe8c2, transparent: true, opacity: 0.35 })
  ));
  const corona = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radial("rgba(255,214,120,0.9)", "rgba(255,214,120,0)"),
    transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  corona.scale.set(18, 18, 1);
  sun.add(corona);
  const sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radial("rgba(227,164,88,0.55)", "rgba(227,164,88,0)"),
    transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sunHalo.scale.set(44, 44, 1);
  sun.add(sunHalo);
  scene.add(sun);

  /* ---------- shared geometries for planets & satellites ---------- */
  const sharedSphereGeo = new THREE.SphereGeometry(1, 192, 128);
  const sharedSatGeo = new THREE.SphereGeometry(0.1, 16, 16);
  const sharedRingGeo = new THREE.RingGeometry(1.35, 2.25, 64);
  const atmoTex = radial("rgba(255,255,255,0.6)", "rgba(255,255,255,0)");

  /* The survey grid rides the displaced surface itself: a detached wire shell
     cannot follow terrain and reads as floating or clipped. */
  function addSurfaceGrid(material, color) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.gridColor = { value: color };
      shader.fragmentShader = "uniform vec3 gridColor;\n" + shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec2 gridUv = vMapUv * vec2(12.0, 6.0);
        vec2 gridEdge = abs(fract(gridUv) - 0.5);
        float gridLine = 1.0 - smoothstep(0.008, 0.022, min(gridEdge.x, gridEdge.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, gridColor, gridLine * 0.34);`
      );
    };
  }

  /* ---------- planets ---------- */
  const bodies = {};
  const sats = [];
  const pathMats = [];
  Object.keys(P).forEach((k, i) => {
    if (k === "sol") return;
    const cfg = P[k];
    const g = new THREE.Group();

    const terrainTex = createTerrainTexture(k);
    const planetTex = createPlanetTexture(k, cfg.c, darkPage, terrainTex.image);

    const coreMat = new THREE.MeshStandardMaterial({
      map: planetTex,
      bumpMap: terrainTex,
      bumpScale: Math.max(0.02, cfg.terrain * 1.4),
      displacementMap: terrainTex,
      displacementScale: cfg.terrain,
      displacementBias: -cfg.terrain * 0.5,
      roughness: 0.72,
      roughnessMap: terrainTex,
      metalness: 0.05,
      emissive: new THREE.Color(cfg.c).multiplyScalar(darkPage ? 0.32 : 0.08),
    });
    addSurfaceGrid(coreMat, new THREE.Color(0xffe8c2));
    const core = new THREE.Mesh(sharedSphereGeo, coreMat);
    core.scale.setScalar(cfg.s);

    const atmo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: atmoTex, transparent: true, opacity: darkPage ? 0.22 : 0.14, depthWrite: false,
    }));
    atmo.scale.set(cfg.s * 3.4, cfg.s * 3.4, 1);
    g.add(core, atmo);

    if (cfg.ring) {
      const ringMat = new THREE.MeshStandardMaterial({
        map: createRingTexture(cfg.c),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        roughness: 0.6,
        metalness: 0.1,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(sharedRingGeo, ringMat);
      ringMesh.scale.setScalar(cfg.s);
      ringMesh.rotation.set(1.72, 0.35, 0.12);
      g.add(ringMesh);
    }

    /* The flagship world carries Ares 1, so it gets a camera-facing halo
       ring that stays distinct at any orbit angle. */
    if (cfg.flag) {
      const flagHalo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: radial("rgba(227,164,88,0.55)", "rgba(227,164,88,0)"),
        transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      flagHalo.scale.set(cfg.s * 5.4, cfg.s * 5.4, 1);
      g.add(flagHalo);
      const flagRing = new THREE.Sprite(new THREE.SpriteMaterial({
        map: aureoleTex(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      flagRing.scale.set(cfg.s * 5.4, cfg.s * 5.4, 1);
      g.add(flagRing);
    }

    for (let j = 0; j < 2; j++) {
      const m = new THREE.Mesh(
        sharedSatGeo,
        new THREE.MeshStandardMaterial({ color: cfg.c, emissive: cfg.c, emissiveIntensity: 0.85 })
      );
      g.add(m);
      sats.push({ m, r: cfg.s * 1.22 + j * 0.55, ph: (j / 2) * Math.PI * 2 + k.length, sp: 0.55 + j * 0.35 });
    }

    /* orbit path — a tilted circle matching the planet's motion */
    const path = new THREE.Mesh(
      new THREE.RingGeometry(cfg.d - 0.04, cfg.d + 0.04, 64),
      new THREE.MeshBasicMaterial({ color: PATH, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
    );
    path.rotation.x = cfg.tilt - Math.PI / 2;
    scene.add(path);
    pathMats.push(path.material);

    scene.add(g);
    bodies[k] = { cfg, g, core, phase: (i / 9) * Math.PI * 2 + (Math.random() - 0.5) * 0.4 };
  });

  /* ---------- belt debris & comet ---------- */
  function asteroidBelt(radius, count, size, color) {
    const mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.08, flatShading: true }),
      count
    );
    const rock = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius + (Math.random() - 0.5) * radius * 0.09;
      rock.position.set(Math.cos(a) * r, (Math.random() - 0.5) * radius * 0.04, Math.sin(a) * r);
      rock.rotation.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      rock.scale.setScalar(size * (0.4 + Math.random()));
      rock.updateMatrix();
      mesh.setMatrixAt(i, rock.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  const beltScale = slug === "sol" ? 1 : 1.8;
  const belts = [
    asteroidBelt(20.6 * beltScale, coarse ? 110 : 240, 0.24, 0x8a6a4f),
    asteroidBelt(42.5 * beltScale, coarse ? 50 : 120, 0.32, 0x6b4d37),
  ];
  const beltAnchors = [];
  belts.forEach((belt) => {
    const matrix = new THREE.Matrix4();
    const spot = new THREE.Vector3();
    const samples = Math.min(8, belt.count);
    for (let i = 0; i < samples; i++) {
      belt.getMatrixAt(Math.floor((i / samples) * belt.count), matrix);
      beltAnchors.push(spot.setFromMatrixPosition(matrix).clone());
    }
  });

  const comet = new THREE.Group();
  const cometHead = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radial("rgba(255,247,226,1)", "rgba(227,164,88,0)"),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  cometHead.scale.set(1.4, 1.4, 1);
  const tailCount = coarse ? 48 : 96;
  const tailPos = new Float32Array(tailCount * 3);
  const tailCol = new Float32Array(tailCount * 3);
  const tailTint = new THREE.Color(0xe3a458);
  for (let i = 0; i < tailCount; i++) {
    const t = i / tailCount;
    const spread = 0.15 + t * 1.6;
    tailPos[i * 3] = (Math.random() - 0.5) * spread;
    tailPos[i * 3 + 1] = (Math.random() - 0.5) * spread;
    tailPos[i * 3 + 2] = -1.4 - t * 14;
    const fade = 1 - t * 0.85;
    tailCol[i * 3] = tailTint.r * fade;
    tailCol[i * 3 + 1] = tailTint.g * fade;
    tailCol[i * 3 + 2] = tailTint.b * fade;
  }
  const tailGeo = new THREE.BufferGeometry();
  tailGeo.setAttribute("position", new THREE.BufferAttribute(tailPos, 3));
  tailGeo.setAttribute("color", new THREE.BufferAttribute(tailCol, 3));
  const cometTail = new THREE.Points(tailGeo, new THREE.PointsMaterial({
    size: coarse ? 0.5 : 0.34, map: glowTex, transparent: true, opacity: 0.6,
    vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  cometTail.frustumCulled = false;
  comet.add(cometHead, cometTail);
  scene.add(comet);
  const cometReach = slug === "sol" ? 24 : 42;
  let cometT = 0.8, cometAge = 0;
  function placeComet(dt) {
    cometAge += dt;
    cometT += dt * 0.05;
    comet.position.set(
      Math.cos(cometT) * cometReach,
      Math.sin(cometT * 0.7) * 5 + 2,
      Math.sin(cometT) * cometReach * 0.65 - 5
    );
    comet.lookAt(0, 0, 0);
    cometTail.rotation.z += dt * 0.06;
    cometTail.material.opacity = 0.45 + Math.sin(cometAge * 1.7) * 0.12;
  }
  placeComet(0);

  /* ---------- framing: where the camera sits for a planet ---------- */
  function planetPos(k, t) {
    const cfg = P[k];
    if (k === "sol") return new THREE.Vector3(0, 0, 0);
    const a = bodies[k].phase + t * cfg.sp;
    return new THREE.Vector3(
      Math.cos(a) * cfg.d,
      Math.sin(a) * cfg.d * Math.sin(cfg.tilt),
      Math.sin(a) * cfg.d * Math.cos(cfg.tilt)
    );
  }
  function frameOf(k, t) {
    const cfg = P[k];
    if (k === "sol") {
      const f = solFrame();
      return { pos: new THREE.Vector3(0, f.y, f.radius), look: new THREE.Vector3(0, f.look, 0) };
    }
    const pp = planetPos(k, t);
    return {
      pos: new THREE.Vector3(pp.x + cfg.cam[0], pp.y + cfg.cam[1], pp.z + cfg.cam[2]),
      look: pp.clone().add(new THREE.Vector3(0, document.documentElement.classList.contains("orb-ready") ? cfg.s * .28 : 0, 0)),
    };
  }

  /* ---------- snapshot & seamless state handoff ---------- */
  let simT = 0;
  let lastPlanet = null;
  let lastCamPos = null;
  let lastCamLook = null;
  try {
    lastPlanet = sessionStorage.getItem("bw-last-planet");
    const posStr = sessionStorage.getItem("bw-last-cam-pos");
    const lookStr = sessionStorage.getItem("bw-last-cam-look");
    const timeStr = sessionStorage.getItem("bw-last-sim-t");
    if (posStr) lastCamPos = JSON.parse(posStr);
    if (lookStr) lastCamLook = JSON.parse(lookStr);
    if (timeStr) simT = parseFloat(timeStr) || 0;
  } catch (e) { /* ignore */ }

  let currentSlug = slug;
  let fromSlug = lastPlanet && P[lastPlanet] && lastPlanet !== currentSlug ? lastPlanet : null;
  let toFrame = frameOf(currentSlug, simT);

  let fromFrame;
  if (lastCamPos && lastCamLook && fromSlug) {
    fromFrame = {
      pos: new THREE.Vector3(lastCamPos[0], lastCamPos[1], lastCamPos[2]),
      look: new THREE.Vector3(lastCamLook[0], lastCamLook[1], lastCamLook[2]),
    };
  } else {
    fromFrame = fromSlug ? frameOf(fromSlug, simT) : toFrame;
  }

  let FLY = 2.8;
  let arr = (reduced || !fromSlug) ? 1 : 0;
  let settle = (reduced || !fromSlug) ? 1 : 0;
  let curLook = fromSlug ? fromFrame.look.clone() : toFrame.look.clone();

  /* station spin — drag empty space on a planet page to orbit the camera
     around the focused planet; the look target rides with it so the planet
     stays pinned under its dock */
  const spin = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, drag: null, until: 0 };
  const SPIN_PITCH = 0.55;
  const spinPivot = new THREE.Vector3(), spinOffset = new THREE.Vector3();
  const spinLook = new THREE.Vector3(), spinAxis = new THREE.Vector3();
  const spinQuat = new THREE.Quaternion(), SPIN_UP = new THREE.Vector3(0, 1, 0);

  camera.position.copy(fromSlug ? fromFrame.pos : toFrame.pos);
  camera.lookAt(curLook);

  /* dynamic continuous flight for seamless SPA transition */
  window.__flyToPlanet = function (targetSlug) {
    if (!P[targetSlug]) return;
    if (targetSlug === currentSlug) return;
    fromSlug = currentSlug;
    currentSlug = targetSlug;
    fromFrame = {
      pos: camera.position.clone(),
      look: curLook.clone(),
    };
    toFrame = frameOf(currentSlug, simT);
    arr = reduced ? 1 : 0;
    settle = reduced ? 1 : 0;
    FLY = 2.8;
    spin.yaw = spin.targetYaw = spin.pitch = spin.targetPitch = 0;
    spin.drag = null;
    // Invalidate the previous planet's projection synchronously. The dock must
    // not interpret a stale on-screen anchor as the destination arriving.
    orbitAnchor = { ok: false, slug: targetSlug, visible: false };
    orbitAnchorAt = -Infinity;
    document.dispatchEvent(new CustomEvent('bw:orbit-flight'));
    themeTarget = targetSlug === "deadlines" ? 1 : 0;
    if (window.__scene3d) {
      window.__scene3d.slug = targetSlug;
      window.__scene3d.dark = targetSlug === "deadlines";
    }
    if (reduced) {
      camera.position.copy(toFrame.pos); curLook.copy(toFrame.look); camera.lookAt(curLook);
      Object.keys(bodies).forEach((k) => bodies[k].g.position.copy(planetPos(k, simT)));
      publishOrbitAnchor(performance.now()); renderer.render(scene, camera);
    }
  };

  /* quintic ease-in-out for silky cinematic spacecraft departure & arrival */
  function easeQuint(t) {
    return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
  }

  /* ---------- input ---------- */
  let mx = 0, my = 0, pointerX = -1, pointerY = -1;
  if (!coarse && !reduced) {
    window.addEventListener("mousemove", (e) => {
      mx = (e.clientX / window.innerWidth) * 2 - 1;
      my = (e.clientY / window.innerHeight) * 2 - 1;
      pointerX = e.clientX;
      pointerY = e.clientY;
    }, { passive: true });

    /* A drag that starts on the empty station background spins the system.
       The dock, chrome and page controls keep their own gestures. */
    const spinUI = "a,button,input,textarea,select,[contenteditable],.rail,.nav__tools,.sol-panel,.bw-modal-backdrop,#orbitLayer,.foot";
    window.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary || e.pointerType === "touch") return;
      if (currentSlug === "sol" || arr < 0.98) return;
      if (!document.documentElement.classList.contains("orb-ready") || document.documentElement.classList.contains("orb-open")) return;
      if (window.scrollY > innerHeight * 0.08) return;
      if (e.target.closest && e.target.closest(spinUI)) return;
      spin.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: spin.targetYaw, pitch: spin.targetPitch, moved: false };
    }, { passive: true });
    window.addEventListener("pointermove", (e) => {
      const d = spin.drag;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      spin.targetYaw = d.yaw - dx * 0.006;
      spin.targetPitch = Math.max(-SPIN_PITCH, Math.min(SPIN_PITCH, d.pitch + dy * 0.004));
    }, { passive: true });
    const endSpin = (e) => {
      const d = spin.drag;
      if (!d || (e.pointerId !== undefined && e.pointerId !== d.id)) return;
      if (d.moved) spin.until = performance.now() + 350;
      spin.drag = null;
    };
    window.addEventListener("pointerup", endSpin, { passive: true });
    window.addEventListener("pointercancel", endSpin, { passive: true });
  }

  /* Orbital dock projection: cached at 10 Hz, no DOM layout reads.
     Failure is isolated from the renderer; sol publishes no dock anchor. */
  let orbitAnchor = { ok: false, slug: currentSlug, visible: false }, orbitAnchorAt = -Infinity;
  const orbitPoint = new THREE.Vector3(), orbitEdge = new THREE.Vector3(), orbitSun = new THREE.Vector3();
  window.__getOrbitAnchor = () => orbitAnchor;
  function publishOrbitAnchor(now) {
    if (currentSlug === "sol" || now - orbitAnchorAt < 100) return;
    orbitAnchorAt = now;
    try {
      camera.updateMatrixWorld();
      const pp = planetPos(currentSlug, simT);
      orbitPoint.copy(pp).project(camera);
      orbitEdge.set(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(P[currentSlug].s).add(pp).project(camera);
      orbitSun.set(0, 0, 0).project(camera);
      const x = (orbitPoint.x + 1) * innerWidth / 2, y = (1 - orbitPoint.y) * innerHeight / 2;
      const dx = (orbitSun.x - orbitPoint.x) * innerWidth / 2, dy = (orbitPoint.y - orbitSun.y) * innerHeight / 2;
      const length = Math.hypot(dx, dy) || 1;
      const r = Math.abs(orbitEdge.x - orbitPoint.x) * innerWidth / 2;
      const cfg = P[currentSlug];
      const restingRadius = P[currentSlug].s * innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.hypot(...cfg.cam));
      const ok = Number.isFinite(x + y + r) && orbitPoint.z >= -1 && orbitPoint.z < 1;
      // A tiny distant planet is technically visible, but a full-size UI belt
      // around it reads as a spawn. Reveal only as its disc is properly in view,
      // and let the belt share the final part of its camera approach.
      const visible = ok && x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight && r >= restingRadius * .6;
      orbitAnchor = { x, y, r, slug: currentSlug, visible, scale: arr < 1 ? Math.min(1, r / restingRadius) : 1, sunX: dx / length, sunY: dy / length, ok };
      if (window.__scene3d) window.__scene3d.arrival = arr;
    } catch (_) { orbitAnchor = { ok: false, slug: currentSlug, visible: false }; }
  }

  /* Planet picking on Sol: screen-space distance, not a scene raycast, so the
     tiny dotted hitboxes stay reachable and the cost is independent of the
     scene graph. Hover is sampled at 10 Hz; clicks reuse the same math. */
  let hoverSlug = null, hoverAt = -Infinity;
  let focusSlug = null;
  let pointerKind = "mouse";
  const pickPoint = new THREE.Vector3();
  /* A selected world stays lit while its preview is up, so rail focus and
     touch selection read as the same gesture as hover. */
  window.__focusPlanet = (next) => { focusSlug = next && P[next] ? next : null; };
  window.__getPlanetFocus = () => focusSlug;
  window.addEventListener("pointerdown", (e) => { pointerKind = e.pointerType || "mouse"; }, { passive: true });
  function bodyScreen(k) {
    const b = bodies[k];
    if (!b) return null;
    camera.updateMatrixWorld();
    pickPoint.copy(b.g.position).project(camera);
    if (pickPoint.z < -1 || pickPoint.z > 1) return null;
    const x = (pickPoint.x + 1) * innerWidth / 2;
    const y = (1 - pickPoint.y) * innerHeight / 2;
    const distance = camera.position.distanceTo(b.g.position);
    const projected = P[k].s / distance * (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return {
      slug: k,
      name: P[k].n,
      role: P[k].role || "",
      flag: P[k].flag || "",
      num: String(FLIGHT_ORDER.indexOf(k)).padStart(2, "0"),
      x, y, disc: projected,
      r: Math.max(coarse ? 30 : 22, projected * 1.35),
    };
  }
  function planetAt(x, y) {
    if (arr < 0.98 || document.documentElement.classList.contains("is-world") || document.documentElement.classList.contains("orb-open")) return null;
    let best = null;
    Object.keys(bodies).forEach((k) => {
      if (k === currentSlug) return;
      const body = bodyScreen(k);
      if (!body || body.x < 0 || body.x > innerWidth || body.y < 0 || body.y > innerHeight) return;
      const d = Math.hypot(x - body.x, y - body.y);
      if (d <= body.r && (!best || d < best.d)) best = { ...body, d };
    });
    return best;
  }
  function setPlanetHover(slug) {
    if (slug === hoverSlug) return;
    hoverSlug = slug;
    window.__planetHover = slug;
    if (window.__refreshCursor) window.__refreshCursor();
  }
  function publishPlanetHover(now) {
    if (arr < 0.98 || pointerX < 0) return;
    if (now - hoverAt < 100) return;
    hoverAt = now;
    const overUI = document.elementFromPoint(pointerX, pointerY);
    if (overUI && overUI.closest && overUI.closest("a,button,input,textarea,select,[contenteditable],.sol-panel,.nav__tools,.rail,.bw-modal-backdrop,#orbitLayer")) {
      setPlanetHover(null);
      return;
    }
    const hit = planetAt(pointerX, pointerY);
    setPlanetHover(hit ? hit.slug : null);
  }
  const nameWarpPoint = new THREE.Vector3();
  /* Planets scale their reach with their hit radius; asteroid anchors use a
     fixed screen reach. Strengths are tuned for a 1440-wide field; sol.js
     scales them with width. */
  const NAME_WARP = {
    planet: { pull: 30, reach: 2.2 },
    asteroid: { pull: 14, reach: 36 },
  };
  window.__getNameDistorters = () => {
    camera.updateMatrixWorld();
    const out = [];
    const push = (x, y, reach, pull, clear) => {
      if (x < -reach || x > innerWidth + reach || y < -reach || y > innerHeight + reach) return;
      out.push({ x, y, reach, pull, clear });
    };
    Object.keys(bodies).forEach((k) => {
      if (k === currentSlug) return;
      const body = bodyScreen(k);
      if (body) push(body.x, body.y, body.r * NAME_WARP.planet.reach, NAME_WARP.planet.pull, body.disc * 1.05 + 2);
    });
    for (const spot of beltAnchors) {
      nameWarpPoint.copy(spot).project(camera);
      if (nameWarpPoint.z < -1 || nameWarpPoint.z > 1) continue;
      push(
        (nameWarpPoint.x + 1) * innerWidth / 2,
        (1 - nameWarpPoint.y) * innerHeight / 2,
        NAME_WARP.asteroid.reach,
        NAME_WARP.asteroid.pull,
        0
      );
    }
    return out;
  };
  window.__pickPlanetAt = (x, y) => { const hit = planetAt(x, y); return hit ? hit.slug : null; };
  window.__getPlanetPicks = () => {
    const out = [];
    if (arr < 0.98 || document.documentElement.classList.contains("is-world") || document.documentElement.classList.contains("orb-open")) return out;
    Object.keys(bodies).forEach((k) => { if (k !== currentSlug) { const body = bodyScreen(k); if (body) out.push(body); } });
    return out;
  };
  document.addEventListener("click", (e) => {
    if (arr < 0.98 || performance.now() < spin.until) return;
    if (e.target.closest && e.target.closest("a,button,input,textarea,select,[contenteditable],.sol-panel,.nav__tools,.rail,.bw-modal-backdrop,#orbitLayer")) return;
    const hit = planetAt(e.clientX, e.clientY);
    const touch = pointerKind === "touch";
    if (!hit) {
      if (touch && focusSlug) { focusSlug = null; e.preventDefault(); }
      return;
    }
    e.preventDefault();
    /* Touch has no hover: the first tap introduces the world, the second
       opens it. Rail/pointer users still warp on the first click. */
    if (touch && focusSlug !== hit.slug) {
      focusSlug = hit.slug;
      return;
    }
    focusSlug = null;
    if (window.__warpToPlanet) window.__warpToPlanet(hit.slug, hit);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && focusSlug) focusSlug = null;
  });

  /* ---------- main loop ---------- */
  const clock = new THREE.Clock();
  let dockRecede = 0;

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    noteFrame(now);
    /* The camera flight is wall-clock; capped dt is only for stable integration. */
    const elapsed = clock.getDelta();
    const dt = Math.min(0.05, elapsed);
    simT += dt * 0.7;
    spin.yaw += (spin.targetYaw - spin.yaw) * (1 - Math.exp(-dt * 11));
    spin.pitch += (spin.targetPitch - spin.pitch) * (1 - Math.exp(-dt * 11));

    /* place planets on their orbits — every planet stays visible through
       arrivals and the scroll journey, so nothing pops in or out of the
       sky mid-flight */
    Object.keys(bodies).forEach((k) => {
      bodies[k].g.position.copy(planetPos(k, simT));
      const stationView = currentSlug !== "sol" && document.documentElement.classList.contains("orb-ready");
      const hovered = hoverSlug === k;
      const selected = (hoverSlug || focusSlug) === k;
      const sizeTarget = stationView && k !== currentSlug ? (hovered ? .3 : .24) : selected ? 1.06 : 1;
      const size = bodies[k].g.scale.x + (sizeTarget - bodies[k].g.scale.x) * (1 - Math.exp(-dt * 2));
      bodies[k].g.scale.setScalar(size);
    });
    window.__sceneVis = Object.keys(bodies);

    /* arrival tween: smooth slowed-down orbital arc trajectory */
    if (fromSlug && arr < 1) {
      arr = Math.min(1, arr + elapsed / FLY);
      toFrame = frameOf(currentSlug, simT);
      const e = easeQuint(arr);
      const arcHeight = Math.sin(e * Math.PI) * 3.4;
      camera.position.lerpVectors(fromFrame.pos, toFrame.pos, e);
      camera.position.y += arcHeight;
      camera.position.z += arcHeight * 0.4;
      curLook.lerpVectors(fromFrame.look, toFrame.look, e);
      camera.lookAt(curLook);
      if (arr >= 1) settle = 0;
    }

    /* post-arrival: SCROLL JOURNEY — the camera flies through the system
       as you scroll. On a planet page it arcs over the current planet and
       glides toward the next one (which drifts into frame); on the index
       it swings around the whole system so the planets parade past in the
       background. Idle breathing + mouse parallax are layered on top and
       ease out as the journey deepens. */
    const vel = window.__scrollVel || 0;
    if (arr >= 1) {
      settle = Math.min(1, settle + dt / 0.65);
      const t = simT;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const sc = window.scrollY / maxScroll;
      const scE = sc * sc * (3 - 2 * sc); /* smoothstep — no jerk at either end */
      const dockedWorld = currentSlug !== "sol" && document.documentElement.classList.contains("orb-ready");
      // Keep the station planet under its rig; only leave after Ground Control
      // takes over. Modal scroll does not fly the world toward another planet.
      const dockDeparture = Math.max(0, Math.min(1, (window.scrollY - innerHeight * .55) / innerHeight));
      const travel = Math.min(1, (dockedWorld ? dockDeparture * dockDeparture * (3 - 2 * dockDeparture) : scE) * (currentSlug === "sol" ? 1.15 : 0.62)) * (document.documentElement.classList.contains("is-world") ? 0 : 1);

      if (currentSlug === "sol") {
        /* swing around the whole system — planets sweep past as you scroll */
        const ang = travel * 1.2;
        const f = solFrame();
        camera.position.set(Math.sin(ang) * f.radius, f.y - travel * 4, Math.cos(ang) * f.radius);
        curLook.set(0, f.look, 0);
      } else {
        /* arc from the current planet toward the next one in the order */
        const nextK = nextOf(currentSlug);
        const fA = frameOf(currentSlug, t);
        const fB = nextK ? frameOf(nextK, t) : fA;
        camera.position.lerpVectors(fA.pos, fB.pos, travel);
        camera.position.y += Math.sin(travel * Math.PI) * 3.4;
        camera.position.z += Math.sin(travel * Math.PI) * 1.2;
        curLook.lerpVectors(fA.look, fB.look, travel);
        curLook.y += Math.sin(travel * Math.PI) * 1.1;
      }

      /* idle breathing + mouse parallax, scaled down as the journey grows */
      const idle = (1 - travel) * (dockedWorld ? .35 : 1) * settle;
      if (dockedWorld) {
        const targetRecede = window.__orbitReading ? 1 : 0;
        dockRecede = reduced ? targetRecede : dockRecede + (targetRecede - dockRecede) * (1 - Math.exp(-dt * 4));
        camera.position.z += P[currentSlug].s * .75 * dockRecede;
      }
      camera.position.x += (Math.sin(t * 0.22) * 0.35 + mx * 0.55) * idle;
      camera.position.y += (Math.cos(t * 0.18) * 0.28 + my * 0.42) * idle;
      camera.position.z += Math.sin(t * 0.12) * 0.3 * idle;

      /* The station spin carries camera and look together around the
         focused planet, so its dock anchor stays put while the system turns. */
      if (dockedWorld && (spin.yaw || spin.pitch)) {
        const k = 1 - Math.min(1, travel / 0.22);
        if (k > 0) {
          spinPivot.copy(planetPos(currentSlug, t));
          spinOffset.copy(camera.position).sub(spinPivot);
          spinLook.copy(curLook).sub(spinPivot);
          spinQuat.setFromAxisAngle(SPIN_UP, spin.yaw * k);
          spinOffset.applyQuaternion(spinQuat);
          spinLook.applyQuaternion(spinQuat);
          spinAxis.crossVectors(spinOffset, SPIN_UP);
          if (spinAxis.lengthSq() > 1e-6) {
            spinQuat.setFromAxisAngle(spinAxis.normalize(), spin.pitch * k);
            spinOffset.applyQuaternion(spinQuat);
            spinLook.applyQuaternion(spinQuat);
          }
          camera.position.copy(spinPivot).add(spinOffset);
          curLook.copy(spinPivot).add(spinLook);
        }
      }
      camera.lookAt(curLook);
    }

    /* export live state for seamless handoff to next page */
    window.__getSceneState = function () {
      return {
        planet: currentSlug,
        pos: [camera.position.x, camera.position.y, camera.position.z],
        look: [curLook.x, curLook.y, curLook.z],
        simT: simT,
      };
    };

    const stationView = currentSlug !== "sol" && document.documentElement.classList.contains("orb-ready");
    pathMats.forEach((m) => { m.opacity += ((stationView ? .045 : .3) - m.opacity) * (1 - Math.exp(-dt * 2)); });
    const speed = 1 + Math.min(4, Math.abs(vel) * 0.7);

    /* stars drift */
    starLayers.forEach((s, i) => {
      s.pts.rotation.y += dt * 0.004 * (i + 1);
      s.pts.rotation.x += dt * 0.001 * (i % 2 ? 1 : -1);
      s.mat.size = s.size * (1 + Math.min(1.5, Math.abs(vel) * 0.5));
    });
    dust.pts.rotation.y += dt * 0.0016;
    twinkle.update(simT, renderer.getPixelRatio());
    belts.forEach((belt, i) => { belt.rotation.y += dt * (i ? 0.0025 : 0.0055); });
    placeComet(dt);

    /* planets spin their surface textures and attached survey grids */
    Object.keys(bodies).forEach((k) => {
      const b = bodies[k];
      if (b.core) b.core.rotation.y += dt * 0.08 * speed;
    });
    sats.forEach((s) => {
      s.ph += dt * s.sp * speed;
      s.m.position.set(Math.cos(s.ph) * s.r, Math.sin(s.ph * 2) * 0.22, Math.sin(s.ph) * s.r);
    });

    /* sun breathes */
    const sunPulse = 1 + Math.sin(simT * 0.8) * 0.04;
    sun.scale.setScalar(sunPulse);
    const camDist = camera.position.length();
    const coronaK = Math.max(0, Math.min(1, (camDist - 2.2) / 3));
    corona.material.opacity = (0.38 + Math.sin(simT * 0.9) * 0.05) * coronaK;

    /* nebulae breathe */
    nebulas.forEach((n, i) => {
      n.material.opacity = 0.24 + Math.sin(simT * 0.3 + i * 1.7) * 0.07;
    });

    /* blend the palette toward the destination planet's theme */
    if (themeK !== themeTarget) {
      themeK += (themeTarget - themeK) * (1 - Math.exp(-dt * 2.4));
      if (Math.abs(themeTarget - themeK) < 0.002) themeK = themeTarget;
      starLayers.forEach((s) => {
        s.mat.color.lerpColors(THEME.starLight, THEME.starDark, themeK);
        s.mat.opacity = s.opacity * (0.4 + 0.1 * themeK);
      });
      dust.mat.color.lerpColors(THEME.starLight, THEME.starDark, themeK);
      twinkle.tint.lerpColors(THEME.starLight, THEME.starDark, themeK);
      pathMats.forEach((m) => m.color.lerpColors(THEME.pathLight, THEME.pathDark, themeK));
      Object.keys(bodies).forEach((k) => {
        bodies[k].core.material.emissive.setHex(bodies[k].cfg.c).multiplyScalar(0.08 + 0.24 * themeK);
      });
    }

    publishOrbitAnchor(performance.now());
    publishPlanetHover(performance.now());
    renderer.render(scene, camera);
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    orbitAnchorAt = -Infinity;
    publishOrbitAnchor(performance.now());
  }
  window.addEventListener("resize", onResize);

  /* instant frame 0 render so canvas paints with zero delay */
  Object.keys(bodies).forEach((k) => {
    bodies[k].g.position.copy(planetPos(k, 0));
  });
  window.__sceneVis = Object.keys(bodies);
  publishOrbitAnchor(performance.now());
  renderer.render(scene, camera);
  document.documentElement.classList.add("scene-ready");

  if (!reduced) {
    loop();
  }

  window.__scene3d = { ok: true, slug, arrival: arr, dark: darkPage };
} catch (err) {
  console.warn("3D scene disabled:", err);
  window.__scene3d = { ok: false, err: String(err) };
}
