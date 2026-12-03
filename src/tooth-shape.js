// 歯1本の形を数字で作る。three.js を使わない。
// 歯ごとの座標：x = 奥の方向（遠心）, y = かむ面の方向（根は y < 0）, z = ほお・くちびる側（buccalSign で向きを反転できる）
// 原点は歯冠と根のさかい目（首）の真ん中。
import { meshFromRings, ensureOutward, lerp, smooth } from './mesh.js';

const SEG = 56; // 輪1周の点の数

const PROFILE = {
  incisor: { n: 2.3, peakA: 0.62, peakB: 0.28, topA: 0.97, topB: 0.2, dome: 0.45 },
  canine: { n: 2.2, peakA: 0.55, peakB: 0.32, topA: 0.5, topB: 0.4, dome: 0.5 },
  premolar: { n: 2.5, peakA: 0.55, peakB: 0.4, topA: 0.86, topB: 0.74, dome: 0.8 },
  molar: { n: 3.0, peakA: 0.5, peakB: 0.4, topA: 0.9, topB: 0.8, dome: 0.9 },
};

// 咬頭（山）の位置：x, z は歯冠の上の半幅に対する割合、h は高さ mm、r は広がり
export function cuspsFor(t) {
  const upper = t.jaw === 'upper';
  switch (t.kind) {
    case 'incisor':
      return { cusps: [{ x: 0, z: 0, h: 0.35, r: 1.6 }], groove: 0 };
    case 'canine':
      return { cusps: [{ x: 0, z: 0.12, h: 2.3, r: 0.55 }], groove: 0 };
    case 'premolar':
      if (upper) return { cusps: [{ x: 0, z: 0.42, h: 1.9, r: 0.5 }, { x: 0, z: -0.42, h: 1.55, r: 0.5 }], groove: 0.55 };
      if (t.pos === 4) return { cusps: [{ x: 0, z: 0.38, h: 2.1, r: 0.55 }, { x: 0, z: -0.5, h: 0.5, r: 0.4 }], groove: 0.25 };
      return {
        cusps: [{ x: 0, z: 0.42, h: 1.7, r: 0.5 }, { x: -0.42, z: -0.45, h: 1.15, r: 0.42 }, { x: 0.42, z: -0.45, h: 0.9, r: 0.42 }],
        groove: 0.5,
      };
    case 'molar': {
      const k = t.pos === 8 ? 0.75 : 1;
      if (upper) {
        return {
          cusps: [
            { x: -0.48, z: 0.45, h: 1.7 * k, r: 0.42 }, { x: 0.45, z: 0.45, h: 1.5 * k, r: 0.42 },
            { x: -0.4, z: -0.42, h: 1.9 * k, r: 0.48 }, { x: 0.5, z: -0.5, h: (t.pos === 6 ? 1.1 : 0.6) * k, r: 0.38 },
          ],
          groove: 0.7,
        };
      }
      if (t.pos === 6) {
        return {
          cusps: [
            { x: -0.55, z: 0.45, h: 1.5, r: 0.36 }, { x: 0.0, z: 0.5, h: 1.35, r: 0.36 }, { x: 0.62, z: 0.32, h: 1.0, r: 0.3 },
            { x: -0.45, z: -0.45, h: 1.7, r: 0.4 }, { x: 0.38, z: -0.45, h: 1.55, r: 0.4 },
          ],
          groove: 0.7,
        };
      }
      return {
        cusps: [
          { x: -0.45, z: 0.45, h: 1.5 * k, r: 0.42 }, { x: 0.45, z: 0.45, h: 1.4 * k, r: 0.42 },
          { x: -0.45, z: -0.45, h: 1.6 * k, r: 0.42 }, { x: 0.45, z: -0.45, h: 1.5 * k, r: 0.42 },
        ],
        groove: 0.7,
      };
    }
  }
  throw new Error('知らない歯の種類: ' + t.kind);
}

function capHeight(x, z, spec, aT, bT) {
  let h = 0;
  for (const c of spec.cusps) {
    const dx = (x - c.x * aT) / (c.r * aT);
    const dz = (z - c.z * bT) / (c.r * bT);
    h += c.h * Math.exp(-(dx * dx + dz * dz));
  }
  if (spec.groove) {
    const along = 1 - smooth(0.55, 0.9, Math.abs(x) / aT);
    h -= spec.groove * Math.exp(-((z / (0.13 * bT)) ** 2)) * along;
  }
  return h;
}

function superPoint(a, b, n, th) {
  const c = Math.cos(th), s = Math.sin(th);
  return [a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)];
}

