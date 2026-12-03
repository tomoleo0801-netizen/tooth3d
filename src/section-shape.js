// 断面の層の 2D の形（mm）と、むし歯 C0〜C4 の形。three.js を使わない。
// 座標：x = 横, y = 上（歯冠）。歯冠と根のさかい目（首）が y = 0。
import { lerp, smooth } from './mesh.js';

// ---------- 2D の道具 ----------
export function area(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
export const ccw = (poly) => (area(poly) < 0 ? poly.slice().reverse() : poly);

// 制御点をなめらかに通る閉じた線
export function splineClosed(pts, per = 14) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

// 制御点を内側へ d(x, y) だけずらす（反時計回りの点の並びを前提）
export function insetControl(pts, d) {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty);
    tx /= l; ty /= l;
    const k = d(p[0], p[1]);
    return [p[0] - ty * k, p[1] + tx * k];
  });
}

// 半分の面で切る（keep(x, y) >= 0 の側を残す。線の形の式に限る）
export function clipHalf(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length];
    const fp = f(P[0], P[1]), fq = f(Q[0], Q[1]);
    if (fp >= 0) out.push(P);
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq);
      out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]);
    }
  }
  return out;
}

export function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// 角を丸める（チャイキン法）
export function chaikin(poly, it = 3) {
  let p = poly;
  for (let k = 0; k < it; k++) {
    const q = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      q.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    p = q;
  }
  return p;
}

const topYNear = (poly, x0 = 0, w = 0.35) => {
  let y = -Infinity;
  for (const [x, yy] of poly) if (Math.abs(x - x0) < w && yy > 0) y = Math.max(y, yy);
  return y;
};
const xRange = (poly) => [Math.min(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[0]))];
const yMin = (poly) => Math.min(...poly.map((p) => p[1]));

// ---------- 歯の種類ごとの形（制御点、反時計回り） ----------
const SHAPES = {
  anterior: {
    outer: [
      [3.2, 0], [3.6, 3], [2.8, 7.5], [0.9, 10.5], [0.1, 10.3], [-0.9, 8], [-1.3, 5.2], [-3.0, 2.2], [-3.0, 0],
      [-2.8, -4], [-1.9, -10], [-0.6, -13.2], [0.5, -13.0], [2.2, -9], [3.0, -4],
    ],
    dentin: [
      [2.95, 0.2], [3.0, 3], [2.0, 7.0], [0.7, 9.3], [0.2, 9.2], [-0.4, 7.6], [-0.8, 5.0], [-2.3, 2.3], [-2.65, 0.2],
      [-2.5, -4], [-1.65, -9.8], [-0.5, -12.8], [0.4, -12.7], [1.95, -8.9], [2.7, -4],
    ],
    pulp: [[1.2, 0.5], [0.9, 5], [0.45, 7.4], [-0.1, 7.2], [-0.6, 4.5], [-1.4, 0.8], [-0.9, -5], [-0.35, -12.2], [0.15, -12.2], [1.0, -5]],
    canals: [[[-0.1, -16.5], [-0.1, -12.6], [0.0, -5], [0.0, 1.0], [0.4, 6.6]]],
    cariesClip: null,
  },
  premolar: {
    outer: [
      [3.6, 0], [4.4, 3], [3.6, 6.5], [1.8, 8.5], [0.1, 6.6], [-2.0, 7.8], [-3.6, 6], [-4.2, 3], [-3.5, 0],
      [-3.2, -5], [-2.0, -11], [-0.5, -14], [0.8, -13.6], [2.6, -9], [3.4, -4],
    ],
    enamel: 1.6,
    pulp: [[1.8, 0.8], [1.7, 4.4], [0.2, 3.4], [-1.6, 4.0], [-1.9, 0.8], [-1.2, -5], [-0.4, -12.5], [0.1, -12.5], [0.9, -5]],
    canals: [
      [[-0.15, -17], [-0.15, -13.2], [-0.1, -5], [0, 1.0], [1.5, 3.8]],
      [[-0.15, -17], [-0.15, -13.2], [-0.1, -5], [0, 1.0], [-1.4, 3.5]],
    ],
    cariesClip: 2.5,
  },
  molar: {
    outer: [
      [4.5, 0], [5.5, 3], [5.0, 6], [3.0, 7.6], [0, 5.8], [-3.0, 7.8], [-5.0, 6], [-5.5, 3], [-4.6, 0],
      [-5.0, -4], [-4.8, -9], [-3.8, -13.5], [-2.6, -13], [-1.8, -8], [0, -3.5], [1.8, -8], [2.6, -12.5],
      [3.6, -13], [4.6, -9], [4.8, -4],
    ],
    enamel: 1.9,
    pulp: [
      [2.6, 1.2], [2.4, 3.8], [0, 2.6], [-2.4, 3.9], [-2.7, 1.2], [-3.0, -1], [-3.6, -8], [-3.5, -12.1], [-3.15, -12.0],
      [-3.0, -8], [-2.2, -1.5], [0, -0.5], [2.2, -1.5], [2.9, -8], [3.2, -11.6], [3.5, -11.7], [3.5, -8], [2.9, -1],
    ],
    canals: [
      [[-3.35, -16.5], [-3.3, -11.7], [-3.3, -8], [-2.6, -1.2], [-1.2, 1.0], [-2.2, 3.4]],
      [[3.35, -16], [3.35, -11.3], [3.2, -8], [2.6, -1.2], [1.2, 1.0], [2.2, 3.3]],
    ],
    cariesClip: 2.0,
  },
};

