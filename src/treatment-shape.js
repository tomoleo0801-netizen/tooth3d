// 治療（歯科医のオペ）の流れを1手順ずつ見せる板の絵（プレート）。three.js を使わない。
// 単位 mm。x 右、y 上。歯の首（歯冠と根のさかい目）が y = 0。
// 形式は CLAUDE.md の「板の絵（プレート）の形式」と同じ。
// 文は「一般的な流れの例」。回数・期間・成功率などの数字は書かない。
import { sectionModel, insetControl, clipHalf, chaikin, ccw } from './section-shape.js';
import { LAYERS, CARIES } from './data.js';

// ---------- 色と見え方 ----------
const COLOR = {
  gum: 0xd26b79, bone: 0xdccaa9, pdl: 0xa94c5c, cementum: 0xd8bd84, enamel: 0xf8f4ec, dentin: 0xf0d9a6, pulp: 0xe0707f,
  hole: 0x2a1d1d, lesionBrown: 0x8a5a2b, lesionDark: 0x3b2a1e,
  filling: 0xe9f0f7, bond: 0x9fd3e6, light: 0x8ab8ff, numb: 0x8fc6ff,
  rootFill: 0xe07b3a, medicine: 0xbfe3d0, temp: 0xc9c3b6, core: 0xb7c2cc, crown: 0xfbf8f1,
  clot: 0x7a1f2b, gauze: 0xf6f6f1, newBone: 0xeadfc6,
  canalBand: 0x3a2a24, nerve: 0xf2cf3f, rootPiece: 0xe8cf9a,
  implant: 0xa9b3bd, abutment: 0xc4ccd4,
  needle: 0x9aa3ad, tool: 0x8c96a0, drill: 0xa8b0b8, lightTool: 0x5a6470,
  cut: 0xd23a3a, thread: 0x2b2b6a,
};
const LOOK = { gum: 'soft', bone: 'bone', pdl: 'soft', cementum: 'plain', enamel: 'enamel', dentin: 'plain', pulp: 'soft' };

// 層の厚み（mm）。前に見せたい物ほど大きい。1枚の絵の中で同じ値を使わない。
const D = {
  gum: 6.0, bone: 6.4, canalBand: 6.6, newBone: 6.7, pdl: 6.8, boneCut: 6.9, drillHole: 6.9, socket: 6.95, clot: 7.0,
  cementum: 7.2, enamel: 7.3, dentin: 7.7, pulp: 8.1,
  cementum3: 7.22, enamel3: 7.32, dentin3: 7.72, pulp3: 8.12,
  implant: 8.0, abutment: 8.05, canalEmpty: 8.15, lesion: 8.2, rootFillL: 8.25, rootFillR: 8.26,
  crownPiece: 8.3, rootPiece: 8.32, bond: 8.35, chamberHole: 8.38, cavity: 8.4, access: 8.4,
  excess: 8.45, medicine: 8.45, filling: 8.5, coreChamber: 8.52, coreAccess: 8.55, temp: 8.6, gumHeal: 8.6,
  crown: 8.8, gauze: 8.9, light: 9.0, numb: 9.4,
};
const TUBE_Z = 5.2; // 器具は一番前の板（numb 9.4 → 前の面 4.7）より手前
const MARK_Z = 5.4;

// ---------- 2D の小さな道具 ----------
// 続けて同じ点が並ぶのを除き、反時計回りにそろえる
function clean(poly) {
  const out = [];
  for (const p of poly) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push([p[0], p[1]]);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-6) out.pop();
  return ccw(out);
}
// 凸の形 convex で切り取る（中に残る所だけ）
export function clipConvex(poly, convex) {
  const c = ccw(convex);
  let p = poly;
  for (let i = 0; i < c.length && p.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    p = clipHalf(p, (x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
  }
  return clean(p);
}
const move = (poly, dx, dy) => poly.map(([x, y]) => [x + dx, y + dy]);
const ellipse = (cx, cy, rx, ry, n = 32) =>
  Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((2 * Math.PI * i) / n), cy + ry * Math.sin((2 * Math.PI * i) / n)]);
// その x での形の一番上の y
function topAt(poly, x) {
  let y = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) y = Math.max(y, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
  }
  return y;
}
// 線のまわりに幅 w の帯をつくる
function band(pts, w) {
  const lo = [], hi = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty);
    tx /= l; ty /= l;
    lo.push([p[0] + ty * w, p[1] - tx * w]);
    hi.push([p[0] - ty * w, p[1] + tx * w]);
  });
  return clean([...lo, ...hi.reverse()]);
}

// ---------- 層・管・線を作る ----------
function lay(key, name, text, poly, depth, color, look, extra = {}) {
  return { key, name, text, poly: clean(poly), depth, z: 0, color, look, opacity: 1, label: true, ...extra };
}
const tissue = (key, poly, extra = {}) =>
  lay(extra.key || key, extra.name || LAYERS[key].name, extra.text || LAYERS[key].text, poly, extra.depth ?? D[key], COLOR[key], LOOK[key], extra);