export function crownMesh(t, buccalSign = 1) {
  const P = PROFILE[t.kind];
  const spec = cuspsFor(t);
  const a0 = t.MD / 2, b0 = t.BL / 2, ca = t.cMD / 2, cb = t.cBL / 2;
  const aT = a0 * P.topA, bT = b0 * P.topB;
  const halfA = (u) => (u < P.peakA ? lerp(ca, a0, smooth(0, P.peakA, u)) : lerp(a0, aT, smooth(P.peakA, 1, u)));
  const halfB = (u) => (u < P.peakB ? lerp(cb, b0, smooth(0, P.peakB, u)) : lerp(b0, bT, smooth(P.peakB, 1, u)));

  // 山のいちばん高い所を測って、歯冠の高さが Hc になるように壁の高さを決める
  let maxCap = 0;
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
    const x = lerp(-aT, aT, i / 24), z = lerp(-bT, bT, j / 24);
    if ((x / aT) ** 2 + (z / bT) ** 2 <= 1) maxCap = Math.max(maxCap, capHeight(x, z, spec, aT, bT));
  }
  const Hw = Math.max(t.Hc * 0.45, t.Hc - P.dome - maxCap);

  const sg = buccalSign;
  const rings = [];
  const ROWS = 26;
  for (let k = 0; k < ROWS; k++) {
    const u = k / (ROWS - 1);
    const a = halfA(u), b = halfB(u);
    const ring = [];
    for (let j = 0; j < SEG; j++) {
      const [x, z] = superPoint(a, b, P.n, (j / SEG) * Math.PI * 2);
      ring.push([x, u * Hw, z * sg]);
    }
    rings.push(ring);
  }
  // かむ面：外側の縁から真ん中へ
  const CAP = 20;
  for (let k = 1; k < CAP; k++) {
    const s = Math.cos((k / CAP) * (Math.PI / 2));
    const w = 1 - smooth(0.7, 1.0, s);
    const ring = [];
    for (let j = 0; j < SEG; j++) {
      const [xr, zr] = superPoint(aT, bT, P.n, (j / SEG) * Math.PI * 2);
      const x = xr * s, z = zr * s;
      const y = Hw + P.dome * (1 - s ** 6) + w * capHeight(x, z, spec, aT, bT);
      ring.push([x, y, z * sg]);
    }
    rings.push(ring);
  }
  const top = [0, Hw + P.dome + capHeight(0, 0, spec, aT, bT), 0];
  const m = meshFromRings(rings, { capStart: [0, 0, 0], capEnd: top });
  return ensureOutward(m);
}

// 根の並び（歯ごとの座標、mm）
export function rootsFor(t) {
  const ca = t.cMD / 2, cb = t.cBL / 2, L = t.L;
  const single = (taper = 0.8) => [{ ox: 0, oz: 0, rx: ca * 0.92, rz: cb * 0.92, len: L, spread: 1, curve: L * 0.03, taper }];
  if (t.jaw === 'upper' && t.pos === 4) {
    return [
      { ox: 0, oz: 0, rx: ca * 0.92, rz: cb * 0.9, len: 4, spread: 1, curve: 0, taper: 0.25, trunk: true },
      { ox: 0, oz: cb * 0.42, rx: ca * 0.75, rz: cb * 0.42, len: L, spread: 1.25, curve: L * 0.04, taper: 0.8 },
      { ox: 0, oz: -cb * 0.42, rx: ca * 0.72, rz: cb * 0.4, len: L * 0.95, spread: 1.25, curve: L * 0.04, taper: 0.8 },
    ];
  }
  if (t.kind === 'molar' && t.jaw === 'upper') {
    const sp = t.pos === 8 ? 1.0 : t.pos === 7 ? 1.2 : 1.45;
    return [
      { ox: 0, oz: 0, rx: ca * 0.92, rz: cb * 0.9, len: 4, spread: 1, curve: 0, taper: 0.25, trunk: true },
      { ox: -ca * 0.45, oz: cb * 0.45, rx: ca * 0.34, rz: cb * 0.36, len: L * 0.92, spread: sp, curve: L * 0.06, taper: 0.8 },
      { ox: ca * 0.45, oz: cb * 0.45, rx: ca * 0.3, rz: cb * 0.3, len: L * 0.85, spread: sp, curve: L * 0.06, taper: 0.8 },
      { ox: 0, oz: -cb * 0.5, rx: ca * 0.4, rz: cb * 0.36, len: L, spread: sp, curve: L * 0.02, taper: 0.8 },
    ];
  }
  if (t.kind === 'molar') {
    const sp = t.pos === 8 ? 1.0 : t.pos === 7 ? 1.15 : 1.35;
    return [
      { ox: 0, oz: 0, rx: ca * 0.92, rz: cb * 0.9, len: 3.5, spread: 1, curve: 0, taper: 0.25, trunk: true },
      { ox: -ca * 0.5, oz: 0, rx: ca * 0.36, rz: cb * 0.82, len: L, spread: sp, curve: L * 0.07, taper: 0.8 },
      { ox: ca * 0.5, oz: 0, rx: ca * 0.32, rz: cb * 0.76, len: L * 0.93, spread: sp, curve: L * 0.07, taper: 0.8 },
    ];
  }
  return single();
}

export function rootMesh(r, buccalSign = 1) {
  const sg = buccalSign;
  const yTop = 0.8;
  const ROWS = 24;
  const rings = [];
  let last = null;
  for (let k = 0; k < ROWS; k++) {
    const u = k / (ROWS - 1);
    const y = yTop - u * (r.len + yTop);
    const cx = r.ox * (1 + (r.spread - 1) * u) + r.curve * u * u;
    const cz = r.oz * (1 + (r.spread - 1) * u);
    const f = 1 - r.taper * u ** 1.5;
    const rx = r.rx * f, rz = r.rz * f;
    const ring = [];
    for (let j = 0; j < SEG; j++) {
      const th = (j / SEG) * Math.PI * 2;
      ring.push([cx + rx * Math.cos(th), y, (cz + rz * Math.sin(th)) * sg]);
    }
    rings.push(ring);
    last = { cx, cz, y, rx, rz };
  }
  const tip = [last.cx, last.y - Math.min(last.rx, last.rz) * 0.9 - (r.trunk ? 0 : 0.15), last.cz * sg];
  const m = meshFromRings(rings, { capStart: [r.ox, yTop, r.oz * sg], capEnd: tip });
  return ensureOutward(m);
}

export function toothParts(t, buccalSign = 1) {
  const crown = crownMesh(t, buccalSign);
  let crownTop = 0;
  for (let i = 1; i < crown.position.length; i += 3) crownTop = Math.max(crownTop, crown.position[i]);
  return {
    crown,
    roots: rootsFor(t).map((r) => rootMesh(r, buccalSign)),
    crownTop,
  };
}
