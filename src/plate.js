// 板の絵（プレート）を three.js で描く。形式は CLAUDE.md の「板の絵（プレート）の形式」。
import * as THREE from 'three';
import { inside } from './section-shape.js';

const LOOK = {
  enamel: (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
  metal: (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.8 }),
  soft: (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(0xffc0c8) }),
  bone: (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }),
  hole: (c) => new THREE.MeshStandardMaterial({ color: c ?? 0x161b26, roughness: 1 }),
  plain: (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 }),
};

const apply = (poly, f) => (f ? poly.map(([x, y]) => [x * Math.cos(f.rot) - y * Math.sin(f.rot) + f.x, x * Math.sin(f.rot) + y * Math.cos(f.rot) + f.y]) : poly);

function shapeGeo(poly, depth) {
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.18, bevelSize: 0.08, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

export class PlateView {
  constructor(root) {
    this.root = root;
    this.items = new Map();
    this.plate = null;
    this.anchorsCache = [];
  }
  clear() {
    for (const c of [...this.root.children]) {
      this.root.remove(c);
      c.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    this.items.clear();
    this.plate = null;
  }
  set(plate) {
    this.clear();
    this.plate = plate;
    for (const L of plate.layers || []) {
      const mat = (LOOK[L.look] || LOOK.plain)(L.color);
      if (L.opacity != null && L.opacity < 1) { mat.transparent = true; mat.opacity = L.opacity; mat.depthWrite = false; }
      const mesh = new THREE.Mesh(shapeGeo(L.poly, L.depth), mat);
      mesh.userData.layer = L.key;
      this._frame(mesh, L);
      this.root.add(mesh);
      this.items.set(L.key, { mesh, L: { ...L }, kind: 'layer' });
    }
    for (const T of plate.tubes || []) {
      if (T.pts.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(T.pts.map(([x, y]) => new THREE.Vector3(x, y, T.z ?? 4.4)));
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 80, T.r ?? 0.1, 8, false),
        new THREE.MeshStandardMaterial({ color: T.color, roughness: 0.4, emissive: T.color, emissiveIntensity: 0.12 }),
      );
      mesh.userData.layer = T.key;
      this.root.add(mesh);
      this.items.set(T.key, { mesh, L: { ...T, kind: 'tube' }, kind: 'tube' });
    }
    for (const [i, M] of (plate.marks || []).entries()) {
      const g = new THREE.BufferGeometry().setFromPoints(M.pts.map(([x, y]) => new THREE.Vector3(x, y, M.z ?? 5)));
      const mat = M.dashed
        ? new THREE.LineDashedMaterial({ color: M.color ?? 0x1d2433, dashSize: 0.6, gapSize: 0.4 })
        : new THREE.LineBasicMaterial({ color: M.color ?? 0x1d2433 });
      const line = new THREE.Line(g, mat);
      if (M.dashed) line.computeLineDistances();
      this.root.add(line);
      this.items.set('__mark' + i, { mesh: line, L: M, kind: 'mark' });
    }
    this.anchorsCache = null;
  }
  _frame(mesh, L) {
    const f = L.frame;
    mesh.position.set(f ? f.x : 0, f ? f.y : 0, L.z ?? 0);
    mesh.rotation.z = f ? f.rot : 0;
  }
  // 形や位置を変える（動く絵のため）
  update(key, { poly, frame } = {}) {
    const it = this.items.get(key);
    if (!it) return;
    if (poly) {
      it.mesh.geometry.dispose();
      it.mesh.geometry = shapeGeo(poly, it.L.depth);
      it.L.poly = poly;
    }
    if (frame) { it.L.frame = frame; this._frame(it.mesh, it.L); }
    this.anchorsCache = null;
  }
  worldPoly(key) {
    const it = this.items.get(key);
    return it && it.kind === 'layer' ? apply(it.L.poly, it.L.frame) : null;
  }
  info(key) {
    const it = this.items.get(key);
    return it ? it.L : null;
  }
  meshes() {
    return [...this.items.values()].filter((i) => i.kind !== 'mark').map((i) => i.mesh);
  }
  setGlow(keys, amount, color = 0xff2a2a) {
    for (const [k, it] of this.items) {
      if (it.kind === 'mark') continue;
      const m = it.mesh.material;
      if (!m.emissive) continue;
      if (keys.includes(k)) { m.emissive.setHex(color); m.emissiveIntensity = amount; }
      else if (it.kind !== 'tube') { m.emissive.setHex(0x000000); m.emissiveIntensity = 0; }
    }
  }
  setHighlight(key) {
    for (const [k, it] of this.items) {
      if (it.kind !== 'layer') continue;
      const m = it.mesh.material;
      if (k === key) { m.emissive.setHex(0x2a6fd6); m.emissiveIntensity = 0.35; }
      else if (m.emissiveIntensity && m.emissive.getHex() === 0x2a6fd6) { m.emissive.setHex(0); m.emissiveIntensity = 0; }
    }
  }
  // 名前の札の場所：その層が見えている点（前の層に隠れていない点）
  anchors() {
    if (this.anchorsCache) return this.anchorsCache;
    const out = [];
    const layers = [...this.items.values()].filter((i) => i.kind === 'layer');
    const front = (L) => (L.z ?? 0) + L.depth / 2;
    const v = this.plate?.view || { x0: -15, x1: 15, y0: -20, y1: 12 };
    const cx = (v.x0 + v.x1) / 2;
    for (const it of layers) {
      const L = it.L;
      if (L.label === false || !L.name) continue;
      const P = apply(L.poly, L.frame);
      const cover = layers.filter((o) => o !== it && front(o.L) > front(L)).map((o) => apply(o.L.poly, o.L.frame));
      const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
      const x0 = Math.max(Math.min(...xs), v.x0 - 2), x1 = Math.min(Math.max(...xs), v.x1 + 2);
      const y0 = Math.max(Math.min(...ys), v.y0 - 2), y1 = Math.min(Math.max(...ys), v.y1 + 2);
      const step = Math.max(0.2, Math.min(x1 - x0, y1 - y0) / 28);
      const ok = [];
      for (let x = x0 + step / 2; x < x1; x += step) {
        for (let y = y0 + step / 2; y < y1; y += step) {
          if (inside(P, x, y) && !cover.some((c) => inside(c, x, y))) ok.push([x, y]);
        }
      }
      if (!ok.length) continue;
      const hint = L.hint || [ok.reduce((a, p) => a + p[0], 0) / ok.length, ok.reduce((a, p) => a + p[1], 0) / ok.length];
      let best = ok[0], bd = Infinity;
      for (const p of ok) { const d = (p[0] - hint[0]) ** 2 + (p[1] - hint[1]) ** 2; if (d < bd) { bd = d; best = p; } }
      const side = best[0] < cx ? -1 : 1;
      out.push({ key: L.key, name: L.name, at: best, ly: best[1], z: front(L) + 0.18, side, colX: side > 0 ? v.x1 + 2.5 : v.x0 - 2.5 });
    }
    for (const it of this.items.values()) {
      if (it.kind !== 'tube' || it.L.label === false || !it.L.name) continue;
      const p = it.L.pts[Math.floor(it.L.pts.length / 3)];
      if (out.some((a) => a.name === it.L.name)) continue;
      const side = p[0] < cx ? -1 : 1;
      out.push({ key: it.L.key, name: it.L.name, at: p, ly: p[1], z: it.L.z ?? 4.4, side, colX: side > 0 ? v.x1 + 2.5 : v.x0 - 2.5 });
    }
    for (const side of [1, -1]) {
      const list = out.filter((a) => a.side === side).sort((a, b) => b.ly - a.ly);
      const gap = (v.y1 - v.y0) / (typeof innerWidth !== 'undefined' && innerWidth <= 720 ? 9 : 14);
      for (let i = 1; i < list.length; i++) if (list[i - 1].ly - list[i].ly < gap) list[i].ly = list[i - 1].ly - gap;
    }
    this.anchorsCache = out;
    return out;
  }
}