const tube = (key, name, text, pts, r, color, z = TUBE_Z) => ({ key, name, text, pts, z, r, color });
const mark = (pts, color, dashed = false) => ({ pts, z: MARK_Z, color, dashed });

const lesionLayer = (m) => {
  const c = CARIES.find((k) => k.key === m.stage);
  return lay('lesion', c.name, c.text, m.lesion, D.lesion,
    m.lesionColor === 'dark' ? COLOR.lesionDark : COLOR.lesionBrown, 'plain');
};

// 歯の断面（大臼歯）の土台の層。omit: 入れない層の key
function molarLayers(m, { omit = [], polys = {} } = {}) {
  const P = { ...m.polys, ...polys };
  const out = [];
  for (const k of ['gum', 'bone', 'pdl', 'cementum', 'enamel', 'dentin', 'pulp']) if (!omit.includes(k)) out.push(tissue(k, P[k]));
  return out;
}

// 麻酔（針と、効く範囲）
function anesthesia(tip, from, numbC, numbR = [6, 5]) {
  return {
    layers: [lay('numb', '麻酔が効く範囲', 'まわりの神経に麻酔の薬がしみこみ、しばらくのあいだ感覚がにぶくなる。',
      ellipse(numbC[0], numbC[1], numbR[0], numbR[1]), D.numb, COLOR.numb, 'plain', { opacity: 0.25 })],
    tubes: [tube('needle', '注射の針', '細い針で、歯ぐきに麻酔の薬を入れる。', [from, [(from[0] + tip[0]) / 2, (from[1] + tip[1]) / 2], tip], 0.18, COLOR.needle)],
  };
}

// ================= 場面：大臼歯の断面（詰め物・根の治療・抜歯） =================
const M = {
  none: sectionModel('molar'),
  C2: sectionModel('molar', 'C2'),
  C3: sectionModel('molar', 'C3'),
  C4: sectionModel('molar', 'C4'),
};
const OUTER = M.none.outer;
const X0 = Math.min(...OUTER.map((p) => p[0])), X1 = Math.max(...OUTER.map((p) => p[0]));
const Y_F = M.none.levels.yF;

// むし歯を削った穴：歯の上の面から、神経の角（髄角）をよけた丸い底まで
const CAVITY = clipConvex(OUTER, [
  [1.6, 12], [-1.6, 12], [-1.6, 4.1], [-1.38, 3.55], [-0.9, 3.2], [0, 3.1], [0.9, 3.2], [1.38, 3.55], [1.6, 4.1],
]);
const CAVITY_INNER = clean(insetControl(CAVITY, () => 0.22));
const EXCESS = clipHalf(ellipse(0, Y_F + 0.55, 2.0, 0.75), (x, y) => y - (Y_F - 0.1));

// 根の治療：歯髄の部屋まであけた穴、空になった歯髄、根の詰め物、土台
const ACCESS = clipConvex(OUTER, [[2.4, 12], [-2.4, 12], [-2.4, 2.0], [2.4, 2.0]]);
const PULP = M.none.polys.pulp;
const ROOT_FLOOR = -2.0;
const ROOT_FILL_L = clean(clipHalf(clipHalf(PULP, (x) => -x), (x, y) => ROOT_FLOOR - y));
const ROOT_FILL_R = clean(clipHalf(clipHalf(PULP, (x) => x), (x, y) => ROOT_FLOOR - y));
const CHAMBER = clean(clipHalf(PULP, (x, y) => y - ROOT_FLOOR));
const SEAL_Y = Y_F - 1.4;
// かぶせ物のために削って整えた形（上を低く、横を少し細く）
const PREP = [[-13.85, -30], [13.07, -30], [3.3, 4.4], [-3.3, 4.4]];
const CROWN = clean(clipHalf(insetControl(OUTER, () => -0.15), (x, y) => y + 0.05));

const fileTubes = () => [
  tube('fileL', 'ファイル（根の中をきれいにする器具）', '細いやすりのような器具。根の形に合わせて中を削り、きれいにする。',
    [[-1.0, 12], [-1.5, 5], [-2.2, 1.0], [-2.72, -2], [-3.2, -8], [-3.3, -11.6]], 0.16, COLOR.tool),
  tube('fileR', 'ファイル（根の中をきれいにする器具）', '細いやすりのような器具。根の形に合わせて中を削り、きれいにする。',
    [[1.0, 12], [1.5, 5], [2.1, 1.0], [2.67, -2], [3.2, -8], [3.35, -11.3]], 0.16, COLOR.tool),
];
const drillTube = (x, yTop, yTip, name = '削る器具の先', text = '水をかけながら、速く回る先で歯を削る。') =>
  tube('drill', name, text, [[x, yTop], [x, yTip]], 0.45, COLOR.drill);

