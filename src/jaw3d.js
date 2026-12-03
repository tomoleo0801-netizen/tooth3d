// 「あご」の立体：下あごの骨（体・枝・下顎頭）、頭の骨の関節のくぼみ、頬骨弓、かむ筋肉、マウスピース。
// 座標は歯ならびと同じ（mm、x = 患者さんの左が +、y = 上、z = 前）。
import * as THREE from 'three';
import { mandibleBodyMesh, splintMesh } from './jaw-shape.js';
import { temporalPoly, jawPose } from './tmj-shape.js';
import { clipHalf } from './section-shape.js';
import { lerp, smooth } from './mesh.js';

// 下顎頭の中心（左右）。口を閉じた時
export const CONDYLE_Y = 21, CONDYLE_Z = -68, CONDYLE_X = 48;
const P0 = jawPose(0, 'normal');

function geoOf(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.computeVertexNormals();
  return g;
}

// 横から見た形（z, y）を、外へ開く板にする（下あごの枝）
const RAMUS = [
  [-47, -36], [-50, -16], [-51, -2], [-52, 16], [-55, 15], [-60, 6.5], [-64, 12], [-66, 17], [-71, 16],
  [-72, -2], [-71, -24], [-68, -38], [-62, -45], [-52, -46.5],
];
function ramusGeometry(side) {
  const shape = new THREE.Shape(RAMUS.map(([z, y]) => new THREE.Vector2(z, y)));
  const depth = 6;
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 2.2, bevelSize: 2.0, bevelSegments: 4, curveSegments: 6 });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getX(i), y = p.getY(i), t = p.getZ(i) - depth / 2;
    const flare = lerp(36, 46.5, smooth(-48, -68, z)) + 1.5 * smooth(-40, 10, y);
    p.setXYZ(i, side * (flare + t), y, z);
  }
  g.computeVertexNormals();
  return g;
}

// 頭の骨の、関節のくぼみのまわり（断面の形を横に厚くした物）
function fossaGeometry(side) {
  let poly = temporalPoly();
  poly = clipHalf(poly, (x, y) => 11 - y);
  poly = clipHalf(poly, (x, y) => x + 9);
  poly = clipHalf(poly, (x, y) => 15 - x);
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = 14;
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 2.5, bevelSize: 2.0, bevelSegments: 4, curveSegments: 1 });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const xs = p.getX(i), ys = p.getY(i), t = p.getZ(i) - depth / 2;
    p.setXYZ(i, side * (CONDYLE_X + t), CONDYLE_Y + (ys - P0.y), CONDYLE_Z + (xs - P0.x));
  }
  g.computeVertexNormals();
  return g;
}

// ふくらんだ板（筋肉）。A(u) と B(u) の間を張り、hint の向きへふくらませる
const NU = 14, NV = 12;
function pillow(A, B, hint, thick) {
  const pos = new Float32Array((NU + 1) * (NV + 1) * 2 * 3);
  const P = (u, v) => { const a = A(u), b = B(u); return [lerp(a[0], b[0], v), lerp(a[1], b[1], v), lerp(a[2], b[2], v)]; };
  let k = 0;
  for (const face of [1, -0.35]) {
    for (let i = 0; i <= NU; i++) {
      for (let j = 0; j <= NV; j++) {
        const u = i / NU, v = j / NV;
        const p = P(u, v);
        const du = P(Math.min(1, u + 0.01), v).map((x, c) => x - P(Math.max(0, u - 0.01), v)[c]);
        const dv = P(u, Math.min(1, v + 0.01)).map((x, c) => x - P(u, Math.max(0, v - 0.01))[c]);
        let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
        const l = Math.hypot(...n) || 1;
        n = n.map((x) => x / l);
        if (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0) n = n.map((x) => -x);
        const bump = Math.sin(Math.PI * u) ** 0.6 * Math.sin(Math.PI * v) ** 0.6 * thick * face;
        pos[k++] = p[0] + n[0] * bump; pos[k++] = p[1] + n[1] * bump; pos[k++] = p[2] + n[2] * bump;
      }
    }
  }
  return pos;
}
function pillowIndex() {
  const idx = [];
  const W = NV + 1, half = (NU + 1) * W;
  for (let i = 0; i < NU; i++) {
    for (let j = 0; j < NV; j++) {
      const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, c, b, b, c, d);
      idx.push(half + a, half + b, half + c, half + b, half + d, half + c);
    }
  }
  return idx;
}
const line = (p, q) => (u) => [lerp(p[0], q[0], u), lerp(p[1], q[1], u), lerp(p[2], q[2], u)];
const curve3 = (pts) => {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return (u) => { const v = c.getPoint(u); return [v.x, v.y, v.z]; };
};

