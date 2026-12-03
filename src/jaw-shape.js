// 歯ぐき・骨・上あご（口の天井）の形。three.js を使わない。
import { archAt } from './arch.js';
import { meshFromRings, ensureOutward, lerp, smooth } from './mesh.js';

// 歯ならびに沿った値を、s（カーブに沿った長さ）で引けるようにする
function sampler(layout, teeth, jaw) {
  const pts = teeth
    .filter((t) => t.jaw === jaw)
    .map((t) => {
      const L = layout.get(t.fdi);
      return { s: L.sign * L.sc, cej: L.origin[1], cb: t.cBL / 2, root: t.L, off: L.cervOffset, half: t.MD / 2, top: L.crownTop, bl: t.BL / 2 };
    })
    .sort((a, b) => a.s - b.s);
  const bounds = [0];
  for (const t of teeth.filter((u) => u.jaw === jaw)) {
    const L = layout.get(t.fdi);
    bounds.push(L.sign * L.s1);
  }
  const at = (s, key) => {
    if (s <= pts[0].s) return pts[0][key];
    if (s >= pts[pts.length - 1].s) return pts[pts.length - 1][key];
    for (let i = 0; i < pts.length - 1; i++) {
      if (s <= pts[i + 1].s) {
        const f = (s - pts[i].s) / (pts[i + 1].s - pts[i].s);
        return lerp(pts[i][key], pts[i + 1][key], f);
      }
    }
    return pts[pts.length - 1][key];
  };
  // 歯と歯の間で 1、歯の真ん中で 0
  const papilla = (s) => {
    let p = 0;
    for (const b of bounds) {
      const d = Math.abs(s - b) / 2.6;
      if (d < 1) p = Math.max(p, (1 - d) ** 2);
    }
    return p;
  };
  const maxRoot = Math.max(...pts.map((q) => q.root));
  const sMin = pts[0].s - pts[0].half - 2.5;
  const sMax = pts[pts.length - 1].s + pts[pts.length - 1].half + 2.5;
  return { at, papilla, sMin, sMax, maxRoot };
}

// 断面の形（n = 外向き, v = 歯の頭の向き）を、カーブに沿って流す
function sweep(jaw, S, profileAt, trim = 0) {
  const dir = jaw === 'upper' ? -1 : 1;
  const rings = [];
  for (let k = 0; k <= S.steps; k++) {
    const s = lerp(S.sMin + trim, S.sMax - trim, k / S.steps);
    const a = archAt(jaw, s);
    const { prof, cej, off } = profileAt(s);
    rings.push(prof.map(([n, v]) => [a.x + a.N[0] * (n + off), cej + dir * v, a.z + a.N[2] * (n + off)]));
  }
  const center = (r) => {
    const c = [0, 0, 0];
    for (const p of r) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
    return c.map((v) => v / r.length);
  };
  const m = meshFromRings(rings, { capStart: center(rings[0]), capEnd: center(rings[rings.length - 1]) });
  return ensureOutward(m);
}

// 角の丸い断面（上が狭く、下が広い）
function profile(wTop, vTop, wBot, vBot, rTop = 1.2, rBot = 2) {
  const P = [];
  const A = 10;
  // 上の丸み（舌側 → ほお側）
  for (let i = 0; i <= A; i++) {
    const ph = Math.PI - (i / A) * Math.PI;
    P.push([wTop * Math.cos(ph), vTop - rTop + rTop * Math.sin(ph)]);
  }
  // ほお側の壁を下へ
  for (let i = 1; i < A; i++) {
    const f = i / A;
    P.push([lerp(wTop, wBot, 1 - (1 - f) ** 2.2), lerp(vTop - rTop, vBot, f)]);
  }
  // 下の丸み（ほお側 → 舌側）
  for (let i = 0; i <= A; i++) {
    const ph = -(i / A) * Math.PI;
    P.push([wBot * Math.cos(ph), vBot + rBot * Math.sin(ph)]);
  }
  // 舌側の壁を上へ
  for (let i = 1; i < A; i++) {
    const f = 1 - i / A;
    P.push([-lerp(wTop, wBot, 1 - (1 - f) ** 2.2), lerp(vTop - rTop, vBot, f)]);
  }
  return P;
}