const accessHole = (poly = ACCESS) => lay('access', 'あけた穴', '歯の上から、歯髄の部屋まであけた入口。', poly, D.access, COLOR.hole, 'hole');
const rootFills = () => [
  lay('rootFillL', '根の詰め物', '根の先まですき間なく詰めて、細菌が入りこむ場所をなくす。', ROOT_FILL_L, D.rootFillL, COLOR.rootFill, 'plain'),
  lay('rootFillR', '根の詰め物', '根の先まですき間なく詰めて、細菌が入りこむ場所をなくす。', ROOT_FILL_R, D.rootFillR, COLOR.rootFill, 'plain', { label: false }),
];
function prepared() {
  const P = M.none.polys;
  return molarLayers(M.none, {
    omit: ['pulp'],
    polys: { enamel: clipConvex(P.enamel, PREP), dentin: clipConvex(P.dentin, PREP) },
  });
}
const cores = () => [
  lay('coreChamber', '土台（コア）', 'かぶせ物を支える芯。', clipConvex(CHAMBER, PREP), D.coreChamber, COLOR.core, 'plain', { label: false }),
  lay('coreAccess', '土台（コア）', 'かぶせ物を支える芯。歯の中の空いた所を埋めて作る。', clipConvex(ACCESS, PREP), D.coreAccess, COLOR.core, 'plain'),
];

// 抜歯：抜いたあとの穴、持ち上げた歯
const SOCKET = clean(clipHalf(insetControl(OUTER, () => -0.45), (x, y) => -0.9 - y));
const LIFT = 13;
const socketHole = () => lay('socket', '抜いた穴', '歯の根が入っていた骨の穴。', SOCKET, D.socket, COLOR.hole, 'hole');

const molarNumb = () => anesthesia([X1 + 1.7, -1.3], [X1 + 6.5, 8], [X1 + 0.5, -4]);

function fillingSteps() {
  return [
    () => ({ layers: [...molarLayers(M.C2), lesionLayer(M.C2)] }),
    () => { const a = molarNumb(); return { layers: [...molarLayers(M.C2), lesionLayer(M.C2), ...a.layers], tubes: a.tubes }; },
    () => ({
      layers: [...molarLayers(M.none), lay('cavity', '削った穴', 'むし歯を取りのぞいたあとの穴。', CAVITY, D.cavity, COLOR.hole, 'hole')],
      tubes: [drillTube(0.6, 14, Y_F + 0.4)],
    }),
    () => ({
      layers: [
        ...molarLayers(M.none),
        lay('bond', '接着の下地', '樹脂と歯をしっかりくっつけるために塗る、薄い層。', CAVITY, D.bond, COLOR.bond, 'plain'),
        lay('cavity', '削った穴', 'むし歯を取りのぞいたあとの穴。', CAVITY_INNER, D.cavity, COLOR.hole, 'hole'),
      ],
    }),
    () => ({
      layers: [
        ...molarLayers(M.none),
        lay('filling', 'コンポジットレジン（白い樹脂）', '歯に近い色の樹脂。やわらかいうちに詰め、光を当てると固まる。', CAVITY, D.filling, COLOR.filling, 'enamel'),
        lay('excess', 'コンポジットレジン（白い樹脂）', '少し多めに詰めた所。あとで削って形を整える。', EXCESS, D.excess, COLOR.filling, 'enamel', { label: false }),
        lay('light', '青い光', '樹脂を固めるための光。', [[-1.6, 15], [1.6, 15], [3.4, Y_F + 1.6], [-3.4, Y_F + 1.6]], D.light, COLOR.light, 'plain', { opacity: 0.3 }),
      ],
      tubes: [tube('lightTool', 'ライト（光を当てる器具）', '先から青い光を出して、樹脂を固める。', [[0, 15.4], [-0.4, 20]], 1.1, COLOR.lightTool)],
    }),
    () => ({
      layers: [
        ...molarLayers(M.none),
        lay('filling', 'コンポジットレジン（白い樹脂）', '歯に近い色の樹脂。形を整えてみがき、仕上げた所。', CAVITY, D.filling, COLOR.filling, 'enamel'),
      ],
    }),
  ];
}

function rootcanalSteps() {
  return [
    () => ({ layers: [...molarLayers(M.C3), lesionLayer(M.C3)] }),
    () => ({ layers: [...molarLayers(M.none), accessHole()], tubes: [drillTube(0.8, 14, Y_F + 0.2)] }),
    () => ({
      layers: [
        ...molarLayers(M.none, { omit: ['pulp'] }),
        lay('canalEmpty', '空になった根管', '歯髄（神経と血管）を取ったあとの、根の中の通り道。', PULP, D.canalEmpty, COLOR.hole, 'hole'),
        accessHole(),
      ],
      tubes: fileTubes(),
    }),
    () => ({
      layers: [
        ...molarLayers(M.none, { omit: ['pulp'] }),
        accessHole(clean(clipHalf(ACCESS, (x, y) => SEAL_Y - y))),
        lay('medicine', '消毒の薬', '根の中の細菌を減らすために入れておく薬。', PULP, D.medicine, COLOR.medicine, 'plain'),
        lay('temp', '仮のふた', '次の治療まで、中に細菌や汚れが入らないようにするふた。', clean(clipHalf(ACCESS, (x, y) => y - SEAL_Y)), D.temp, COLOR.temp, 'plain'),
      ],
    }),
    () => ({
      layers: [
        ...molarLayers(M.none, { omit: ['pulp'] }),
        ...rootFills(),
        lay('chamberHole', '土台を作る所', '次に土台（コア）を作るため、空けてある所。', CHAMBER, D.chamberHole, COLOR.hole, 'hole', { label: false }),
        accessHole(),
      ],
    }),
    () => ({ layers: [...prepared(), ...rootFills(), ...cores()] }),
    () => ({
      layers: [
        ...prepared(), ...rootFills(), ...cores(),
        lay('crown', 'かぶせ物（クラウン）', '削って整えた歯を、上からすっぽりおおう。材料は医院や歯の状態によって違います。', CROWN, D.crown, COLOR.crown, 'enamel', { opacity: 0.85 }),
      ],
    }),
  ];
}