// 筋肉：fixed = 頭の骨につく側（動かない）、moving = 下あごにつく側（口を閉じた時の位置）
const MUSCLES = [
  { key: 'masseter', fixed: [[41, 15, -30], [49, 17.5, -55]], moving: [[40, -40, -50], [46, -40, -68]], hint: [1, 0, 0], thick: 6 },
  { key: 'temporalis', fixedCurve: [[44, 30, -28], [49, 43, -45], [49, 42, -70], [45, 30, -82]], moving: [[45, 13, -50], [46, 11, -54]], hint: [1, 0, 0], thick: 3 },
  { key: 'medialPt', fixed: [[24, 12, -46], [26, 4, -52]], moving: [[40, -36, -56], [42, -36, -66]], hint: [-1, 0, 0], thick: 4.5 },
  { key: 'lateralPt', fixed: [[25, 18, -46], [25, 11, -47]], moving: [[45, 18.5, -64], [45, 13.5, -65]], hint: [0, -1, 0], thick: 3.5 },
];

export function buildJaw3D({ layout, teeth, lowerJaw, fixedGroup, upperJaw }) {
  // 板を横向きにした形は面の向きが左右で逆になるので、両面を描く
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc4, roughness: 0.85, side: THREE.DoubleSide });
  const skullMat = new THREE.MeshStandardMaterial({ color: 0xd9ccb2, roughness: 0.9, side: THREE.DoubleSide });
  const muscleMat = () => new THREE.MeshPhysicalMaterial({ color: 0xb8433f, roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xff9a8a), transparent: true, opacity: 0.92 });
  const parts = { bone: [], skull: [], muscles: [], condyles: [], splint: null };

  const body = new THREE.Mesh(geoOf(mandibleBodyMesh(layout, teeth)), boneMat);
  body.userData.jawPart = 'mandible';
  lowerJaw.add(body);
  parts.bone.push(body);
  for (const side of [1, -1]) {
    const r = new THREE.Mesh(ramusGeometry(side), boneMat);
    r.userData.jawPart = 'mandible';
    lowerJaw.add(r);
    parts.bone.push(r);
    const c = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), boneMat);
    c.scale.set(9.5, 4.2, 4.8);
    c.position.set(side * CONDYLE_X, CONDYLE_Y, CONDYLE_Z);
    c.rotation.y = side * 0.25;
    c.userData.jawPart = 'condyle';
    c.userData.side = side;
    lowerJaw.add(c);
    parts.bone.push(c);
    parts.condyles.push(c);
    const f = new THREE.Mesh(fossaGeometry(side), skullMat);
    f.userData.jawPart = 'fossa';
    fixedGroup.add(f);
    parts.skull.push(f);
    const arch = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[40, 15, -16], [46, 19, -36], [49, 21, -54], [50, 24, -62]].map(([x, y, z]) => new THREE.Vector3(side * x, y, z))), 40, 3, 12, false),
      skullMat,
    );
    arch.scale.set(1, 1, 1);
    arch.userData.jawPart = 'zygoma';
    fixedGroup.add(arch);
    parts.skull.push(arch);
  }

  const idx = pillowIndex();
  for (const side of [1, -1]) {
    for (const M of MUSCLES) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((NU + 1) * (NV + 1) * 6), 3));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, muscleMat());
      mesh.material.side = THREE.DoubleSide;
      mesh.userData.jawPart = M.key;
      fixedGroup.add(mesh);
      parts.muscles.push({ mesh, M, side });
    }
  }

  const sp = new THREE.Mesh(
    geoOf(splintMesh(layout, teeth)),
    new THREE.MeshPhysicalMaterial({ color: 0xbfe3ff, roughness: 0.15, transparent: true, opacity: 0.5, depthWrite: false, clearcoat: 1 }),
  );
  sp.userData.jawPart = 'splint';
  sp.visible = false;
  upperJaw.add(sp);
  parts.splint = sp;

  const tmp = new THREE.Vector3();
  function updateMuscles() {
    lowerJaw.updateWorldMatrix(true, false);
    const inv = new THREE.Matrix4().copy(fixedGroup.matrixWorld).invert();
    const toFixed = (p) => tmp.set(...p).applyMatrix4(lowerJaw.matrixWorld).applyMatrix4(inv).toArray();
    for (const { mesh, M, side } of parts.muscles) {
      const sx = (p) => [p[0] * side, p[1], p[2]];
      const A = M.fixedCurve ? curve3(M.fixedCurve.map(sx)) : line(sx(M.fixed[0]), sx(M.fixed[1]));
      const B = line(toFixed(sx(M.moving[0])), toFixed(sx(M.moving[1])));
      const hint = [M.hint[0] * side, M.hint[1], M.hint[2]];
      mesh.geometry.attributes.position.array.set(pillow(A, B, hint, M.thick));
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingSphere();
    }
  }
  updateMuscles();
  return { parts, updateMuscles };
}