export function gumMesh(layout, teeth, jaw) {
  const S = { ...sampler(layout, teeth, jaw), steps: 260 };
  return sweep(jaw, S, (s) => {
    const cb = S.at(s, 'cb');
    const p = S.papilla(s);
    const vTop = 0.9 + 2.8 * p;
    // 上の幅は根より少し広くして、根が歯ぐきの外に出ないようにする
    return { prof: profile(cb + 0.35, vTop, cb + 2.6, -(S.maxRoot + 3)), cej: S.at(s, 'cej'), off: S.at(s, 'off') };
  });
}

export function boneMesh(layout, teeth, jaw) {
  const S = { ...sampler(layout, teeth, jaw), steps: 220 };
  return sweep(jaw, S, (s) => {
    const cb = S.at(s, 'cb');
    const p = S.papilla(s);
    return {
      // 歯ぐきの中に収まる大きさ（歯ぐきを消すと見える）
      prof: profile(cb + 0.15, -1.8 + 1.2 * p, cb + 2.0, -(S.maxRoot + 2), 1.0, 2.5),
      cej: S.at(s, 'cej'),
      off: S.at(s, 'off'),
    };
  }, 1.0);
}

// 上あごの天井（1枚の面。両面を描く）
export function palateMesh(layout, teeth) {
  const S = sampler(layout, teeth, 'upper');
  const ROWS = 60, COLS = 28;
  const pos = [], idx = [];
  const sEnd = S.sMax - 1.5;
  for (let i = 0; i <= ROWS; i++) {
    const s = lerp(0.8, sEnd, i / ROWS);
    const side = (sg) => {
      const a = archAt('upper', sg * s);
      const cb = S.at(sg * s, 'cb');
      const n = -(cb + 1.6) + S.at(sg * s, 'off');
      return [a.x + a.N[0] * n, S.at(sg * s, 'cej') + 4.5, a.z + a.N[2] * n];
    };
    const R = side(-1), Lp = side(1);
    const ramp = smooth(0, 14, s);
    for (let j = 0; j <= COLS; j++) {
      const u = j / COLS;
      const h = 11 * Math.sin(Math.PI * u) ** 0.8 * ramp;
      pos.push(lerp(R[0], Lp[0], u), lerp(R[1], Lp[1], u) + h, lerp(R[2], Lp[2], u));
    }
  }
  for (let i = 0; i < ROWS; i++) {
    for (let j = 0; j < COLS; j++) {
      const a = i * (COLS + 1) + j, b = a + 1, c = a + COLS + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}

// 下あごの骨の体（歯の下から、あごの下のふちまで）。両はしは奥へ少しのばす
export function mandibleBodyMesh(layout, teeth) {
  const S = { ...sampler(layout, teeth, 'lower'), steps: 240 };
  return sweep('lower', S, (s) => {
    const cb = S.at(s, 'cb');
    const p = S.papilla(s);
    return { prof: profile(cb + 0.25, -1.4 + 1.0 * p, cb + 4.2, -30, 1.0, 6), cej: S.at(s, 'cej'), off: S.at(s, 'off') };
  }, -5);
}

// 上の歯にかぶせるマウスピース（スプリント）
function roundRect(w, v0, v1, r) {
  const P = [];
  const A = 8;
  const corner = (cx, cy, a0) => { for (let i = 0; i <= A; i++) { const a = a0 + (i / A) * (Math.PI / 2); P.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  corner(w - r, v1 - r, 0);
  corner(-w + r, v1 - r, Math.PI / 2);
  corner(-w + r, v0 + r, Math.PI);
  corner(w - r, v0 + r, Math.PI * 1.5);
  return P;
}
export function splintMesh(layout, teeth) {
  const S = { ...sampler(layout, teeth, 'upper'), steps: 220 };
  S.sMin += 1.5; S.sMax -= 1.5;
  return sweep('upper', S, (s) => {
    const top = S.at(s, 'top');
    return { prof: roundRect(S.at(s, 'bl') + 1.1, top - 3.4, top + 1.7, 1.2), cej: S.at(s, 'cej'), off: S.at(s, 'off') };
  });
}