function extractionSteps() {
  const m = M.C4;
  const toothKeys = ['cementum', 'enamel', 'dentin', 'pulp'];
  const lifted = () => [
    ...toothKeys.map((k) => tissue(k, move(m.polys[k], 0, LIFT))),
    { ...lesionLayer(m), poly: clean(move(m.lesion, 0, LIFT)) },
  ];
  const grip = LIFT + 2; // 持ち上げた歯の首のあたり（y = LIFT）より少し上
  const HEAL = chaikin([[X0 - 1.6, -3.6], [X1 + 1.6, -3.6], [X1 + 1.4, -0.7], [0, 0.3], [X0 - 1.4, -0.7]], 2);
  return [
    () => ({ layers: [...molarLayers(m), lesionLayer(m)] }),
    () => { const a = molarNumb(); return { layers: [...molarLayers(m), lesionLayer(m), ...a.layers], tubes: a.tubes }; },
    () => ({
      layers: [...molarLayers(m), lesionLayer(m)],
      tubes: [tube('elevator', 'ヘーベル（歯をゆるめる器具）', '歯と骨のすき間に入れ、てこのように動かして歯をゆるめる。',
        [[X1 + 5, 10], [X1 + 1.4, 2], [X1 - 0.3, -3.2]], 0.4, COLOR.tool)],
    }),
    () => ({
      layers: [...molarLayers(m, { omit: ['pdl', ...toothKeys] }), socketHole(), ...lifted()],
      tubes: [
        tube('forcepsL', '鉗子（歯をつかむ器具）', '歯をしっかりつかんで、骨から抜き出す器具。', [[-2.6, LIFT + 9], [-4.4, LIFT + 5], [-5.4, grip], [-5.2, LIFT - 1.5]], 0.4, COLOR.tool),
        tube('forcepsR', '鉗子（歯をつかむ器具）', '歯をしっかりつかんで、骨から抜き出す器具。', [[2.6, LIFT + 9], [4.4, LIFT + 5], [5.4, grip], [5.2, LIFT - 1.5]], 0.4, COLOR.tool),
      ],
    }),
    () => ({
      layers: [
        ...molarLayers(m, { omit: ['pdl', ...toothKeys] }),
        lay('clot', '血のかたまり', '穴をふさぎ、治っていくための土台になる。強いうがいなどで取れると、痛みが長引くことがある。', SOCKET, D.clot, COLOR.clot, 'soft'),
        lay('gauze', 'ガーゼ', 'かんで押さえ、血を止める。', chaikin([[-6.6, -1.2], [6.6, -1.2], [6.6, 3.6], [-6.6, 3.6]], 2), D.gauze, COLOR.gauze, 'plain'),
      ],
    }),
    () => ({
      layers: [
        ...molarLayers(m, { omit: ['pdl', ...toothKeys] }),
        lay('newBone', '新しくできた骨', '穴の中に少しずつできてくる骨。もとの高さより少し低くなることがある。', clean(clipHalf(SOCKET, (x, y) => -3.4 - y)), D.newBone, COLOR.newBone, 'bone'),
        lay('gumHeal', '治った歯ぐき', '穴の上をおおった歯ぐき。', HEAL, D.gumHeal, COLOR.gum, 'soft'),
      ],
    }),
  ];
}