// 層の重なりの順（後ろ → 前）と、厚み（mm）と、分けた時の前後のずれ
export const LAYER_ORDER = [
  { key: 'gum', depth: 6.0, apart: -15 },
  { key: 'bone', depth: 6.4, apart: -10 },
  { key: 'pdl', depth: 6.8, apart: -5 },
  { key: 'cementum', depth: 7.2, apart: 0 },
  { key: 'enamel', depth: 7.3, apart: 0 },
  { key: 'dentin', depth: 7.7, apart: 5 },
  { key: 'pulp', depth: 8.1, apart: 10 },
];

function lesionPoly(yTop, yBot, yDEJ, wTop, wMax) {
  const vD = yDEJ < yTop && yDEJ > yBot ? (yTop - yDEJ) / (yTop - yBot) : 1;
  const N = 28;
  const w = (v) => {
    const base = v <= vD ? lerp(wTop, wTop * 1.4, v / vD) : lerp(wTop * 1.4, wMax, smooth(vD, Math.min(1, vD + 0.3), v));
    return base * Math.sqrt(Math.max(0, 1 - smooth(0.72, 1, v) ** 2));
  };
  const right = [], left = [];
  for (let i = 0; i <= N; i++) {
    const v = i / N;
    const y = lerp(yTop, yBot, v);
    right.push([w(v), y]);
    left.unshift([-w(v), y]);
  }
  return ccw([...right, ...left.slice(1, -1)]);
}

export function sectionModel(kind, stage = 'none') {
  const S = SHAPES[kind];
  if (!S) throw new Error('知らない断面: ' + kind);
  const outer = ccw(splineClosed(S.outer));
  const dentinCtrl = S.dentin
    ? S.dentin
    : insetControl(S.outer, (x, y) => (y <= 0.05 ? 0.42 : lerp(0.25, S.enamel, smooth(0, 5.5, y))));
  let dentin = ccw(splineClosed(dentinCtrl));
  let pulp = ccw(splineClosed(S.pulp));
  let enamel = clipHalf(outer, (x, y) => y);
  const cementum = clipHalf(outer, (x, y) => -y);

  const [x0, x1] = xRange(outer);
  const apexY = yMin(outer);
  const crest = -2.0;
  const pdl = clipHalf(
    ccw(splineClosed(insetControl(S.outer, () => -0.45))),
    (x, y) => crest - y,
  );
  const bone = ccw(chaikin([
    [x0 - 0.2, crest - 0.9], [x0 - 4.5, crest - 1.6], [x0 - 4.5, apexY - 4.5], [x1 + 4.5, apexY - 4.5],
    [x1 + 4.5, crest - 1.6], [x1 + 0.2, crest - 0.9],
  ]));
  const gum = ccw(chaikin([
    [x0 + 0.3, 1.3], [x0 - 1.2, 1.0], [x0 - 5.6, -1.6], [x0 - 5.6, -8.5], [x1 + 5.6, -8.5], [x1 + 5.6, -1.6],
    [x1 + 1.2, 1.0], [x1 - 0.3, 1.3], [x1 - 1.5, -1], [x0 + 1.5, -1],
  ]));

  // むし歯
  let lesion = null, lesionColor = null;
  const yF = topYNear(outer);
  const yDEJ = topYNear(dentin);
  const yPulp = topYNear(pulp);
  const C = { yF, yDEJ, yPulp };
  if (S.cariesClip != null && stage !== 'none') {
    if (stage === 'C0') { lesion = lesionPoly(yF - 0.05, yF - 0.55, yDEJ, 0.55, 0.95); lesionColor = 'chalk'; }
    if (stage === 'C1') { lesion = lesionPoly(yF - 0.05, yF - 0.75 * (yF - yDEJ), yDEJ, 0.45, 0.95); lesionColor = 'brown'; }
    if (stage === 'C2') { lesion = lesionPoly(yF - 0.05, yDEJ - 0.55 * (yDEJ - yPulp), yDEJ, 0.45, 2.2); lesionColor = 'brown'; }
    if (stage === 'C3') { lesion = lesionPoly(yF - 0.05, yPulp - 0.45, yDEJ, 0.5, 2.4); lesionColor = 'dark'; }
    if (stage === 'C4') {
      // 頭の部分が崩れた形：層ごとに少しずつ違う高さで切り、上に黒ずんだ層をのせる
      const yc = S.cariesClip;
      const fullDentin = dentin;
      enamel = clipHalf(enamel, (x, y) => yc - 0.5 - y);
      dentin = clipHalf(dentin, (x, y) => yc + 0.3 - y);
      pulp = clipHalf(pulp, (x, y) => yc - 0.3 - y);
      lesion = clipHalf(clipHalf(fullDentin, (x, y) => yc + 0.3 - y), (x, y) => y - (yc - 0.6));
      lesionColor = 'dark';
    }
  }

  return {
    kind,
    stage,
    polys: { gum, bone, pdl, cementum, enamel, dentin, pulp },
    outer,
    canals: S.canals,
    lesion,
    lesionColor,
    levels: C,
    cariesOk: S.cariesClip != null,
    crownGone: stage === 'C4' && S.cariesClip != null,
  };
}
