// 描く・さわる・ボタン。形の計算は他のファイル（three.js を使わない）にある。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TEETH, toothByFdi, LAYERS, CARIES, SECTION_KINDS, sectionKindOf, TMJ_TYPES, TMJ_CARE, TMJ_PARTS, JAW_PARTS } from './data.js';
import { PlateView } from './plate.js';
import { jawPose, discPose, nextReduction, temporalPoly, meatusPoly, mandiblePoly, discPoly, retroPoly, pterygoidPoly } from './tmj-shape.js';
import { buildJaw3D, CONDYLE_X, CONDYLE_Y, CONDYLE_Z } from './jaw3d.js';
import { smooth } from './mesh.js';
import { toothParts } from './tooth-shape.js';
import { layoutArch } from './arch.js';
import { gumMesh, boneMesh, palateMesh } from './jaw-shape.js';
import { sectionModel, LAYER_ORDER, inside } from './section-shape.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- 土台 ----------
const canvas = $('#c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
} catch (e) {
  $('#nogl').hidden = false;
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
$('#boot').hidden = true;
if (!(navigator.maxTouchPoints > 0)) $('#hint').textContent = 'ドラッグでまわす・ホイールで拡大・歯をクリック';
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;

const camera = new THREE.PerspectiveCamera(32, 1, 1, 3000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.8;
controls.minDistance = 40;
controls.maxDistance = 480;

scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x2a1b22, 0.8));
const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(60, 90, 140);
scene.add(key);
const rim = new THREE.DirectionalLight(0x9ab8ff, 1.1);
rim.position.set(-90, 50, -120);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffe2e2, 0.45);
fill.position.set(0, -80, 90);
scene.add(fill);

function geo(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.computeVertexNormals();
  return g;
}
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// ---------- 状態 ----------
const state = {
  view: 'arch',
  selected: null,
  isolate: false,
  open: false, explode: false, spin: false,
  upper: true, lower: true, gum: true, bone: true, clear: false, wisdom: true, numbers: false,
  sectionKind: 'molar', stage: 'none', apart: false, names: true, layer: null,
  cam: 'front',
  tmj: { type: 'normal', mode: '3d', cam: 'side', o: 0, target: 0, play: false, phase: 0, r: 1, rTarget: 1, muscles: true, splint: false },
  treat: { key: null, step: 0 },
};
const anim = { open: 0, explode: 0, apart: 0 };

// ---------- 歯ならび ----------
const archRoot = new THREE.Group();
scene.add(archRoot);
const upperJaw = new THREE.Group();
archRoot.add(upperJaw);
const PIVOT = new THREE.Vector3(0, CONDYLE_Y, CONDYLE_Z); // 下顎頭の中心（左右を結ぶ線）
const lowerPivot = new THREE.Group();
lowerPivot.position.copy(PIVOT);
archRoot.add(lowerPivot);
const lowerJaw = new THREE.Group();
lowerJaw.position.copy(PIVOT).multiplyScalar(-1);
lowerPivot.add(lowerJaw);

const enamelMat = () => new THREE.MeshPhysicalMaterial({ color: 0xf5f0e6, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.18 });
const rootMat = () => new THREE.MeshStandardMaterial({ color: 0xe3cd9f, roughness: 0.6 });
const gumMat = new THREE.MeshPhysicalMaterial({
  color: 0xd26b79, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35,
  sheen: 0.6, sheenColor: new THREE.Color(0xffb6c0), sheenRoughness: 0.5,
});
const palateMat = gumMat.clone();
palateMat.side = THREE.DoubleSide;
const boneMat = new THREE.MeshStandardMaterial({ color: 0xe9ddc8, roughness: 0.85 });

const partsCache = new Map();
const partsOf = (t, sg) => {
  const k = t.fdi + ':' + sg;
  if (!partsCache.has(k)) partsCache.set(k, toothParts(t, sg));
  return partsCache.get(k);
};
const layout = layoutArch((t, sg) => partsOf(t, sg).crownTop);

const teeth = new Map();
for (const t of TEETH) {
  const L = layout.get(t.fdi);
  const p = partsOf(t, L.buccalSign);
  const g = new THREE.Group();
  const cm = enamelMat(), rm = rootMat();
  const meshes = [new THREE.Mesh(geo(p.crown), cm), ...p.roots.map((r) => new THREE.Mesh(geo(r), rm))];
  for (const m of meshes) { m.userData.fdi = t.fdi; g.add(m); }
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(L.X), V(L.Y), V(L.Z)));
  g.position.set(...L.origin);
  (t.jaw === 'upper' ? upperJaw : lowerJaw).add(g);
  const away = V(L.N).multiplyScalar(9).addScaledVector(V(L.Y), -4.5);
  teeth.set(t.fdi, { t, L, group: g, home: g.position.clone(), away, mats: [cm, rm], crownTop: p.crownTop });
}

const jawParts = [];
function addJawPart(mesh, jaw, kind, mat) {
  const m = new THREE.Mesh(geo(mesh), mat);
  m.userData.layer = kind;
  (jaw === 'upper' ? upperJaw : lowerJaw).add(m);
  jawParts.push({ mesh: m, jaw, kind });
  return m;
}
for (const jaw of ['upper', 'lower']) {
  addJawPart(gumMesh(layout, TEETH, jaw), jaw, 'gum', gumMat);
  addJawPart(boneMesh(layout, TEETH, jaw), jaw, 'bone', boneMat);
}
addJawPart(palateMesh(layout, TEETH), 'upper', 'gum', palateMat);

// ---------- あご（立体） ----------
const jawFixed = new THREE.Group();
archRoot.add(jawFixed);
const jaw3 = buildJaw3D({ layout, teeth: TEETH, lowerJaw, fixedGroup: jawFixed, upperJaw });
const jawExtras = [...jaw3.parts.bone, ...jaw3.parts.skull];
const tmjGlow = new THREE.Mesh(
  new THREE.SphereGeometry(8, 24, 16),
  new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0, depthWrite: false, depthTest: false }),
);
tmjGlow.position.set(-CONDYLE_X - 4, CONDYLE_Y + 2, CONDYLE_Z);
tmjGlow.renderOrder = 10;
tmjGlow.raycast = () => {};
jawFixed.add(tmjGlow);

// ---------- 板の絵（顎関節の断面・治療） ----------
const tmjRoot = new THREE.Group();
tmjRoot.visible = false;
scene.add(tmjRoot);
const tmjView = new PlateView(tmjRoot);
const treatRoot = new THREE.Group();
treatRoot.visible = false;
scene.add(treatRoot);
const treatView = new PlateView(treatRoot);
let TREAT = null;
import('./treatment-shape.js').then((m) => { TREAT = m; buildTreatButtons(); }).catch(() => { TREAT = null; buildTreatButtons(); });