// ================= 場面：横向きに埋まった下の親知らず =================
// 前〜後ろの方向で切った図。左に第二大臼歯、右（奥）の骨の中に横向きの第三大臼歯、その下を神経の管が通る。
const W = (() => {
  const s = 0.9, cx = 13.3, cy = -5.5;
  const T = (poly) => poly.map(([x, y]) => [cx - y * s, cy + x * s]); // 90°回して頭を手前（左）へ
  const bone = ccw(chaikin([
    [-13, -24], [31, -24], [31, 6.5], [27, 4.2], [21, 2.0], [14, 1.6], [9, 1.2], [7, -0.2], [5.9, -2.9], [-13, -2.9],
  ]));
  const gumTop = [[26, 6.4], [20, 4.4], [13, 3.8], [8.2, 3.2], [6.6, 1.4], [4.3, -1.0], [-4.4, -1.0], [-5.8, 1.2], [-13.5, -1.0]];
  const gumClosed = ccw(chaikin([[-13.5, -22], [31.5, -22], [31.5, 8.6], ...gumTop]));
  const gumOpen = ccw(chaikin([
    [-13.5, -22], [31.5, -22], [31.5, 8.6], [26, 6.4], [21.5, 4.4], [20.5, -0.6], [8.0, -0.6], [6.6, 1.4], [4.3, -1.0], [-4.4, -1.0], [-5.8, 1.2], [-13.5, -1.0],
  ]));
  const nerve = [[-11, -16.2], [-4, -15.9], [3, -15.6], [9, -14.6], [15, -13.5], [21, -12.9], [26, -11.9], [30, -10.4]];
  const m = M.none;
  const third = {
    outer: clean(T(m.outer)),
    cementum: clean(T(m.polys.cementum)),
    enamel: clean(T(m.polys.enamel)),
    dentin: clean(T(m.polys.dentin)),
    pulp: clean(T(m.polys.pulp)),
  };
  const socket = clean(T(insetControl(m.outer, () => -0.45)));
  const boneCut = clipConvex(bone, [[6.4, -3.0], [15.0, -3.0], [15.0, 9], [6.4, 9]]);
  const cutX = cx;
  const crownPiece = clean(clipHalf(third.outer, (x) => cutX - 0.2 - x));
  const rootPiece = clean(clipHalf(third.outer, (x) => x - (cutX + 0.2)));
  return { s, cx, cy, bone, gumClosed, gumOpen, nerve, third, socket, boneCut, cutX, crownPiece, rootPiece };
})();

function wisdomBase({ gum = 'closed', third = true, socket = null, boneCut = false } = {}) {
  const m = M.none;
  const layers = [
    tissue('gum', gum === 'open' ? W.gumOpen : W.gumClosed, gum === 'open' ? { text: '切って開いた歯ぐき。骨が見えるようにめくってある。' } : {}),
    tissue('bone', W.bone, { name: '下あごの骨' , text: '歯を支えるあごの骨。親知らずはこの中に埋まっている。' }),
    lay('canalBand', '下顎管（神経の通り道）', 'あごの骨の中を通るトンネル。中を神経と血管が通る。', band(W.nerve, 1.15), D.canalBand, COLOR.canalBand, 'hole'),
  ];
  if (boneCut) layers.push(lay('boneCut', '削った骨', '歯の頭を出すために、上をおおう骨を少し削った所。', W.boneCut, D.boneCut, COLOR.hole, 'hole'));
  if (socket === 'hole') layers.push(lay('socket', '抜いたあとの穴', '親知らずが入っていた骨の穴。', W.socket, D.socket, COLOR.hole, 'hole'));
  if (socket === 'clot') layers.push(lay('clot', '血のかたまり', '穴をふさぎ、治っていくための土台になる。', W.socket, D.clot, COLOR.clot, 'soft'));
  // 手前の歯（第二大臼歯）
  layers.push(
    tissue('pdl', m.polys.pdl, { label: false }),
    tissue('cementum', m.polys.cementum, { label: false }),
    tissue('enamel', m.polys.enamel, { name: '第二大臼歯（手前の歯）', text: '親知らずのすぐ手前の歯。横向きの親知らずに押されて、むし歯や痛みが出ることがある。' }),
    tissue('dentin', m.polys.dentin, { label: false }),
    tissue('pulp', m.polys.pulp, { label: false }),
  );
  if (third) {
    const t = W.third;
    layers.push(
      tissue('cementum', t.cementum, { key: 'cementum3', depth: D.cementum3, label: false }),
      tissue('enamel', t.enamel, { key: 'enamel3', depth: D.enamel3, name: '親知らず（第三大臼歯）', text: '一番奥の歯。骨の中で横向きに埋まったまま、生えてこないことがある。' }),
      tissue('dentin', t.dentin, { key: 'dentin3', depth: D.dentin3, label: false }),
      tissue('pulp', t.pulp, { key: 'pulp3', depth: D.pulp3, label: false }),
    );
  }
  return layers;
}
const nerveTube = () => tube('nerve', '下歯槽神経', '下の歯や下くちびる、あごの皮ふの感覚を伝える神経。親知らずの根が近い時は、まれに抜いたあと下くちびるなどのしびれが出ることがある。',
  W.nerve, 0.55, COLOR.nerve, 3.5);
function incision() {
  const pts = [];
  for (let x = 6.4; x <= 21.01; x += 0.9) pts.push([x, topAt(W.gumClosed, x) + 0.15]);
  return pts;
}
function stitches() {
  return [8.5, 11.5, 14.5, 17.5].map((x) => { const y = topAt(W.gumClosed, x); return mark([[x - 0.5, y - 1.0], [x + 0.5, y + 1.0]], COLOR.thread); });
}

