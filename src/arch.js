// 歯ならびのカーブと、歯の置き場所・向き。three.js を使わない。
// 世界の座標：x = 患者さんの左が +（正面から見ると右）, y = 上, z = 前（くちびる側）
// 上下の歯がかみ合う面が y = 0。
import { TEETH } from './data.js';

export const JAWS = {
  upper: { b: 0.056, z0: 0 },
  lower: { b: 0.062, z0: -2.4 },
};

const STEP = 0.02;
const tables = {};
function table(jawKey) {
  if (tables[jawKey]) return tables[jawKey];
  const { b } = JAWS[jawKey];
  const xs = [0], ss = [0];
  for (let x = STEP; x <= 60; x += STEP) {
    const xm = x - STEP / 2;
    ss.push(ss[ss.length - 1] + STEP * Math.sqrt(1 + (2 * b * xm) ** 2));
    xs.push(x);
  }
  return (tables[jawKey] = { xs, ss });
}

function xOfS(jawKey, s) {
  const { xs, ss } = table(jawKey);
  let lo = 0, hi = ss.length - 1;
  if (s >= ss[hi]) return xs[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ss[mid] < s) lo = mid; else hi = mid;
  }
  const f = (s - ss[lo]) / (ss[hi] - ss[lo]);
  return xs[lo] + f * (xs[hi] - xs[lo]);
}

// s：真ん中からカーブに沿った長さ。マイナスは患者さんの右側。
export function archAt(jawKey, s) {
  const { b, z0 } = JAWS[jawKey];
  const sign = s < 0 ? -1 : 1;
  const x = xOfS(jawKey, Math.abs(s)) * sign;
  const z = z0 - b * x * x;
  // 奥へ向かう向き
  let tx = sign, tz = -2 * b * x * sign;
  const l = Math.hypot(tx, tz);
  tx /= l; tz /= l;
  // 外（ほお・くちびる側）へ向かう向き
  const nx = sign * -tz, nz = sign * tx;
  return { x, z, T: [tx, 0, tz], N: [nx, 0, nz] };
}

// くちびる側への傾き（度）。プラスで歯の頭が外へ倒れる。
const TILT = {
  upper: { 1: 15, 2: 12, 3: 8, 4: 3, 5: 3, 6: 4, 7: 6, 8: 8 },
  lower: { 1: 8, 2: 8, 3: 5, 4: 0, 5: -3, 6: -6, 7: -8, 8: -10 },
};
// かむ面の高さ（上の前歯は下の前歯に少しかぶさる）
const LEVEL = {
  upper: { 1: -1.8, 2: -1.4, 3: -0.9, 4: 0.25, 5: 0.25, 6: 0.25, 7: 0.25, 8: 0.25 },
  lower: { 1: 0, 2: 0, 3: 0, 4: -0.25, 5: -0.25, 6: -0.25, 7: -0.25, 8: -0.25 },
};

export const sideSign = (q) => (q === 1 || q === 4 ? -1 : 1);

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

// 歯ごとの置き場所。crownTopOf(tooth, buccalSign) で歯冠の高さを受け取る
export function layoutArch(crownTopOf, teeth = TEETH) {
  const out = new Map();
  for (const t of teeth) {
    const sign = sideSign(t.q);
    let s0 = 0;
    for (let p = 1; p < t.pos; p++) s0 += teeth.find((u) => u.q === t.q && u.pos === p).MD;
    const s1 = s0 + t.MD;
    const sc = (s0 + s1) / 2;
    const a = archAt(t.jaw, sign * sc);
    const th = (TILT[t.jaw][t.pos] * Math.PI) / 180;
    const occl0 = t.jaw === 'upper' ? [0, -1, 0] : [0, 1, 0];
    const occl = norm([
      occl0[0] * Math.cos(th) + a.N[0] * Math.sin(th),
      occl0[1] * Math.cos(th),
      occl0[2] * Math.cos(th) + a.N[2] * Math.sin(th),
    ]);
    const d = dot(a.T, occl);
    const X = norm([a.T[0] - d * occl[0], a.T[1] - d * occl[1], a.T[2] - d * occl[2]]);
    const Z = cross(X, occl);
    const buccalSign = dot(Z, a.N) >= 0 ? 1 : -1;
    const top = crownTopOf(t, buccalSign);
    const P = [a.x, LEVEL[t.jaw][t.pos], a.z];
    const origin = [P[0] - occl[0] * top, P[1] - occl[1] * top, P[2] - occl[2] * top];
    out.set(t.fdi, {
      fdi: t.fdi, jaw: t.jaw, sign, s0, s1, sc,
      origin, X, Y: occl, Z, buccalSign, crownTop: top,
      N: a.N, T: a.T, arch: P,
      // 首がカーブからどれだけ外へずれているか（傾きのぶん）
      cervOffset: (origin[0] - a.x) * a.N[0] + (origin[2] - a.z) * a.N[2],
    });
  }
  return out;
}