const TMJ_VIEW = { x0: -17, x1: 25, y0: -14, y1: 15 };
let tmjKey = '';
function buildTmj() {
  const t = state.tmj.type;
  const pose = jawPose(state.tmj.o, t);
  const disc = discPose(pose, state.tmj.r, t);
  const L = (k, extra) => ({ key: k, name: TMJ_PARTS[k].name, text: TMJ_PARTS[k].text, ...extra });
  tmjView.set({
    view: TMJ_VIEW,
    layers: [
      L('temporal', { poly: temporalPoly(), depth: 6.0, color: 0xcdb994, look: 'bone', hint: [2, 13] }),
      L('ptery', { poly: pterygoidPoly(pose, disc, t), depth: 6.2, color: 0xb8433f, look: 'soft', hint: [20, -4] }),
      L('meatus', { poly: meatusPoly(), depth: 6.3, color: 0x161b26, look: 'hole' }),
      L('retro', { poly: retroPoly(pose, disc, t), depth: 6.5, color: 0xd98a96, look: 'soft' }),
      L('mandible', { poly: mandiblePoly(t), frame: { x: pose.x, y: pose.y, rot: pose.rot }, depth: 6.9, color: 0xf0e5cc, look: 'bone', hint: [0, -9] }),
      L('disc', { poly: discPoly(t), frame: disc, depth: 7.5, color: 0xc4d3e8, look: 'plain' }),
    ],
  });
  tmjKey = '';
}
function updateTmjFrame(pose, disc) {
  const k = [pose.x, pose.y, pose.rot, disc.x, disc.y, disc.rot].map((v) => v.toFixed(3)).join(',');
  if (k === tmjKey) return;
  tmjKey = k;
  const t = state.tmj.type;
  tmjView.update('mandible', { frame: { x: pose.x, y: pose.y, rot: pose.rot } });
  tmjView.update('disc', { frame: disc });
  tmjView.update('retro', { poly: retroPoly(pose, disc, t) });
  tmjView.update('ptery', { poly: pterygoidPoly(pose, disc, t) });
}

const popEl = document.createElement('div');
popEl.className = 'pop';
popEl.hidden = true;
document.body.appendChild(popEl);
const pop = { text: '', until: 0 };
function showPop(text, ms = 700) { pop.text = text; pop.until = performance.now() + ms; }

function setOpacity(mat, o) {
  const tr = o < 0.995;
  if (mat.transparent !== tr) { mat.transparent = tr; mat.needsUpdate = true; }
  mat.opacity = o;
  mat.depthWrite = !tr;
}

// ---------- 断面 ----------
const sectionRoot = new THREE.Group();
sectionRoot.visible = false;
scene.add(sectionRoot);
const SEC_COLOR = {
  gum: 0xd26b79, bone: 0xdccaa9, pdl: 0xa94c5c, cementum: 0xd8bd84, enamel: 0xf8f4ec, dentin: 0xf0d9a6, pulp: 0xe0707f,
};
const LESION_COLOR = { chalk: 0xffffff, brown: 0x7b4a22, dark: 0x3a2214 };
const VESSEL = [
  { color: 0xd9363e, off: -1 },
  { color: 0xf2c94c, off: 0 },
  { color: 0x3d6fd9, off: 1 },
];
let section = null; // { model, items: [{mesh, key, depth, apart}] }

function disposeTree(o) {
  o.traverse((c) => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) c.material.dispose();
  });
}

function shapeOf(poly) {
  return new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
}

function buildSection() {
  for (const c of [...sectionRoot.children]) { sectionRoot.remove(c); disposeTree(c); }
  const model = sectionModel(state.sectionKind, state.stage);
  const items = [];
  const extrude = (poly, depth, color, keyName, apart, phys = false) => {
    const g = new THREE.ExtrudeGeometry(shapeOf(poly), {
      depth, bevelEnabled: true, bevelThickness: 0.18, bevelSize: 0.08, bevelSegments: 2, curveSegments: 1,
    });
    g.translate(0, 0, -depth / 2);
    const mat = phys
      ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 })
      : new THREE.MeshStandardMaterial({ color, roughness: keyName === 'bone' ? 0.9 : 0.55 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.layer = keyName;
    sectionRoot.add(mesh);
    items.push({ mesh, key: keyName, depth, apart });
    return mesh;
  };
  for (const L of LAYER_ORDER) {
    let color = SEC_COLOR[L.key];
    if (L.key === 'pulp' && state.stage === 'C3') color = 0xc22f3c;
    if (L.key === 'pulp' && state.stage === 'C4') color = 0x8a5f58;
    extrude(model.polys[L.key], L.depth, color, L.key, L.apart, L.key === 'enamel');
  }
  if (model.lesion) {
    const m = extrude(model.lesion, 8.5, LESION_COLOR[model.lesionColor], 'caries', 5);
    if (model.lesionColor === 'chalk') { m.material.emissive.setHex(0x8a8a8a); m.material.roughness = 1; }
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(model.lesion.map(([x, y]) => new THREE.Vector3(x, y, 4.25 + 0.2))),
      new THREE.LineBasicMaterial({ color: model.lesionColor === 'chalk' ? 0x8c7f6a : 0x2a1a10 }),
    );
    m.add(edge);
  }
  // 神経と血管
  const yLimit = model.crownGone ? sectionModel(state.sectionKind, 'C4').polys.pulp.reduce((a, p) => Math.max(a, p[1]), -99) - 0.4 : 99;
  for (const path of model.canals) {
    const pts = path.filter((p) => p[1] <= yLimit);
    if (pts.length < 2) continue;
    const dull = state.stage === 'C4';
    for (const v0 of VESSEL) {
      const v = dull ? { ...v0, color: { [-1]: 0x8f6f6a, 0: 0x9a8c70, 1: 0x6f7590 }[v0.off] } : v0;
      const shifted = pts.map(([x, y], i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let nx = -(b[1] - a[1]), ny = b[0] - a[0];
        const l = Math.hypot(nx, ny) || 1;
        nx /= l; ny /= l;
        const sp = y > 0.5 ? 0.32 : 0.13;
        return new THREE.Vector3(x + nx * sp * v.off, y + ny * sp * v.off, 4.4);
      });
      const curve = new THREE.CatmullRomCurve3(shifted);
      const g = new THREE.TubeGeometry(curve, 80, 0.085, 8, false);
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: v.color, roughness: 0.4, emissive: v.color, emissiveIntensity: 0.15 }));
      mesh.userData.layer = 'vessels';
      sectionRoot.add(mesh);
      items.push({ mesh, key: 'vessels', depth: 0, apart: 10, isTube: true });
    }
  }
  section = { model, items };
  computeSectionAnchors();
  highlightLayer();
}