function wisdomSteps() {
  const nv = () => nerveTube();
  return [
    () => ({ layers: wisdomBase(), tubes: [nv()] }),
    () => { const a = anesthesia([15, 2.6], [19.5, 13], [14, -1], [7, 5]); return { layers: [...wisdomBase(), ...a.layers], tubes: [nv(), ...a.tubes] }; },
    () => ({ layers: wisdomBase({ gum: 'open' }), tubes: [nv()], marks: [mark(incision(), COLOR.cut, true)] }),
    () => ({ layers: wisdomBase({ gum: 'open', boneCut: true }), tubes: [nv(), drillTube(10.2, 12, 1.4)] }),
    () => ({
      layers: wisdomBase({ gum: 'open', boneCut: true }),
      tubes: [nv(), drillTube(W.cutX, 12, W.cy + 5.6)],
      marks: [mark([[W.cutX, W.cy - 5.6], [W.cutX, W.cy + 5.6]], COLOR.cut)],
    }),
    () => ({
      layers: [
        ...wisdomBase({ gum: 'open', third: false, socket: 'hole', boneCut: true }),
        lay('crownPiece', '切り分けた歯の頭', '先に取り出した、親知らずの頭の部分。', move(W.crownPiece, -1.0, 12.5), D.crownPiece, COLOR.enamel, 'enamel'),
        lay('rootPiece', '残った根', '頭を取ったあとに取り出した根の部分。', move(W.rootPiece, 2.5, 14.5), D.rootPiece, COLOR.rootPiece, 'plain'),
      ],
      tubes: [nv()],
    }),
    () => ({
      layers: wisdomBase({ third: false, socket: 'clot', boneCut: false }),
      tubes: [nv()],
      marks: stitches(),
    }),
  ];
}

// ================= 場面：インプラント =================
const I = (() => {
  const bone = ccw(chaikin([[-11, -20], [11, -20], [11, -6], [8, -3.6], [4, -2.6], [0, -2.4], [-4, -2.6], [-8, -3.6], [-11, -6]], 3));
  const gumClosed = ccw(chaikin([[-12, -14], [12, -14], [12, -3], [8, -0.7], [4.5, 0.05], [0, 0.1], [-4.5, 0.05], [-8, -0.7], [-12, -3]], 3));
  const gumOpen = ccw(chaikin([[-12, -14], [12, -14], [12, -3], [8, -1.0], [3.4, -0.4], [3.0, -3.8], [-3.0, -3.8], [-3.4, -0.4], [-8, -1.0], [-12, -3]], 2));
  const top = -2.95, bottom = -13;
  const right = [];
  for (let y = top, k = 0; y > bottom + 1.2; y -= 0.55, k++) right.push([k % 2 ? 1.6 : 1.95, y]);
  right.push([1.4, bottom + 0.6], [0.8, bottom]);
  const fixture = ccw([...right, ...right.slice().reverse().map(([x, y]) => [-x, y])]);
  const hole = clipConvex(bone, [[-1.6, -12.6], [1.6, -12.6], [1.6, 4], [-1.6, 4]]);
  const abutment = ccw([[1.6, top], [1.6, -1.6], [1.9, -0.9], [1.5, 3.8], [-1.5, 3.8], [-1.9, -0.9], [-1.6, -1.6], [-1.6, top]]);
  const gumMax = Math.max(...gumClosed.map((p) => p[1]));
  const crown = move(CROWN.map(([x, y]) => [x * 0.95, y]), 0, gumMax + 0.15);
  return { bone, gumClosed, gumOpen, fixture, hole, abutment, crown, top };
})();

function implantSteps() {
  const base = (open) => [
    tissue('gum', open ? I.gumOpen : I.gumClosed, open ? { text: '切って開いた歯ぐき。骨が見えるようにめくってある。' } : {}),
    tissue('bone', I.bone),
  ];
  const fixture = () => lay('implant', 'インプラント体', 'あごの骨に入れる、ねじの形の人工の根。チタンなどの金属で作られることが多い。', I.fixture, D.implant, COLOR.implant, 'metal');
  const cutLine = () => [mark([[-3.3, 0.2], [-3.1, -3.4]], COLOR.cut, true), mark([[3.3, 0.2], [3.1, -3.4]], COLOR.cut, true)];
  return [
    () => ({ layers: base(false) }),
    () => ({ layers: base(true), marks: cutLine() }),
    () => ({
      layers: [...base(true), lay('drillHole', '骨にあけた穴', 'インプラント体を入れるために、ドリルで骨にあけた穴。', I.hole, D.drillHole, COLOR.hole, 'hole')],
      tubes: [drillTube(0, 14, -9, 'ドリル', '骨に穴をあける器具。細いものから順に太さを変えていく。')],
    }),
    () => ({ layers: [...base(true), fixture()] }),
    () => ({ layers: [...base(false), fixture()], marks: [-1.6, 0, 1.6].map((x) => mark([[x - 0.5, topAt(I.gumClosed, x) - 1.0], [x + 0.5, topAt(I.gumClosed, x) + 1.0]], COLOR.thread)) }),
    () => ({
      layers: [...base(false), fixture(), lay('abutment', '土台（アバットメント）', 'インプラント体とかぶせ物をつなぐ部品。', I.abutment, D.abutment, COLOR.abutment, 'metal')],
    }),
    () => ({
      layers: [
        ...base(false), fixture(),
        lay('abutment', '土台（アバットメント）', 'インプラント体とかぶせ物をつなぐ部品。', I.abutment, D.abutment, COLOR.abutment, 'metal'),
        lay('crown', 'かぶせ物（上部構造）', '土台の上につける人工の歯。材料やとめ方は医院によって違います。', I.crown, D.crown, COLOR.crown, 'enamel', { opacity: 0.85 }),
      ],
    }),
  ];
}

