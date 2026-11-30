import * as THREE from "three";

function hash3(x, y, z, seed) {
  let h = seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const h000 = hash3(xi, yi, zi, seed), h100 = hash3(xi + 1, yi, zi, seed);
  const h010 = hash3(xi, yi + 1, zi, seed), h110 = hash3(xi + 1, yi + 1, zi, seed);
  const h001 = hash3(xi, yi, zi + 1, seed), h101 = hash3(xi + 1, yi, zi + 1, seed);
  const h011 = hash3(xi, yi + 1, zi + 1, seed), h111 = hash3(xi + 1, yi + 1, zi + 1, seed);
  const a = h000 + (h100 - h000) * u, b = h010 + (h110 - h010) * u;
  const c = h001 + (h101 - h001) * u, d = h011 + (h111 - h011) * u;
  const e = a + (b - a) * v, f = c + (d - c) * v;
  return e + (f - e) * w;
}

function fbm3(x, y, z, seed) {
  let value = 0, amplitude = 0.5, total = 0, frequency = 1;
  for (let octave = 0; octave < 4; octave++) {
    value += noise3(x * frequency, y * frequency, z * frequency, seed + octave * 31) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return value / total;
}

function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function addFineRelief(ctx, k) {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size / 2;
  const detailCtx = c.getContext("2d");
  const image = detailCtx.createImageData(size, size / 2);
  const data = image.data;
  const seed = seedOf(k + "-detail");

  for (let y = 0; y < size / 2; y++) {
    const phi = ((y + 0.5) / (size / 2)) * Math.PI;
    const sinPhi = Math.sin(phi);
    const ny = Math.cos(phi);
    for (let x = 0; x < size; x++) {
      const theta = ((x + 0.5) / size) * Math.PI * 2;
      const nx = sinPhi * Math.cos(theta);
      const nz = sinPhi * Math.sin(theta);
      const fine = fbm3(nx * 15, ny * 15, nz * 15, seed);
      const ridge = 1 - Math.abs(fbm3(nx * 29, ny * 29, nz * 29, seed + 13) * 2 - 1);
      const value = Math.round(54 + (fine * 0.55 + ridge * 0.45) * 146);
      const offset = (y * size + x) * 4;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }

  detailCtx.putImageData(image, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  ctx.globalAlpha = 0.32;
  ctx.drawImage(c, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

function addSurfaceGrain(ctx, amount) {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
  }
  ctx.putImageData(image, 0, 0);
}

/* ---------- ultra-high-definition procedural planetary textures (1024x512) ---------- */
export function createPlanetTexture(k, baseColorHex, isDark, terrainCanvas) {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext("2d");
    const col = new THREE.Color(baseColorHex);
    const hsl = {};
    col.getHSL(hsl);

    const hDeg = Math.round(hsl.h * 360);
    const sPct = Math.round(hsl.s * 100);
    const lPct = Math.round(hsl.l * 100);

    ctx.fillStyle = "#" + col.getHexString();
    ctx.fillRect(0, 0, 1024, 512);

    if (k === "mission") {
      /* 01 MISSION: Golden Terrestrial Earth-like with archipelagos, shallow reefs, and wispy clouds */
      const ocean = ctx.createLinearGradient(0, 0, 0, 512);
      ocean.addColorStop(0, `hsl(${hDeg}, ${sPct}%, 18%)`);
      ocean.addColorStop(0.5, `hsl(${hDeg}, ${sPct}%, 28%)`);
      ocean.addColorStop(1, `hsl(${hDeg}, ${sPct}%, 18%)`);
      ctx.fillStyle = ocean;
      ctx.fillRect(0, 0, 1024, 512);

      for (let n = 0; n < 80; n++) {
        const cx = Math.random() * 1024;
        const cy = 60 + Math.random() * 392;
        const r = 18 + Math.random() * 120;
        const landGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        landGrad.addColorStop(0, `hsl(${hDeg + 15}, 85%, 68%)`);
        landGrad.addColorStop(0.65, `hsl(${hDeg}, 75%, 52%)`);
        landGrad.addColorStop(0.88, `hsl(${hDeg - 15}, 80%, 38%)`);
        landGrad.addColorStop(1, "transparent");
        ctx.fillStyle = landGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "rgba(255,255,255,0.42)";
      for (let w = 0; w < 30; w++) {
        ctx.beginPath();
        let wx = Math.random() * 1024;
        let wy = 50 + Math.random() * 412;
        ctx.moveTo(wx, wy);
        for (let s = 0; s < 8; s++) {
          wx += (Math.random() - 0.2) * 80;
          wy += Math.sin(wx * 0.02) * 20;
          ctx.bezierCurveTo(wx - 20, wy + 15, wx + 20, wy - 15, wx, wy);
        }
        ctx.fill();
      }

      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillRect(0, 0, 1024, 42);
      ctx.fillRect(0, 470, 1024, 42);

    } else if (k === "studies") {
      /* 02 STUDIES: Dune Ridges, Canyon Networks & Martian Ochre Strata */
      const duneGrad = ctx.createLinearGradient(0, 0, 0, 512);
      duneGrad.addColorStop(0, `hsl(${hDeg - 10}, 65%, 22%)`);
      duneGrad.addColorStop(0.5, `hsl(${hDeg}, 70%, 36%)`);
      duneGrad.addColorStop(1, `hsl(${hDeg - 10}, 65%, 22%)`);
      ctx.fillStyle = duneGrad;
      ctx.fillRect(0, 0, 1024, 512);

      for (let y = 30; y < 482; y += 7) {
        ctx.beginPath();
        ctx.strokeStyle = `hsla(${hDeg + (y % 14 === 0 ? 25 : -15)}, 70%, ${y % 14 === 0 ? 55 : 24}%, 0.55)`;
        ctx.lineWidth = 2.5;
        for (let x = 0; x <= 1024; x += 16) {
          const dy = Math.sin(x * 0.03 + y * 0.2) * 4.5 + Math.cos(x * 0.07) * 2.5;
          if (x === 0) ctx.moveTo(x, y + dy);
          else ctx.lineTo(x, y + dy);
        }
        ctx.stroke();
      }

      ctx.strokeStyle = "rgba(40,18,10,0.7)";
      ctx.lineWidth = 2.5;
      for (let c = 0; c < 12; c++) {
        ctx.beginPath();
        let cx = Math.random() * 1024;
        let cy = 80 + Math.random() * 352;
        ctx.moveTo(cx, cy);
        for (let s = 0; s < 12; s++) {
          cx += (Math.random() - 0.5) * 60;
          cy += (Math.random() - 0.5) * 35;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }

    } else if (k === "college") {
      /* 03 COLLEGE: Jovian Banded Giant with Crimson Turbulence & Storm Ovals */
      const numBands = 44;
      for (let b = 0; b < numBands; b++) {
        const y = (b / numBands) * 512;
        const h = 512 / numBands + 4;
        const lVar = hsl.l + Math.sin(b * 1.5) * 0.22 + (b % 3 === 0 ? 0.08 : -0.06);
        ctx.fillStyle = `hsl(${hDeg + (b % 2 ? 15 : -10)}, ${sPct}%, ${Math.max(8, Math.min(92, Math.round(lVar * 100)))}%)`;
        ctx.fillRect(0, y, 1024, h);

        ctx.beginPath();
        ctx.strokeStyle = `hsla(${hDeg + 25}, 80%, ${Math.round(lVar * 100 + 15)}%, 0.45)`;
        ctx.lineWidth = 2;
        for (let x = 0; x <= 1024; x += 16) {
          const dy = Math.sin(x * 0.04 + b) * 7 + Math.sin(x * 0.12) * 3;
          if (x === 0) ctx.moveTo(x, y + dy);
          else ctx.lineTo(x, y + dy);
        }
        ctx.stroke();
      }

      for (let v = 0; v < 2; v++) {
        const vx = 300 + v * 420;
        const vy = 200 + v * 120;
        const sGrad = ctx.createRadialGradient(vx, vy, 4, vx, vy, 48);
        sGrad.addColorStop(0, "rgba(255,140,110,0.95)");
        sGrad.addColorStop(0.5, "rgba(180,45,30,0.8)");
        sGrad.addColorStop(0.8, "rgba(90,20,15,0.5)");
        sGrad.addColorStop(1, "transparent");
        ctx.fillStyle = sGrad;
        ctx.beginPath();
        ctx.ellipse(vx, vy, 54, 28, 0.08, 0, Math.PI * 2);
        ctx.fill();
      }

    } else if (k === "applications") {
      /* 04 APPLICATIONS: Bronze Basalt World with Luminous Rayed Impact Craters */
      ctx.fillStyle = "#1e140e";
      ctx.fillRect(0, 0, 1024, 512);

      for (let p = 0; p < 25; p++) {
        const px = Math.random() * 1024;
        const py = Math.random() * 512;
        const pr = 40 + Math.random() * 120;
        const pGrad = ctx.createRadialGradient(px, py, 0, px, py, pr);
        pGrad.addColorStop(0, `hsl(${hDeg}, 40%, 26%)`);
        pGrad.addColorStop(1, "transparent");
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let c = 0; c < 90; c++) {
        const cx = Math.random() * 1024;
        const cy = Math.random() * 512;
        const cr = 4 + Math.random() * 26;

        if (cr > 16) {
          ctx.strokeStyle = "rgba(230,200,160,0.28)";
          ctx.lineWidth = 1.2;
          for (let ray = 0; ray < 10; ray++) {
            const angle = (ray / 10) * Math.PI * 2 + Math.random() * 0.2;
            const rLen = cr * (3 + Math.random() * 4);
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + Math.cos(angle) * rLen, cy + Math.sin(angle) * rLen);
            ctx.stroke();
          }
        }

        const cGrad = ctx.createRadialGradient(cx, cy, cr * 0.25, cx, cy, cr);
        cGrad.addColorStop(0, "rgba(10,5,2,0.85)");
        cGrad.addColorStop(0.75, "rgba(220,180,130,0.65)");
        cGrad.addColorStop(1, "transparent");
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
      }

    } else if (k === "extracurriculars") {
      /* 05 EXTRACURRICULARS: Caramel Milk-Tea Silky Marbled Fluid Convection World */
      for (let s = 0; s < 70; s++) {
        const sx = Math.random() * 1024;
        const sy = Math.random() * 512;
        const sr = 35 + Math.random() * 140;
        const swirlGrad = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
        swirlGrad.addColorStop(0, `hsl(${hDeg + 20}, 85%, 78%)`);
        swirlGrad.addColorStop(0.4, `hsl(${hDeg}, 75%, 60%)`);
        swirlGrad.addColorStop(0.8, `hsl(${hDeg - 15}, 65%, 42%)`);
        swirlGrad.addColorStop(1, "transparent");
        ctx.fillStyle = swirlGrad;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let r = 0; r < 20; r++) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(255,240,210,0.45)";
        ctx.lineWidth = 3;
        let rx = Math.random() * 1024;
        let ry = Math.random() * 512;
        ctx.moveTo(rx, ry);
        for (let seg = 0; seg < 6; seg++) {
          rx += (Math.random() - 0.5) * 160;
          ry += (Math.random() - 0.5) * 90;
          ctx.quadraticCurveTo(rx + 40, ry - 40, rx, ry);
        }
        ctx.stroke();
      }

    } else if (k === "schedule") {
      /* 06 SCHEDULE: Ultra-Fine Master Multi-Strata Saturnian Gas Giant */
      const numBelts = 64;
      for (let b = 0; b < numBelts; b++) {
        const y = (b / numBelts) * 512;
        const h = 512 / numBelts + 3;
        const lVar = hsl.l + Math.sin(b * 1.8) * 0.18 + Math.cos(b * 0.5) * 0.1;
        ctx.fillStyle = `hsl(${hDeg + (b % 4 ? 8 : -8)}, ${Math.round(hsl.s * 85)}%, ${Math.max(12, Math.min(88, Math.round(lVar * 100)))}%)`;
        ctx.fillRect(0, y, 1024, h);

        if (b % 2 === 0) {
          ctx.fillStyle = "rgba(255,255,255,0.18)";
          ctx.fillRect(0, y, 1024, 1.5);
        }
      }

      const eqGrad = ctx.createLinearGradient(0, 220, 0, 292);
      eqGrad.addColorStop(0, "transparent");
      eqGrad.addColorStop(0.5, "rgba(255,255,255,0.4)");
      eqGrad.addColorStop(1, "transparent");
      ctx.fillStyle = eqGrad;
      ctx.fillRect(0, 220, 1024, 72);

    } else if (k === "meal") {
      /* 07 MEAL: Honey Amber Luminous Oasis World with Cellular Tessellation */
      ctx.fillStyle = "#8a5818";
      ctx.fillRect(0, 0, 1024, 512);

      for (let c = 0; c < 120; c++) {
        const cx = Math.random() * 1024;
        const cy = Math.random() * 512;
        const cr = 14 + Math.random() * 45;
        const cGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, cr);
        cGrad.addColorStop(0, "hsl(48, 95%, 76%)");
        cGrad.addColorStop(0.65, "hsl(40, 90%, 54%)");
        cGrad.addColorStop(0.9, "hsl(30, 80%, 36%)");
        cGrad.addColorStop(1, "transparent");
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = "rgba(255,220,120,0.35)";
      ctx.lineWidth = 2.5;
      for (let a = 0; a < 8; a++) {
        ctx.beginPath();
        const ay = 40 + a * 60;
        ctx.moveTo(0, ay);
        for (let x = 0; x <= 1024; x += 32) {
          ctx.lineTo(x, ay + Math.sin(x * 0.02 + a) * 18);
        }
        ctx.stroke();
      }

    } else if (k === "training") {
      /* 08 TRAINING: Alpine Tectonic World with Mountain Ridges & Magma Fissures */
      const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
      baseGrad.addColorStop(0, "#2c1c14");
      baseGrad.addColorStop(0.5, "#483226");
      baseGrad.addColorStop(1, "#2c1c14");
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, 1024, 512);

      for (let m = 0; m < 55; m++) {
        const mx = Math.random() * 1024;
        const my = 40 + Math.random() * 432;
        const mr = 25 + Math.random() * 85;
        const mGrad = ctx.createRadialGradient(mx, my, 0, mx, my, mr);
        mGrad.addColorStop(0, "rgba(255,255,255,0.85)");
        mGrad.addColorStop(0.35, "hsl(28, 45%, 48%)");
        mGrad.addColorStop(0.7, "hsl(20, 40%, 28%)");
        mGrad.addColorStop(1, "transparent");
        ctx.fillStyle = mGrad;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = "rgba(255,110,40,0.65)";
      ctx.lineWidth = 1.8;
      for (let f = 0; f < 14; f++) {
        ctx.beginPath();
        let fx = Math.random() * 1024;
        let fy = Math.random() * 512;
        ctx.moveTo(fx, fy);
        for (let s = 0; s < 8; s++) {
          fx += (Math.random() - 0.5) * 80;
          fy += (Math.random() - 0.5) * 45;
          ctx.lineTo(fx, fy);
        }
        ctx.stroke();
      }

    } else if (k === "deadlines") {
      /* 09 DEADLINES: Obsidian Brutalist Monolith World with Platinum & Neon Gold Trace Filaments */
      ctx.fillStyle = "#121114";
      ctx.fillRect(0, 0, 1024, 512);

      for (let f = 0; f < 40; f++) {
        const fx = Math.random() * 1024;
        const fy = Math.random() * 512;
        const fr = 30 + Math.random() * 90;
        const fGrad = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
        fGrad.addColorStop(0, "rgba(65,60,72,0.6)");
        fGrad.addColorStop(0.6, "rgba(28,26,32,0.4)");
        fGrad.addColorStop(1, "transparent");
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = "rgba(232,200,155,0.75)";
      ctx.lineWidth = 1.5;
      for (let g = 0; g < 22; g++) {
        ctx.beginPath();
        let gx = Math.floor(Math.random() * 32) * 32;
        let gy = Math.floor(Math.random() * 16) * 32;
        ctx.moveTo(gx, gy);
        for (let s = 0; s < 5; s++) {
          if (Math.random() > 0.5) gx += (Math.random() > 0.5 ? 64 : -64);
          else gy += (Math.random() > 0.5 ? 64 : -64);
          ctx.lineTo(gx, gy);
        }
        ctx.stroke();

        ctx.fillStyle = "rgba(255,225,180,0.95)";
        ctx.beginPath();
        ctx.arc(gx, gy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (terrainCanvas) {
      ctx.save();
      ctx.globalCompositeOperation = "soft-light";
      ctx.globalAlpha = 0.55;
      ctx.drawImage(terrainCanvas, 0, 0, 1024, 512);
      ctx.restore();
    }

    addFineRelief(ctx, k);
    addSurfaceGrain(ctx, 14);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
}

export function createTerrainTexture(k) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext("2d");
    const image = ctx.createImageData(512, 256);
    const data = image.data;
    const seed = seedOf(k);
    const gas = k === "college" || k === "schedule";
    const fluid = k === "extracurriculars";
    const craters = [];

    if (k === "applications" || k === "deadlines") {
      for (let i = 0; i < 14; i++) {
        const angle = hash3(i, 11, 0, seed) * Math.PI * 2;
        const z = hash3(i, 23, 1, seed) * 2 - 1;
        const s = Math.sqrt(1 - z * z);
        craters.push({ x: s * Math.cos(angle), y: z, z: s * Math.sin(angle), r: 0.035 + hash3(i, 37, 2, seed) * 0.075 });
      }
    }

    for (let y = 0; y < 256; y++) {
      const phi = ((y + 0.5) / 256) * Math.PI;
      const sinPhi = Math.sin(phi);
      const ny = Math.cos(phi);
      for (let x = 0; x < 512; x++) {
        const theta = ((x + 0.5) / 512) * Math.PI * 2;
        const nx = sinPhi * Math.cos(theta);
        const nz = sinPhi * Math.sin(theta);
        let relief;

        if (gas) {
          const bands = Math.sin(ny * 17 + fbm3(nx * 2.6, ny * 2.6, nz * 2.6, seed) * 5);
          relief = 0.5 + bands * 0.14 + fbm3(nx * 7, ny * 7, nz * 7, seed + 19) * 0.08;
        } else if (fluid) {
          const swirl = fbm3(nx * 3.2, ny * 3.2, nz * 3.2, seed);
          relief = 0.5 + 0.24 * Math.sin((nx + nz) * 4 + swirl * 7) + 0.12 * swirl;
        } else {
          const broad = fbm3(nx * 3.8, ny * 3.8, nz * 3.8, seed);
          const ridge = 1 - Math.abs(fbm3(nx * 7.2, ny * 7.2, nz * 7.2, seed + 31) * 2 - 1);
          relief = broad * 0.58 + ridge * 0.42;
          for (const crater of craters) {
            const dot = nx * crater.x + ny * crater.y + nz * crater.z;
            const distance = Math.acos(Math.max(-1, Math.min(1, dot)));
            if (distance < crater.r) relief -= (1 - distance / crater.r) ** 2 * 0.32;
            else if (distance < crater.r * 1.22) relief += (1 - (distance - crater.r) / (crater.r * 0.22)) ** 2 * 0.1;
          }
        }

        const value = Math.round(42 + Math.max(0, Math.min(1, relief)) * 176);
        const offset = (y * 512 + x) * 4;
        data[offset] = value;
        data[offset + 1] = value;
        data[offset + 2] = value;
        data[offset + 3] = 255;
      }
    }

    ctx.putImageData(image, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
}

export function createRingTexture(colorHex) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 1;
    const ctx = c.getContext("2d");
    const col = new THREE.Color(colorHex);
    const grad = ctx.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.12, `rgba(${Math.round(col.r*255)},${Math.round(col.g*255)},${Math.round(col.b*255)},0.7)`);
    grad.addColorStop(0.38, `rgba(${Math.round(col.r*255)},${Math.round(col.g*255)},${Math.round(col.b*255)},0.95)`);
    grad.addColorStop(0.48, "rgba(0,0,0,0.05)"); /* Cassini Division */
    grad.addColorStop(0.55, `rgba(${Math.round(col.r*255)},${Math.round(col.g*255)},${Math.round(col.b*255)},0.85)`);
    grad.addColorStop(0.88, `rgba(${Math.round(col.r*255)},${Math.round(col.g*255)},${Math.round(col.b*255)},0.5)`);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 1);
    return new THREE.CanvasTexture(c);
  }