// 名前の札をつける場所（その層が見えている点）
const LABEL_PLAN = {
  enamel: { side: 1, y: (m) => (m.crownGone ? null : m.levels.yF + 0.6) },
  dentin: { side: 1, y: (m) => (m.crownGone ? 1.2 : (m.levels.yDEJ + m.levels.yPulp) / 2 + 0.4) },
  pulp: { side: 1, y: (m) => (m.crownGone ? -1.0 : m.levels.yPulp - 1.2) },
  cementum: { side: 1, y: () => -5.5 },
  gum: { side: -1, y: () => -0.2 },
  pdl: { side: -1, y: () => -6.5 },
  bone: { side: -1, y: () => -11 },
  vessels: { side: -1, y: () => -15.5 },
};
function computeSectionAnchors() {
  const m = section.model;
  const order = LAYER_ORDER.map((l) => l.key);
  const xs = m.outer.map((p) => p[0]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  section.anchors = [];
  for (const [keyName, plan] of Object.entries(LABEL_PLAN)) {
    let found = null;
    const yPref = plan.y(m);
    if (yPref == null) continue;
    if (keyName === 'vessels') {
      const c = m.canals[0];
      found = [c[0][0], (c[0][1] + c[1][1]) / 2];
    } else {
      const poly = m.polys[keyName];
      const front = order.slice(order.indexOf(keyName) + 1).map((k) => m.polys[k]);
      if (m.lesion) front.push(m.lesion);
      for (let dy = 0; dy < 6 && !found; dy += 0.25) {
        for (const yy of [yPref - dy, yPref + dy]) {
          const xsScan = [];
          for (let x = x0 - 7; x <= x1 + 7; x += 0.05) xsScan.push(x);
          if (plan.side > 0) xsScan.reverse();
          for (const x of xsScan) {
            if (inside(poly, x, yy) && !front.some((f) => inside(f, x, yy))) { found = [x - plan.side * 0.12, yy]; break; }
          }
          if (found) break;
        }
      }
    }
    if (!found) continue;
    const item = section.items.find((i) => i.key === keyName);
    section.anchors.push({ key: keyName, side: plan.side, at: found, ly: found[1], depth: item?.depth ?? 0, apart: item?.apart ?? 0, colX: plan.side > 0 ? x1 + 6 : x0 - 6 });
  }
  // 分ける時：ななめ右から見るので、どの層も右の端が見える。札は全部右に並べる
  section.apartAnchors = [];
  for (const [keyName, plan] of Object.entries(LABEL_PLAN)) {
    const item = section.items.find((i) => i.key === keyName);
    if (!item) continue;
    let yPref = plan.y(m);
    if (yPref == null) continue;
    let at = null;
    if (keyName === 'vessels') {
      const c = m.canals[m.canals.length - 1];
      at = [c[0][0], (c[0][1] + c[1][1]) / 2];
    } else {
      const poly = m.polys[keyName];
      for (let dy = 0; dy < 6 && !at; dy += 0.25) {
        for (const yy of [yPref - dy, yPref + dy]) {
          for (let x = x1 + 7; x >= x0 - 7; x -= 0.05) if (inside(poly, x, yy)) { at = [x - 0.12, yy]; break; }
          if (at) break;
        }
      }
    }
    if (at) section.apartAnchors.push({ key: keyName, side: 1, at, ly: at[1], depth: item.depth, apart: item.apart, colX: x1 + 16 });
  }
  // 同じ側の札が重ならないように、上から順に間をあける
  for (const [side, src] of [[1, section.anchors], [-1, section.anchors], [1, section.apartAnchors]]) {
    const list = src.filter((a) => a.side === side).sort((a, b) => b.ly - a.ly);
    const gap = innerWidth > 720 ? 2.2 : 2.9;
    for (let i = 1; i < list.length; i++) {
      if (list[i - 1].ly - list[i].ly < gap) list[i].ly = list[i - 1].ly - gap;
    }
  }
}

function highlightLayer() {
  if (!section) return;
  for (const it of section.items) {
    const mat = it.mesh.material;
    if (it.key === 'caries' || it.isTube) continue;
    mat.emissive.setHex(state.layer === it.key ? 0x2a6fd6 : 0x000000);
    mat.emissiveIntensity = state.layer === it.key ? 0.35 : 0;
  }
}

// ---------- 札（ラベル）と線 ----------
const labelsEl = $('#labels');
const linesEl = $('#lines');
const numEls = new Map();
for (const t of TEETH) {
  const d = document.createElement('div');
  d.className = `num q${t.q}`;
  d.textContent = t.pos;
  d.hidden = true;
  labelsEl.appendChild(d);
  numEls.set(t.fdi, d);
}
const bigLabel = document.createElement('div');
bigLabel.className = 'lbl big';
bigLabel.hidden = true;
labelsEl.appendChild(bigLabel);
const secLabels = new Map();
function secLabel(keyName) {
  if (!secLabels.has(keyName)) {
    const d = document.createElement('div');
    d.className = 'lbl';
    d.textContent = LAYERS[keyName].name;
    labelsEl.appendChild(d);
    secLabels.set(keyName, d);
  }
  return secLabels.get(keyName);
}

const plateLabels = new Map();
function plateLabel(keyName, text) {
  if (!plateLabels.has(keyName)) {
    const d = document.createElement('div');
    d.className = 'lbl';
    labelsEl.appendChild(d);
    plateLabels.set(keyName, d);
  }
  const d = plateLabels.get(keyName);
  if (d.textContent !== text) d.textContent = text;
  return d;
}
const plateVisible = new Map();
function activePlate() {
  if (state.view === 'jaw' && state.tmj.mode === 'section') return tmjView;
  if (state.view === 'treat') return treatView;
  return null;
}

const tmp = new THREE.Vector3();
function toScreen(v) {
  tmp.copy(v).project(camera);
  return { x: (tmp.x * 0.5 + 0.5) * innerWidth, y: (-tmp.y * 0.5 + 0.5) * innerHeight, ok: tmp.z < 1 && tmp.z > -1 };
}
function line(a, b) {
  return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/><circle cx="${a.x.toFixed(1)}" cy="${a.y.toFixed(1)}" r="2.5"/>`;
}

const visRay = new THREE.Raycaster();
let visObjs = [];
let visFrame = 0;
function firstHit(worldPt) {
  const dir = worldPt.clone().sub(camera.position);
  const dist = dir.length();
  visRay.set(camera.position, dir.normalize());
  visRay.far = dist + 1;
  const h = visRay.intersectObjects(visObjs, false).find((x) => !(x.object.material.transparent && x.object.material.opacity < 0.5));
  return { h, dist };
}
const selAnchor = { fdi: null, local: null };
// 選んだ歯の、カメラから見えている面の点をさがす（ほお側・かむ面・舌側・横）
function pickToothAnchor(o) {
  const sg = o.L.buccalSign, T = o.t, top = o.crownTop;
  const cands = [
    [0, top * 0.55, sg * T.BL * 0.5], [0, top - 0.4, 0], [0, top * 0.55, -sg * T.BL * 0.5],
    [T.MD * 0.45, top * 0.55, 0], [-T.MD * 0.45, top * 0.55, 0], [0, top * 0.2, sg * T.cBL * 0.5],
  ];
  for (const c of cands) {
    const w = o.group.localToWorld(new THREE.Vector3(...c));
    const { h } = firstHit(w);
    if (h && h.object.userData.fdi === o.t.fdi) return new THREE.Vector3(...c);
  }
  return null;
}
const secVisible = new Map();

function updateLabels() {
  let svg = '';
  const recheck = visFrame++ % 6 === 0;
  if (recheck) {
    visObjs = [];
    const pv = activePlate();
    const root = pv ? pv.root : state.view === 'section' ? sectionRoot : archRoot;
    root.traverseVisible((o) => { if (o.isMesh) visObjs.push(o); });
  }
  // 番号
  for (const [fdi, d] of numEls) {
    const o = teeth.get(fdi);
    const show = state.view === 'arch' && state.numbers && o.group.visible && jawVisible(o.t.jaw);
    if (!show) { d.hidden = true; continue; }
    o.group.updateWorldMatrix(true, false);
    const s = toScreen(o.group.localToWorld(new THREE.Vector3(0, o.crownTop + 2.2, 0)));
    d.hidden = !s.ok;
    d.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
  }
  // 選んだ歯
  if (state.view === 'arch' && state.selected && jawVisible(toothByFdi(state.selected).jaw)) {
    const o = teeth.get(state.selected);
    o.group.updateWorldMatrix(true, false);
    if (recheck || selAnchor.fdi !== o.t.fdi) { selAnchor.fdi = o.t.fdi; selAnchor.local = pickToothAnchor(o); }
    const hiddenTooth = !selAnchor.local;
    const a = toScreen(o.group.localToWorld(selAnchor.local ? selAnchor.local.clone() : new THREE.Vector3(0, o.crownTop * 0.6, 0)));
    const dx = a.x < innerWidth / 2 ? -1 : 1;
    const b = { x: a.x + dx * Math.min(90, innerWidth * 0.12), y: a.y - 70 };
    b.x = Math.max(70, Math.min(innerWidth - 70, b.x));
    b.y = Math.max(110, b.y);
    bigLabel.hidden = !a.ok;
    bigLabel.textContent = `${o.t.palmer}　${o.t.name}${hiddenTooth ? '（向こう側）' : ''}`;
    const half = (bigLabel.offsetWidth || 160) / 2 + 8;
    b.x = Math.max(half, Math.min(innerWidth - half, b.x));
    bigLabel.style.transform = `translate(${b.x}px, ${b.y}px) translate(-50%, -50%)`;
    if (a.ok && !hiddenTooth) svg += line(a, b);
  } else bigLabel.hidden = true;
  // 断面の名前
  const showSec = state.view === 'section' && state.names && section;
  for (const d of secLabels.values()) d.hidden = true;
  if (showSec) {
    const list = anim.apart > 0.5 ? section.apartAnchors : section.anchors;
    for (const an of list) {
      const z = (an.key === 'vessels' ? 4.4 : an.depth / 2 + 0.18) + an.apart * anim.apart;
      const wpt = new THREE.Vector3(an.at[0], an.at[1], z);
      if (recheck) {
        const { h } = firstHit(wpt);
        secVisible.set(an.key, !h || h.object.userData.layer === an.key);
      }
      if (secVisible.get(an.key) === false) continue;
      const a = toScreen(wpt);
      const b = toScreen(new THREE.Vector3(an.colX, an.ly, z));
      const d = secLabel(an.key);
      d.hidden = !a.ok;
      d.classList.toggle('on', state.layer === an.key);
      const left = b.x < a.x;
      const wl = (d.offsetWidth || 90) + 6;
      if (left) b.x = Math.max(wl, b.x); else b.x = Math.min(innerWidth - wl, b.x);
      d.style.transform = `translate(${b.x}px, ${b.y}px) ${left ? 'translate(-100%, -50%)' : 'translate(0, -50%)'}`;
      if (a.ok) svg += line(a, b);
    }
  }
  // 板の絵の名前
  for (const d of plateLabels.values()) d.hidden = true;
  const pv = activePlate();
  if (pv && pv.plate && state.names) {
    for (const an of pv.anchors()) {
      const wpt = new THREE.Vector3(an.at[0], an.at[1], an.z);
      const vk = pv === tmjView ? 't:' + an.key : 'r:' + an.key;
      if (recheck) {
        const { h } = firstHit(wpt);
        const { dist } = firstHit(wpt);
        plateVisible.set(vk, !h || h.object.userData.layer === an.key || h.distance > dist - 0.8);
      }
      if (plateVisible.get(vk) === false) continue;
      const a = toScreen(wpt);
      const b = toScreen(new THREE.Vector3(an.colX, an.ly, an.z));
      const d = plateLabel(vk, an.name);
      d.hidden = !a.ok;
      d.classList.toggle('on', state.layer === an.key);
      const left = b.x < a.x;
      const wl = (d.offsetWidth || 90) + 6;
      if (left) b.x = Math.max(wl, b.x); else b.x = Math.min(innerWidth - wl, b.x);
      d.style.transform = `translate(${b.x}px, ${b.y}px) ${left ? 'translate(-100%, -50%)' : 'translate(0, -50%)'}`;
      if (a.ok) svg += line(a, b);
    }
  }
  // 音などの吹き出し
  const now = performance.now();
  if (now < pop.until && state.view === 'jaw') {
    let wp;
    if (state.tmj.mode === 'section') wp = new THREE.Vector3(2, 10.5, 4);
    else { jawFixed.updateWorldMatrix(true, false); wp = new THREE.Vector3(-CONDYLE_X - 6, CONDYLE_Y + 9, CONDYLE_Z).applyMatrix4(jawFixed.matrixWorld); }
    const s2 = toScreen(wp);
    popEl.hidden = !s2.ok;
    popEl.textContent = pop.text;
    popEl.style.transform = `translate(${s2.x}px, ${s2.y}px) translate(-50%, -100%)`;
  } else popEl.hidden = true;
  linesEl.innerHTML = svg;
}

// ---------- カメラ ----------
let camAnim = null;
function fitDistance(w, h) {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return Math.max(h / (2 * t), w / (2 * t * camera.aspect)) * 1.12;
}
function flyTo(target, dir, dist, ms = 800) {
  const d = dir.clone().normalize();
  camAnim = {
    t0: performance.now(), ms,
    fromP: camera.position.clone(), fromT: controls.target.clone(),
    toP: target.clone().addScaledVector(d, dist), toT: target.clone(),
  };
}
// カードを右に出す画面（パソコン・横向き）か、下に出す画面（スマホ・iPad の縦向き）か
const cardSide = () => innerWidth > 720 && !(innerHeight > innerWidth && innerWidth <= 1100);
// 下にカードが出る時、絵を置ける場所（画面の高さに対する割合）：上の帯からカードの上まで
function freeBand() {
  const top = 96, bottom = innerHeight - (innerHeight > 500 ? 76 + Math.min(innerHeight * 0.4, 230) : 70);
  return { frac: Math.max(0.35, (bottom - top) / innerHeight), mid: (top + bottom) / 2 / innerHeight };
}
function plateCam(v, ms) {
  const w = v.x1 - v.x0, h = v.y1 - v.y0;
  if (cardSide()) {
    flyTo(new THREE.Vector3((v.x0 + v.x1) / 2 + w * 0.28, (v.y0 + v.y1) / 2, 0), new THREE.Vector3(0, 0.05, 1), fitDistance(w * 2.0, h * 1.3), ms);
    return;
  }
  // 下に説明のカードが出るので、カードより上の場所に絵が収まるようにする
  const band = freeBand();
  const H = Math.max((h * 1.12) / band.frac, (w * 1.18) / camera.aspect);
  const cy = (v.y0 + v.y1) / 2 + H * (band.mid - 0.5);
  flyTo(new THREE.Vector3((v.x0 + v.x1) / 2, cy, 0), new THREE.Vector3(0, 0.05, 1), fitDistance(1, H) / 1.12, ms);
}
function camPreset(name, instant = false) {
  const ms = instant ? 0 : 800;
  if (state.view === 'jaw') {
    if (state.tmj.mode === 'section') plateCam(TMJ_VIEW, ms);
    else {
      const front = state.tmj.cam === 'front';
      const dir = front ? new THREE.Vector3(0, 0.08, 1) : new THREE.Vector3(-1, 0.12, 0.26);
      const tgt = front ? new THREE.Vector3(0, -10, -30) : new THREE.Vector3(-8, -10, -42);
      if (cardSide()) flyTo(tgt.add(new THREE.Vector3(front ? 30 : 0, 0, front ? 0 : 28)), dir, fitDistance(front ? 190 : 175, 160), ms);
      else {
        const band = freeBand();
        const H = Math.max(150 / band.frac, 150 / camera.aspect);
        tgt.y += H * (band.mid - 0.5) * 0.9;
        flyTo(tgt, dir, fitDistance(1, H) / 1.12, ms);
      }
    }
    return;
  }
  if (state.view === 'treat') {
    if (treatView.plate) plateCam(treatView.plate.view || { x0: -15, x1: 15, y0: -20, y1: 12 }, ms);
    return;
  }
  state.cam = name;
  if (state.view === 'section') {
    const wide = cardSide();
    const dir = state.apart ? new THREE.Vector3(0.5, 0.18, 1) : new THREE.Vector3(0.0, 0.05, 1);
    flyTo(new THREE.Vector3(wide ? 7 : 0, -3.5, 0), dir, fitDistance(wide ? 50 : 44, 40) * (state.apart ? 1.15 : 1), ms);
    return;
  }
  const ty = state.open ? -9 : -1, th = state.open ? 96 : 66;
  if (name === 'front') flyTo(new THREE.Vector3(0, ty, -18), new THREE.Vector3(0, 0.06, 1), fitDistance(74, th), ms);
  if (name === 'side') flyTo(new THREE.Vector3(0, ty, -20), new THREE.Vector3(1, 0.08, 0.35), fitDistance(state.open ? 110 : 78, th), ms);
  if (name === 'top') flyTo(new THREE.Vector3(0, -6, -24), new THREE.Vector3(0, 1, 0.32), fitDistance(76, 66), ms);
}
function explodeCam() {
  if (state.view !== 'arch' || state.cam === 'top') return;
  if (state.explode) flyTo(new THREE.Vector3(0, 0, -20), new THREE.Vector3(state.cam === 'side' ? 1 : 0, 0.06, state.cam === 'side' ? 0.35 : 1), fitDistance(96, 96));
  else camPreset(state.cam);
}
function focusTooth(fdi) {
  const o = teeth.get(fdi);
  o.group.updateWorldMatrix(true, false);
  const c = o.group.localToWorld(new THREE.Vector3(0, o.crownTop * 0.2, 0));
  const out = V(o.L.N);
  flyTo(c, out.clone().add(new THREE.Vector3(0, o.t.jaw === 'upper' ? -0.25 : 0.25, 0)), fitDistance(26, 34));
}

// ---------- 表示の切りかえ ----------
const jawVisible = (jaw) => (jaw === 'upper' ? state.upper : state.lower);

function applyArchVisibility() {
  const jawView = state.view === 'jaw';
  for (const m of jawExtras) m.visible = jawView;
  for (const mu of jaw3.parts.muscles) mu.mesh.visible = jawView && state.tmj.muscles;
  jaw3.parts.splint.visible = jawView && state.tmj.splint;
  tmjGlow.visible = jawView;
  for (const c of jaw3.parts.condyles) c.scale.y = jawView && state.tmj.type === 'IV' && c.userData.side < 0 ? 2.8 : 4.2;
  for (const o of teeth.values()) {
    o.group.visible = jawView ? true : jawVisible(o.t.jaw) && (state.wisdom || o.t.pos !== 8);
    const sel = !jawView && state.selected === o.t.fdi;
    const fade = !jawView && state.isolate && state.selected && !sel;
    for (const m of o.mats) {
      setOpacity(m, fade ? 0.12 : 1);
      m.emissive.setHex(sel ? 0x3d8bff : 0x000000);
      m.emissiveIntensity = sel ? 0.6 : 0;
    }
  }
  // 選んだ歯が見えなくなったら、選ぶのをやめる
  if (!jawView && state.selected && !teeth.get(state.selected).group.visible) {
    state.selected = null;
    state.isolate = false;
    if (state.view === 'arch') hideCard();
    applyArchVisibility();
  }
}

function applyJawParts() {
  const e = anim.explode;
  for (const p of jawParts) {
    if (state.view === 'jaw') {
      // あごの立体では、歯ぐきだけ出す（骨は下あごの骨が代わりに出る）
      p.mesh.visible = p.kind === 'gum';
      setOpacity(p.mesh.material, 1);
      continue;
    }
    const want = p.kind === 'gum' ? state.gum : state.bone;
    const o = (1 - e) * (state.clear ? 0.22 : 1) * (state.isolate && state.selected ? 0.0 : 1);
    p.mesh.visible = jawVisible(p.jaw) && want && o > 0.02;
    setOpacity(p.mesh.material, o);
  }
}

function setView(v) {
  if (v !== 'jaw' && state.tmj.play) state.tmj.play = false;
  state.view = v;
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('#tb-arch').hidden = v !== 'arch';
  $('#tb-section').hidden = v !== 'section';
  $('#tb-jaw').hidden = v !== 'jaw';
  $('#tb-treat').hidden = v !== 'treat';
  archRoot.visible = v === 'arch' || (v === 'jaw' && state.tmj.mode === '3d');
  sectionRoot.visible = v === 'section';
  tmjRoot.visible = v === 'jaw' && state.tmj.mode === 'section';
  treatRoot.visible = v === 'treat';
  state.layer = null;
  applyArchVisibility();
  if (v === 'jaw' || v === 'treat') {
    $('#hint').classList.add('gone');
    controls.autoRotate = false;
    controls.minDistance = 12;
    if (v === 'jaw') {
      if (state.tmj.mode === 'section' && !tmjView.plate) buildTmj();
      $('#subtitle').textContent = state.tmj.mode === 'section' ? '右の顎関節を横から切った図（右が顔の前）' : '下あご・顎関節・かむ筋肉（右から見た所）';
      showTmjType();
    } else {
      if (!state.treat.key && TREAT) state.treat.key = TREAT.PROCEDURES[0].key;
      showStep(true);
    }
    syncButtons();
    camPreset('', false);
    return;
  }
  if (v === 'section') {
    $('#hint').classList.add('gone');
    if (!section || section.model.kind !== state.sectionKind || section.model.stage !== state.stage) buildSection();
    $('#subtitle').textContent = SECTION_KINDS[state.sectionKind].title;
    controls.minDistance = 12;
    controls.autoRotate = false;
    hideCard();
    if (state.stage !== 'none') showCaries();
  } else {
    $('#subtitle').textContent = '';
    controls.minDistance = 40;
    controls.autoRotate = state.spin;
    if (state.selected) showTooth(state.selected); else hideCard();
  }
  camPreset(v === 'section' ? 'section' : state.cam === 'section' || !state.cam ? 'front' : state.cam);
}

function syncButtons() {
  $$('[data-jmode]').forEach((b) => b.classList.toggle('on', b.dataset.jmode === state.tmj.mode));
  $$('[data-tmj]').forEach((b) => b.classList.toggle('on', b.dataset.tmj === state.tmj.type));
  $$('[data-jtoggle]').forEach((b) => { b.classList.toggle('on', !!state.tmj[b.dataset.jtoggle]); b.disabled = state.tmj.mode !== '3d'; });
  $$('[data-jcam]').forEach((b) => b.classList.toggle('on', state.tmj.mode === '3d' && b.dataset.jcam === state.tmj.cam));
  $$('[data-plate-only]').forEach((b) => { b.disabled = state.tmj.mode === '3d'; });
  $('#tmj-play').classList.toggle('on', state.tmj.play);
  $('#tmj-play').textContent = state.tmj.play ? '止める' : '開け閉め';
  $$('[data-proc]').forEach((b) => b.classList.toggle('on', b.dataset.proc === state.treat.key));
  $$('[data-toggle]').forEach((b) => b.classList.toggle('on', !!state[b.dataset.toggle]));
  $$('[data-cam]').forEach((b) => b.classList.toggle('on', b.dataset.cam === state.cam));
  $$('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === state.sectionKind));
  const cariesOk = state.sectionKind !== 'anterior';
  $$('[data-stage]').forEach((b) => {
    b.classList.toggle('on', b.dataset.stage === state.stage);
    b.disabled = !cariesOk;
  });
}

// ---------- 説明カード ----------
const card = $('#card');
function fillCard({ kicker = '', title = '', rows = [], text = '', actions = [] }) {
  card.querySelector('.card-kicker').textContent = kicker;
  card.querySelector('.card-title').textContent = title;
  const dl = card.querySelector('.card-rows');
  dl.innerHTML = '';
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  }
  card.querySelector('.card-text').textContent = text;
  card.classList.toggle('short', text.length > 70);
  const act = card.querySelector('.card-actions');
  act.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.textContent = a.label;
    if (a.main) b.className = 'main';
    b.addEventListener('click', a.run);
    act.appendChild(b);
  }
  card.hidden = false;
}
function hideCard() { card.hidden = true; }
card.querySelector('.more').addEventListener('click', () => card.classList.remove('short'));
card.querySelector('.x').addEventListener('click', () => {
  hideCard();
  if (state.view === 'arch') { state.selected = null; state.isolate = false; applyArchVisibility(); }
  else if (activePlate()) { state.layer = null; activePlate().setHighlight(null); }
  else { state.layer = null; highlightLayer(); }
});

function showTooth(fdi) {
  const t = toothByFdi(fdi);
  fillCard({
    kicker: `${t.palmer}　・　FDI ${t.fdi}`,
    title: t.nick ? `${t.name}（${t.nick}）` : t.name,
    rows: [['役目', t.role], ['根の数', t.roots + '（目安）'], ['生える時期', t.erupt + '（目安）']],
    text: t.note,
    actions: [
      { label: '断面を見る', main: true, run: () => { state.sectionKind = sectionKindOf(t); state.stage = 'none'; syncButtons(); setView('section'); } },
      {
        label: state.isolate ? 'ぜんぶ表示' : 'この歯だけ',
        run: () => {
          state.isolate = !state.isolate;
          applyArchVisibility();
          showTooth(fdi);
          if (state.isolate) focusTooth(fdi); else camPreset(state.cam);
        },
      },
    ],
  });
}
function showLayer(keyName) {
  const L = keyName === 'caries' ? null : LAYERS[keyName];
  if (keyName === 'caries') { showCaries(); return; }
  fillCard({ kicker: SECTION_KINDS[state.sectionKind].name + 'の断面', title: L.name, text: L.text });
}
function showCaries() {
  const c = CARIES.find((x) => x.key === state.stage);
  if (!c || c.key === 'none') { hideCard(); return; }
  fillCard({ kicker: 'むし歯の進み方', title: c.name, text: c.text + '（段階の分け方は一般的な目安）' });
}

function showTmjType() {
  const T = TMJ_TYPES.find((x) => x.key === state.tmj.type);
  fillCard({
    kicker: state.tmj.type === 'normal' ? '顎関節' : '顎関節症の型（日本顎関節学会の分類）',
    title: T.name,
    text: T.text + (state.tmj.type === 'normal' ? '' : '\n\n' + TMJ_CARE),
    actions: [{ label: state.tmj.play ? '止める' : '口を開け閉めする', main: true, run: () => { togglePlay(); showTmjType(); } }],
  });
}
function showStep(fit = false) {
  if (!TREAT) {
    treatView.clear();
    $('#subtitle').textContent = '';
    fillCard({ kicker: '治療', title: '準備中', text: '治療の絵を読み込めませんでした。' });
    return;
  }
  const P = TREAT.PROCEDURES.find((p) => p.key === state.treat.key) || TREAT.PROCEDURES[0];
  state.treat.key = P.key;
  const i = Math.max(0, Math.min(P.steps.length - 1, state.treat.step));
  state.treat.step = i;
  const plate = TREAT.treatmentPlate(P.key, i);
  const prevView = JSON.stringify(treatView.plate?.view || null);
  treatView.set(plate);
  state.layer = null;
  $('#subtitle').textContent = P.name + '（一般的な流れの例。医院や歯の状態で違います）';
  $('#st-label').textContent = `${i + 1} / ${P.steps.length}`;
  $('#st-prev').disabled = i === 0;
  $('#st-next').disabled = i === P.steps.length - 1;
  const S = P.steps[i];
  fillCard({
    kicker: `${P.name}　手順 ${i + 1} / ${P.steps.length}`,
    title: S.title,
    text: S.text,
    actions: [
      { label: '前へ', run: () => { state.treat.step--; showStep(); } },
      { label: '次へ', main: true, run: () => { state.treat.step++; showStep(); } },
    ].filter((a) => (a.label === '前へ' ? i > 0 : i < P.steps.length - 1)),
  });
  if (fit || JSON.stringify(plate.view || null) !== prevView) camPreset('');
}
function togglePlay() {
  state.tmj.play = !state.tmj.play;
  if (state.tmj.play) state.tmj.phase = Math.acos(1 - 2 * Math.min(0.999, state.tmj.target)) / (2 * Math.PI);
  syncButtons();
}

// ---------- さわる ----------
const ray = new THREE.Raycaster();
let down = null;
canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now() };
  $('#hint').classList.add('gone');
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 600;
  down = null;
  if (moved < 8 && quick) pick(e.clientX, e.clientY);
});

function pick(x, y) {
  const p = new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(p, camera);
  const pv = activePlate();
  if (pv) {
    const hits = ray.intersectObjects(pv.meshes(), false);
    if (!hits.length) return;
    const keyName = hits[0].object.userData.layer;
    const L = pv.info(keyName);
    if (!L) return;
    state.layer = keyName;
    pv.setHighlight(keyName);
    const back = pv === treatView
      ? [{ label: '手順の説明にもどる', main: true, run: () => { pv.setHighlight(null); state.layer = null; showStep(); } }]
      : [{ label: '型の説明にもどる', main: true, run: () => { pv.setHighlight(null); state.layer = null; showTmjType(); } }];
    fillCard({ kicker: pv === treatView ? '治療の絵' : '顎関節', title: L.name || keyName, text: L.text || '', actions: back });
    return;
  }
  if (state.view === 'jaw') {
    const objs = [];
    archRoot.traverseVisible((o) => { if (o.isMesh) objs.push(o); });
    const h = ray.intersectObjects(objs, false).find((x) => !(x.object.material.transparent && x.object.material.opacity < 0.3));
    if (!h) return;
    const u = h.object.userData;
    if (u.jawPart) {
      const J = JAW_PARTS[u.jawPart];
      fillCard({ kicker: 'あご', title: J.name, text: J.text, actions: [{ label: '型の説明にもどる', run: showTmjType }] });
    } else if (u.fdi) {
      const t = toothByFdi(u.fdi);
      fillCard({ kicker: `${t.palmer}　・　FDI ${t.fdi}`, title: t.name, text: t.role, actions: [{ label: '型の説明にもどる', run: showTmjType }] });
    } else if (u.layer && LAYERS[u.layer]) {
      fillCard({ kicker: 'あご', title: LAYERS[u.layer].name, text: LAYERS[u.layer].text, actions: [{ label: '型の説明にもどる', run: showTmjType }] });
    }
    return;
  }
  if (state.view === 'arch') {
    const objs = [];
    archRoot.traverseVisible((o) => { if (o.isMesh) objs.push(o); });
    const hits = ray.intersectObjects(objs, false).filter((h) => !(h.object.material.transparent && h.object.material.opacity < 0.5));
    const h = hits[0];
    if (!h) return;
    if (h.object.userData.fdi) selectTooth(h.object.userData.fdi);
    else if (h.object.userData.layer) {
      state.selected = null; state.isolate = false; applyArchVisibility();
      const L = LAYERS[h.object.userData.layer];
      fillCard({ kicker: '歯ならび', title: L.name, text: L.text + '　（「歯ぐき」「骨」のボタンで消すと、根が見える）' });
    }
  } else if (section) {
    const hits = ray.intersectObjects(section.items.map((i) => i.mesh), false);
    if (!hits.length) return;
    // 前にある物（z の大きい物）を優先
    const keyName = hits[0].object.userData.layer;
    state.layer = keyName === 'caries' ? null : keyName;
    highlightLayer();
    showLayer(keyName);
  }
}

function selectTooth(fdi) {
  if (state.selected !== fdi) state.isolate = false;
  state.selected = fdi;
  applyArchVisibility();
  showTooth(fdi);
}

// ---------- ボタン ----------
$$('.tabs button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
$$('[data-cam]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.cam === 'top') { state.upper = false; state.lower = true; }
  else if (state.cam === 'top') { state.upper = true; }
  state.isolate = false;
  camPreset(b.dataset.cam);
  applyArchVisibility();
  syncButtons();
}));
$$('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.toggle;
  state[k] = !state[k];
  if (k === 'spin') controls.autoRotate = state.spin;
  if (k === 'explode' && state.explode) state.isolate = false;
  if (k === 'explode') explodeCam();
  if (k === 'open' && !state.explode && !state.isolate && state.cam !== 'top') camPreset(state.cam);
  if (k === 'apart') camPreset('section');
  if (k === 'upper' || k === 'lower') {
    if (!state.upper && !state.lower) state[k === 'upper' ? 'lower' : 'upper'] = true;
  }
  applyArchVisibility();
  if (state.selected && state.view === 'arch' && !card.hidden) showTooth(state.selected);
  syncButtons();
}));
function chooseKind(kind) {
  state.sectionKind = kind;
  if (kind === 'anterior') state.stage = 'none';
  state.layer = null;
  buildSection();
  $('#subtitle').textContent = SECTION_KINDS[kind].title;
  if (state.stage !== 'none') showCaries(); else hideCard();
  syncButtons();
}
function chooseStage(st) {
  if (state.sectionKind === 'anterior') return;
  state.stage = st;
  state.layer = null;
  buildSection();
  showCaries();
  syncButtons();
}
$$('[data-kind]').forEach((b) => b.addEventListener('click', () => chooseKind(b.dataset.kind)));

// あご
$$('[data-jmode]').forEach((b) => b.addEventListener('click', () => {
  state.tmj.mode = b.dataset.jmode;
  if (state.tmj.mode === 'section') buildTmj();
  setView('jaw');
}));
const tmjGrp = $('#tmj-types');
for (const T of TMJ_TYPES) {
  const b = document.createElement('button');
  b.dataset.tmj = T.key;
  b.textContent = T.label;
  b.addEventListener('click', () => chooseTmj(T.key));
  tmjGrp.appendChild(b);
}
function chooseTmj(key) {
  state.tmj.type = key;
  if (key === 'I') state.tmj.muscles = true; // 筋肉の痛みの型は、筋肉が見えていないと分からない
  state.tmj.rTarget = state.tmj.r = key === 'IIIa' || key === 'IIIb' ? (state.tmj.o > 0.42 && key === 'IIIa' ? 1 : 0) : 1;
  jawPose(0.5, key); // 動きの表を先に作る
  if (state.tmj.mode === 'section') buildTmj();
  applyArchVisibility();
  state.layer = null;
  showTmjType();
  syncButtons();
}
$$('[data-jtoggle]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.jtoggle;
  state.tmj[k] = !state.tmj[k];
  applyArchVisibility();
  if (k === 'splint' && state.tmj.splint) {
    const J = JAW_PARTS.splint;
    fillCard({ kicker: 'あご', title: J.name, text: J.text, actions: [{ label: '型の説明にもどる', run: showTmjType }] });
  } else if (k === 'splint') showTmjType();
  syncButtons();
}));
$$('[data-jcam]').forEach((b) => b.addEventListener('click', () => {
  state.tmj.cam = b.dataset.jcam;
  if (state.tmj.mode !== '3d') { state.tmj.mode = '3d'; setView('jaw'); }
  else camPreset('');
  syncButtons();
}));
$('#st-reset').addEventListener('click', () => camPreset(''));
$('#tmj-play').addEventListener('click', () => { togglePlay(); if (state.view === 'jaw' && !card.hidden) showTmjType(); });
$('#tmj-open').addEventListener('input', (e) => {
  state.tmj.play = false;
  state.tmj.target = Number(e.target.value) / 100;
  syncButtons();
});

// 治療
function buildTreatButtons() {
  const g = $('#treat-procs');
  g.innerHTML = '';
  if (!TREAT) return;
  for (const P of TREAT.PROCEDURES) {
    const b = document.createElement('button');
    b.dataset.proc = P.key;
    b.textContent = P.short || P.name;
    b.addEventListener('click', () => { state.treat.key = P.key; state.treat.step = 0; showStep(true); syncButtons(); });
    g.appendChild(b);
  }
  syncButtons();
  if (state.view === 'treat') showStep(true);
}
$('#st-prev').addEventListener('click', () => { state.treat.step--; showStep(); });
$('#st-next').addEventListener('click', () => { state.treat.step++; showStep(); });
const cg = $('#caries-grp');
for (const c of CARIES) {
  const b = document.createElement('button');
  b.dataset.stage = c.key;
  b.textContent = c.label;
  b.addEventListener('click', () => chooseStage(c.key));
  cg.appendChild(b);
}

// ---------- 毎コマ ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', () => { resize(); camPreset(state.view === 'section' ? 'section' : state.view === 'arch' ? state.cam || 'front' : '', true); });
setTimeout(() => { for (const T of TMJ_TYPES) jawPose(0.5, T.key); }, 1500);

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
function step(dt) {
  const k = Math.min(1, dt * 5);
  anim.open += ((state.open ? 1 : 0) - anim.open) * k;
  anim.explode += ((state.explode ? 1 : 0) - anim.explode) * k;
  anim.apart += ((state.apart ? 1 : 0) - anim.apart) * k;

  // あごの動き（下顎頭が回って、前へすべる）
  const T = state.tmj;
  const jawView = state.view === 'jaw';
  if (jawView) {
    if (T.play) {
      T.phase += dt / 3.6;
      T.target = 0.5 - 0.5 * Math.cos(T.phase * 2 * Math.PI);
      $('#tmj-open').value = Math.round(T.target * 100);
    }
    const prev = T.o;
    T.o += (T.target - T.o) * Math.min(1, dt * 7);
    const moving = Math.abs(T.o - prev) > 0.0008;
    const r2 = nextReduction(T.type, T.rTarget, T.o, T.o >= prev);
    if (r2 !== T.rTarget) { T.rTarget = r2; showPop('カクッ'); }
    T.r += (T.rTarget - T.r) * Math.min(1, dt * 16);
    if (T.type === 'IV' && moving) showPop('ギシギシ…', 300);
    if (T.type === 'IIIb' && T.o > 0.62) showPop('これ以上開かない', 300);
  }
  const jawType = jawView ? T.type : 'normal';
  const jawO = jawView ? Math.max(T.o * 0.85, T.splint && T.mode === '3d' ? 0.07 : 0) : anim.open * 0.7;
  const pose = jawPose(jawO, jawType), p0 = jawPose(0, jawType);
  lowerPivot.position.set(0, CONDYLE_Y + pose.y - p0.y, CONDYLE_Z + pose.x - p0.x);
  lowerPivot.rotation.x = -pose.rot;
  lowerPivot.rotation.y = jawView && jawType === 'IIIb' ? -0.08 * smooth(0, 0.55, jawO) : 0;
  if (jawView) {
    const pulse = 0.3 + 0.25 * Math.sin(performance.now() / 260);
    if (T.mode === '3d') {
      if (T.muscles) jaw3.updateMuscles();
      for (const mu of jaw3.parts.muscles) {
        mu.mesh.material.emissive.setHex(T.type === 'I' ? 0xff2020 : 0x000000);
        mu.mesh.material.emissiveIntensity = T.type === 'I' ? pulse : 0;
      }
      tmjGlow.material.opacity = T.type === 'II' ? 0.32 + 0.14 * Math.sin(performance.now() / 260) : 0;
    } else if (tmjView.plate) {
      updateTmjFrame(pose, discPose(pose, T.r, jawType));
      const glowKeys = T.type === 'I' ? ['ptery'] : T.type === 'II' ? ['retro'] : [];
      if (state.layer) tmjView.setHighlight(state.layer);
      else tmjView.setGlow(glowKeys, pulse);
    }
  }
  const ex = jawView ? 0 : anim.explode;
  for (const o of teeth.values()) o.group.position.copy(o.home).addScaledVector(o.away, ex);
  applyJawParts();

  if (section) {
    for (const it of section.items) it.mesh.position.z = it.apart * anim.apart;
  }
  if (camAnim) {
    const f = camAnim.ms ? Math.min(1, (performance.now() - camAnim.t0) / camAnim.ms) : 1;
    const e = ease(f);
    camera.position.lerpVectors(camAnim.fromP, camAnim.toP, e);
    controls.target.lerpVectors(camAnim.fromT, camAnim.toT, e);
    if (f >= 1) camAnim = null;
  }
  controls.update(dt);
  renderer.render(scene, camera);
  updateLabels();
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  requestAnimationFrame(loop);
}

resize();
applyArchVisibility();
syncButtons();
camPreset('front', true);
requestAnimationFrame(loop);

// ---------- 確認用の入口 ----------
window.__tooth3d = {
  select: (fdi) => selectTooth(fdi),
  view: (v) => setView(v),
  section: (kind) => chooseKind(kind),
  caries: (st) => chooseStage(st),
  set: (k, v) => { state[k] = v; if (k === 'spin') controls.autoRotate = v; if (k === 'explode') explodeCam(); if (k === 'apart') camPreset('section'); applyArchVisibility(); syncButtons(); },
  cam: (n) => camPreset(n, true),
  step: (ms = 16) => { for (let t = 0; t < ms; t += 16) { camAnim && (camAnim.ms = 0); step(0.016); } },
  state: () => JSON.parse(JSON.stringify({ ...state, anim, labels: section?.anchors?.map((a) => a.key) })),
  tmj: (type, o, mode) => {
    if (mode) { state.tmj.mode = mode; if (mode === 'section') buildTmj(); if (state.view === 'jaw') setView('jaw'); }
    if (type) chooseTmj(type);
    if (o != null) { state.tmj.play = false; state.tmj.target = state.tmj.o = o; syncButtons(); }
  },
  treat: (key, i = 0) => { state.treat.key = key; state.treat.step = i; if (state.view !== 'treat') setView('treat'); else showStep(true); syncButtons(); },
  plateAnchors: () => (activePlate() ? activePlate().anchors().map((a) => a.key) : []),
};