// ================= 治療の一覧 =================
export const PROCEDURES = [
  {
    key: 'filling', name: 'むし歯を削って詰める', short: '詰め物', scene: 'molar-section',
    steps: [
      { title: '治療の前', text: '下の奥歯（大臼歯）に、象牙質まで進んだむし歯（C2）がある例。冷たい物や甘い物がしみることがある。' },
      { title: '麻酔', text: '歯ぐきに麻酔の注射をして、削る時の痛みをおさえる。むし歯が浅い時は、麻酔をしないこともある。' },
      { title: 'むし歯を削り取る', text: 'むし歯になった所を、削る器具で取りのぞく。むし歯を染める薬で、取り残しが無いか確かめることもある。' },
      { title: '接着の下準備', text: '削った面に、樹脂がくっつきやすくなる薬（接着剤など）を塗る。使う薬と手順は医院によって違います。' },
      { title: '白い樹脂を詰めて光で固める', text: '白い樹脂（コンポジットレジン）を穴に詰め、青い光を当てて固める。少しずつ詰めては固めることが多い。' },
      { title: '形を整えて完成', text: 'はみ出した所を削り、かみ合わせを確かめながら形を整えて、みがいて仕上げる。' },
    ],
    build: fillingSteps,
  },
  {
    key: 'rootcanal', name: '根の治療（根管治療）', short: '根管治療', scene: 'molar-section',
    steps: [
      { title: '治療の前', text: 'むし歯が歯髄（神経）まで届いた例（C3）。ズキズキ痛むことが多い。' },
      { title: '歯髄の部屋まで穴をあける', text: '麻酔をしてから、むし歯を取りのぞき、歯の上から歯髄の部屋まで穴をあける。' },
      { title: '神経を取り、根の中をきれいにする', text: '歯髄（神経と血管）を取りのぞく。細いやすりのような器具（ファイル）で根の中の通り道（根管）を削って広げ、洗う。' },
      { title: '消毒', text: '根の中に消毒の薬を入れ、仮のふたをする。中がきれいになるまで、これをくり返すことがある。どのくらい通うかは歯の状態や医院によって違います。' },
      { title: '根の中を詰める', text: 'きれいになった根の中を、すき間ができないように、根の先まで詰め物で埋める。' },
      { title: '土台（コア）を作る', text: '上の部分に土台（コア）を作り、かぶせ物がのるように歯の形を削って整える。土台の材料（樹脂や金属など）は医院や歯の状態によって違います。' },
      { title: 'かぶせ物（クラウン）をつける', text: '歯の形を写し取って作ったかぶせ物（クラウン）を、土台の上につけて完成。' },
    ],
    build: rootcanalSteps,
  },
  {
    key: 'extraction', name: '抜歯（大臼歯）', short: '抜歯', scene: 'molar-section',
    steps: [
      { title: '治療の前', text: 'むし歯で歯の頭が崩れ、根だけが残った大臼歯の例（C4）。残せるかどうかは、歯の状態を見て決める。' },
      { title: '麻酔', text: '歯のまわりの歯ぐきに麻酔をする。押される感じは残ることがあるが、痛みはおさえられる。' },
      { title: '器具で歯をゆるめる', text: '歯と骨のすき間に器具（ヘーベル）を入れ、てこのように動かして、歯を少しずつゆるめる。' },
      { title: '歯を抜く', text: 'ゆるんだ歯を器具（鉗子）でつかんで抜く。骨の中には、根の形の穴が残る。根が分かれていて抜きにくい時は、歯を分けて抜くことがある。' },
      { title: 'ガーゼをかんで血を止める', text: '穴の上にガーゼを置いて、しばらくかんで血を止める。穴の中には血のかたまりができ、これが治るための土台になる。' },
      { title: '骨が埋まってくる', text: '数か月かけて、穴は少しずつ骨で埋まり、上を歯ぐきがおおう。そのあとで、入れ歯・ブリッジ・インプラントなどを考えることがある。' },
    ],
    build: extractionSteps,
  },
  {
    key: 'wisdom', name: '横向きの親知らずの抜歯', short: '親知らず', scene: 'wisdom',
    steps: [
      { title: '治療の前', text: '下の親知らず（第三大臼歯）が、骨の中で横向きに埋まっている例。下には、下くちびるなどの感覚を伝える神経の通り道がある。' },
      { title: '麻酔', text: '親知らずのまわりに麻酔をする。神経との近さは、レントゲンやCTで前もって確かめることが多い。' },
      { title: '歯ぐきを切って開く', text: '親知らずの上の歯ぐきをメスで切り、めくって骨を出す。' },
      { title: '骨を少し削る', text: '歯の頭の上をおおっている骨を少しだけ削り、歯の頭を出す。' },
      { title: '歯の頭を切り分ける', text: '横向きのままでは手前の歯に引っかかって出せないため、歯の頭と根の間を器具で切り分ける。' },
      { title: '頭を取り出し、根を取る', text: '切り分けた頭を先に取り出し、残った根を取り出す。根もさらに分けて取ることがある。' },
      { title: '縫って閉じる', text: '中を洗い、歯ぐきを元に戻して縫う。神経が近い時は、まれに下くちびるなどのしびれが出ることがある。はれや痛みが出ることもある。' },
    ],
    build: wisdomSteps,
  },
  {
    key: 'implant', name: 'インプラント', short: 'インプラント', scene: 'implant',
    steps: [
      { title: '歯が無い所', text: '歯を失ったあとの、歯ぐきと骨の断面の例。骨の量が足りない時は、骨を増やす処置を先にすることがある。' },
      { title: '麻酔をして歯ぐきを開く', text: '麻酔をして、歯ぐきを切って開き、骨を出す。歯ぐきを大きく開かない方法もあり、医院によって違います。' },
      { title: '骨に穴をあける', text: 'ドリルで骨に穴をあける。細いものから順に太さを変えて、インプラント体の形に合わせて広げる。' },
      { title: 'インプラント体を入れる', text: 'ねじの形をしたインプラント体を、骨の穴にねじこむ。' },
      { title: '骨とくっつくのを待つ', text: '歯ぐきを閉じて、インプラント体のまわりに骨がくっつくのを数か月待つ。頭を出したまま待つ方法もあり、医院によって違います。' },
      { title: '土台（アバットメント）をつける', text: '骨とくっついたら、インプラント体に土台（アバットメント）をつけ、歯ぐきの上に出す。' },
      { title: 'かぶせ物をつける', text: '土台の上にかぶせ物をつけて完成。そのあとは、自分の歯と同じように毎日の手入れと歯科医院での点検が大切になる。' },
    ],
    build: implantSteps,
  },
].map(({ build, ...p }) => {
  Object.defineProperty(p, '_build', { value: build, enumerable: false });
  return p;
});

