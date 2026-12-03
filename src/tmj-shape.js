// 顎関節（耳の前の、あごの関節）を横から切った絵の形と、口を開ける時の動き。three.js を使わない。
// 座標：mm、x = 顔の前の方向（右が前）、y = 上。この絵は右の顎関節を右から見たもの。
import { lerp, smooth, clamp } from './mesh.js';
import { chaikin, inside, ccw } from './section-shape.js';

// ---------- 2D の道具 ----------
function splineOpen(pts, per = 10) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[n - 1]);
  return out;
}
export const rot = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
export const place = (pts, f) => pts.map((p) => { const r = rot(p, f.rot); return [r[0] + f.x, r[1] + f.y]; });

// ---------- 動かない骨（側頭骨：下顎窩と関節結節） ----------
// 関節の面（後ろ → 前）
const SURFACE_CTRL = [
  [-16, 2.0], [-10, 2.2], [-7.6, 3.0], [-6.4, 5.6], [-3.6, 8.2], [0, 8.8], [3.5, 8.0], [6.5, 5.4], [9, 2.6],
  [11, 1.4], [13.5, 1.8], [17, 3.6], [24, 4.6],
];
export const SURFACE = splineOpen(SURFACE_CTRL, 10);
export const FOSSA_ROOF = [0, 8.8];
export const EMINENCE = [11, 1.4];
const TOP = 19;

const TEMPORAL = ccw([...SURFACE, [25.5, 8], [25, 15], [22, TOP], [-13, TOP], [-16.6, 15], [-17, 6]]);
export function temporalPoly() {
  return TEMPORAL.map((p) => p.slice());
}
export function meatusPoly() {
  const out = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    out.push([-12.2 + 2.6 * Math.cos(a), 9.2 + 2.9 * Math.sin(a)]);
  }
  return ccw(out);
}

// 関節の面の、点 p にいちばん近い所（点・外向きの向き・面に沿った長さ）
const SURF_LEN = (() => {
  const L = [0];
  for (let i = 1; i < SURFACE.length; i++) L.push(L[i - 1] + Math.hypot(SURFACE[i][0] - SURFACE[i - 1][0], SURFACE[i][1] - SURFACE[i - 1][1]));
  return L;
})();
export function nearestOnSurface(p) {
  let best = null;
  for (let i = 0; i < SURFACE.length - 1; i++) {
    const a = SURFACE[i], b = SURFACE[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1);
    const q = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.d) {
      const l = Math.sqrt(l2);
      // 面の下向き（骨の外）
      best = { d, q, n: [dy / l, -dx / l], s: SURF_LEN[i] + t * l };
    }
  }
  if (best.n[1] > 0) best.n = [-best.n[0], -best.n[1]];
  return best;
}
export function surfaceAt(s) {
  s = clamp(s, 0, SURF_LEN[SURF_LEN.length - 1]);
  for (let i = 0; i < SURFACE.length - 1; i++) {
    if (s <= SURF_LEN[i + 1]) {
      const t = (s - SURF_LEN[i]) / (SURF_LEN[i + 1] - SURF_LEN[i]);
      const a = SURFACE[i], b = SURFACE[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
      let n = [dy / l, -dx / l];
      if (n[1] > 0) n = [-n[0], -n[1]];
      return { q: [a[0] + dx * t, a[1] + dy * t], n };
    }
  }
  return surfaceAt(SURF_LEN[SURF_LEN.length - 1] - 0.01);
}

// ---------- 下あごの骨（下顎頭が原点） ----------
export const CONDYLE = { a: 4.6, b: 3.4 };
export function condyleHead(type = 'normal') {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const ph = lerp(Math.PI * 1.12, -Math.PI * 0.12, i / 40); // 後ろ下 → 上 → 前下
    let x = CONDYLE.a * Math.cos(ph), y = CONDYLE.b * Math.sin(ph);
    if (type === 'IV' && y > 0) {
      y *= 0.62; // 上がすり減って平らに
      y += 0.16 * Math.sin(ph * 11); // 表面のでこぼこ
      if (ph < 0.6 && ph > 0.05) x += 0.7 * Math.sin(((ph - 0.05) / 0.55) * Math.PI); // 前のふち（骨のとげ）
    }
    pts.push([x, y]);
  }
  return pts;
}
export function mandiblePoly(type = 'normal') {
  const head = condyleHead(type);
  const front = [[3.6, -4.6], [4.8, -9], [9, -12.6], [16, -9.6], [26, -6], [26, -32], [-5.4, -32], [-4.8, -13], [-3.7, -5.2]];
  return ccw(chaikin([...head, ...front], 1));
}
// 下顎頭のふちまでの長さ（向き d、あごの回転 th）
export function condyleRadius(d, th, type = 'normal') {
  const l = rot(d, -th);
  const b = type === 'IV' ? CONDYLE.b * 0.62 : CONDYLE.b;
  return 1 / Math.sqrt((l[0] / CONDYLE.a) ** 2 + (l[1] / (l[1] > 0 ? b : CONDYLE.b)) ** 2);
}

