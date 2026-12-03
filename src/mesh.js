// 輪（同じ点の数の輪の列）をつないで、閉じた形を作る。three.js を使わない。

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (e0, e1, x) => {
  if (e1 === e0) return x < e0 ? 0 : 1;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// rings: [[ [x,y,z], ... ], ...]  capStart / capEnd: [x,y,z]（輪の真ん中を閉じる点）
export function meshFromRings(rings, { capStart = null, capEnd = null, closed = true } = {}) {
  const M = rings[0].length;
  const pos = [];
  const idx = [];
  for (const r of rings) {
    if (r.length !== M) throw new Error('輪の点の数がそろっていない');
    for (const p of r) pos.push(p[0], p[1], p[2]);
  }
  const wrap = closed ? M : M - 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < wrap; j++) {
      const j2 = (j + 1) % M;
      const a = i * M + j, b = i * M + j2, c = (i + 1) * M + j, d = (i + 1) * M + j2;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (capStart) {
    const k = pos.length / 3;
    pos.push(...capStart);
    for (let j = 0; j < M; j++) idx.push(k, j, (j + 1) % M);
  }
  if (capEnd) {
    const base = (rings.length - 1) * M;
    const k = pos.length / 3;
    pos.push(...capEnd);
    for (let j = 0; j < M; j++) idx.push(k, base + ((j + 1) % M), base + j);
  }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}

export function signedVolume({ position: p, index: ix }) {
  let v = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1])
       - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c])
       + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

export function flipWinding(m) {
  const ix = m.index;
  for (let t = 0; t < ix.length; t += 3) {
    const tmp = ix[t + 1];
    ix[t + 1] = ix[t + 2];
    ix[t + 2] = tmp;
  }
  return m;
}

// 閉じた形の面が外を向くようにそろえる
export function ensureOutward(m) {
  if (signedVolume(m) < 0) flipWinding(m);
  return m;
}

export function bounds(position) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = position[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

export function allFinite(position) {
  for (let i = 0; i < position.length; i++) if (!Number.isFinite(position[i])) return false;
  return true;
}