// ---------- プレートを組み立てる ----------
function rawPlate(proc, i) {
  const fns = proc._build();
  if (fns.length !== proc.steps.length) throw new Error(`${proc.key}: 手順の数と絵の数が合わない`);
  const r = fns[i]();
  // 後ろ → 前の順（厚みの小さい順）にそろえる
  const layers = (r.layers || []).slice().sort((a, b) => a.depth - b.depth);
  return { layers, tubes: r.tubes || [], marks: r.marks || [] };
}

function boundsOf(plate) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (x, y, r = 0) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
  for (const l of plate.layers) for (const [x, y] of l.poly) add(x, y);
  for (const t of plate.tubes) for (const [x, y] of t.pts) add(x, y, t.r);
  for (const m of plate.marks) for (const [x, y] of m.pts) add(x, y);
  return { x0, x1, y0, y1 };
}

// 1つの治療の全部の手順で同じ範囲を使う（手順を進めても画面がとばない）
const VIEW = new Map();
function procView(proc) {
  if (VIEW.has(proc.key)) return VIEW.get(proc.key);
  let v = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  proc.steps.forEach((_, i) => {
    const b = boundsOf(rawPlate(proc, i));
    v = { x0: Math.min(v.x0, b.x0), x1: Math.max(v.x1, b.x1), y0: Math.min(v.y0, b.y0), y1: Math.max(v.y1, b.y1) };
  });
  const pad = 1.5;
  v = { x0: Math.floor(v.x0 - pad), x1: Math.ceil(v.x1 + pad), y0: Math.floor(v.y0 - pad), y1: Math.ceil(v.y1 + pad) };
  VIEW.set(proc.key, v);
  return v;
}

export function treatmentPlate(key, stepIndex) {
  const proc = PROCEDURES.find((p) => p.key === key);
  if (!proc) throw new Error('知らない治療: ' + key);
  const i = Math.max(0, Math.min(proc.steps.length - 1, stepIndex | 0));
  const plate = { ...rawPlate(proc, i), view: { ...procView(proc) } };
  // 抜歯の歯は C4（神経がはたらかなくなった歯）なので、「断面」の C4 と同じ色にそろえる
  if (key === 'extraction') plate.layers = plate.layers.map((L) => (L.key === 'pulp' ? { ...L, color: 0x8a5f58 } : L));
  return plate;
}

// テスト用（形の意味の確かめに使う）
export const _shapes = {
  outer: OUTER, pulp: PULP, cavity: CAVITY, lesionC2: M.C2.lesion, lesionC3: M.C3.lesion, access: ACCESS,
  bone: M.none.polys.bone, wisdomBone: W.bone, wisdomThird: W.third.outer, implantBone: I.bone, implantGum: I.gumClosed,
};