// ---------- 関節円板（両はしが厚く、真ん中が薄い） ----------
const R_DISC = 5.2;
function discThick(u, type) {
  const k = type === 'IV' ? 0.6 : 1;
  const g = (c, w, h) => h * Math.exp(-(((u - c) / w) ** 2));
  return k * (0.55 + g(-0.55, 0.28, 2.0) + g(0.65, 0.25, 1.25) + g(0.08, 0.4, 0.35));
}
export const discCenter = (u) => {
  const ph = 0.9 * u;
  return { c: [R_DISC * Math.sin(ph), R_DISC * Math.cos(ph) - R_DISC], n: [Math.sin(ph), Math.cos(ph)] };
};
export function discPoly(type = 'normal') {
  const top = [], bot = [];
  for (let i = 0; i <= 40; i++) {
    const u = lerp(-1, 1, i / 40);
    const { c, n } = discCenter(u);
    const t = discThick(u, type) / 2;
    top.push([c[0] + n[0] * t, c[1] + n[1] * t]);
    bot.push([c[0] - n[0] * t, c[1] - n[1] * t]);
  }
  return ccw([...bot, ...top.reverse()]);
}
export const discEnds = (type = 'normal') => {
  const e = (u) => { const { c, n } = discCenter(u); const t = discThick(u, type) / 2; return { top: [c[0] + n[0] * t, c[1] + n[1] * t], bot: [c[0] - n[0] * t, c[1] - n[1] * t] }; };
  return { back: e(-1), front: e(1) };
};

// ---------- 口を開ける動き ----------
export const CLOSED = [0.4, 3.0];
const MAX_ROT = (32 * Math.PI) / 180;

// 下顎頭が骨にめりこまない、いちばん高い位置（面からのすき間 gap を保つ）
function clearanceY(x, th, gap, type) {
  const ok = (y) => {
    for (let i = 0; i <= 14; i++) {
      const ph = (i / 14) * Math.PI;
      const local = [CONDYLE.a * Math.cos(ph), (type === 'IV' ? CONDYLE.b * 0.62 : CONDYLE.b) * Math.sin(ph)];
      const w = rot(local, th);
      const p = [w[0] + x, w[1] + y];
      if (inside(TEMPORAL, p[0], p[1]) || nearestOnSurface(p).d < gap) return false;
    }
    return true;
  };
  let lo = -12, hi = 6; // lo はかならず大丈夫な高さ
  for (let k = 0; k < 22; k++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

// o：口の開き 0〜1。type：顎関節症の型（計算が重いので、101 段の表にしておく）
const poseTables = {};
export function jawPose(o, type = 'normal') {
  o = clamp(o, 0, 1);
  if (!poseTables[type]) poseTables[type] = Array.from({ length: 51 }, (_, i) => jawPoseRaw(i / 50, type));
  const T = poseTables[type];
  const f = o * 50, i = Math.min(49, Math.floor(f)), t = f - i;
  const a = T[i], b = T[i + 1];
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), rot: lerp(a.rot, b.rot, t), trans: lerp(a.trans, b.trans, t), limited: type === 'IIIb' && o > 0.55 };
}
function jawPoseRaw(o, type) {
  let oRot = o, sTr = smooth(0.18, 1, o);
  if (type === 'IIIb') { oRot = Math.min(o, 0.55); sTr = Math.min(sTr, 0.22); }
  const th = -MAX_ROT * oRot;
  const x = lerp(CLOSED[0], 11.8, sTr);
  const gap = lerp(2.3, 1.2, smooth(0, 0.35, sTr)) * (type === 'IV' ? 0.7 : 1);
  const y = Math.min(CLOSED[1] + (type === 'IV' ? 0.9 : 0), clearanceY(x, th, gap, type));
  return { x, y, rot: th, trans: sTr, limited: type === 'IIIb' && o > 0.55 };
}

// 円板の置き場所。r：0 = 前にずれた位置、1 = 正しい位置
export function discPose(pose, r, type = 'normal') {
  const C = [pose.x, pose.y];
  const ns = nearestOnSurface(C);
  const d = [-ns.n[0], -ns.n[1]];
  const rc = condyleRadius(d, pose.rot, type);
  const Q = [C[0] + d[0] * rc, C[1] + d[1] * rc];
  const M = [(Q[0] + ns.q[0]) / 2, (Q[1] + ns.q[1]) / 2];
  const align = (u, at, dir) => {
    const { c, n } = discCenter(u);
    const a = Math.atan2(dir[1], dir[0]) - Math.atan2(n[1], n[0]);
    const cr = rot(c, a);
    return { x: at[0] - cr[0], y: at[1] - cr[1], rot: a };
  };
  const good = align(lerp(-0.5, 0.08, pose.trans), M, d);
  const fw = surfaceAt(ns.s + 6.2);
  const bad = align(-0.55, [fw.q[0] + fw.n[0] * 1.5, fw.q[1] + fw.n[1] * 1.5], [-fw.n[0], -fw.n[1]]);
  const da = ((good.rot - bad.rot + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return { x: lerp(bad.x, good.x, r), y: lerp(bad.y, good.y, r), rot: bad.rot + da * r };
}

// 円板の後ろのやわらかい組織と、前へ引く筋肉（形が毎回変わる）
export function retroPoly(mand, disc, type = 'normal') {
  const e = discEnds(type).back;
  const [t, b] = place([e.top, e.bot], disc);
  const [cp] = place([[-4.0, -3.4]], mand);
  return ccw(chaikin([t, [-6.0, 6.4], [-7.3, 3.4], cp, b], 2));
}
export function pterygoidPoly(mand, disc, type = 'normal') {
  const e = discEnds(type).front;
  const [t, b] = place([e.top, e.bot], disc);
  const [n1, n2] = place([[4.4, -1.6], [3.8, -6.2]], mand);
  return ccw(chaikin([t, [26, 0.2], [26, -9], n2, n1, b], 2));
}

// 円板の位置の変化（カクッと鳴る型）。前の状態 r と、開く向き・量から次の r を決める
export function nextReduction(type, r, o, opening) {
  if (type === 'IIIb') return 0;
  if (type !== 'IIIa') return 1;
  // 開く途中（0.42 をこえた所）で戻り、閉じる終わり（0.12 より下）でまたずれる
  if (o > 0.42) return 1;
  if (o < 0.12) return 0;
  return r;
}
