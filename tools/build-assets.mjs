// Converts raw Poly Haven (CC0) downloads into light GLBs. usage: node build-assets.mjs <rawDir> <asset|all>
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { quantize, dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier as MS } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
await MS.ready;
const [, , RAW, which] = process.argv;
const OUT = new URL('../public/assets/', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function read(prim, off) {
  const g = n => prim.getAttribute(n);
  const P = g('POSITION'), N = g('NORMAL'), U = g('TEXCOORD_0'), n = P.getCount();
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), t = [];
  for (let i = 0; i < n; i++) {
    P.getElement(i, t); pos[i * 3] = t[0]; pos[i * 3 + 1] = t[1]; pos[i * 3 + 2] = t[2];
    N.getElement(i, t); nor[i * 3] = t[0]; nor[i * 3 + 1] = t[1]; nor[i * 3 + 2] = t[2];
    U.getElement(i, t); uv[i * 2] = t[0]; uv[i * 2 + 1] = t[1];
  }
  return { pos, nor, uv, idx: Uint32Array.from(prim.getIndices().getArray()) };
}
function compact(m) {
  const map = new Int32Array(m.pos.length / 3).fill(-1); let c = 0;
  const idx = new Uint32Array(m.idx.length);
  m.idx.forEach((v, i) => { if (map[v] < 0) map[v] = c++; idx[i] = map[v]; });
  const r = { pos: new Float32Array(c * 3), nor: new Float32Array(c * 3), uv: new Float32Array(c * 2), idx };
  if (m.col) r.col = new Float32Array(c * 3);
  map.forEach((d, s) => { if (d < 0) return;
    for (const [k, w] of [['pos', 3], ['nor', 3], ['uv', 2], ['col', 3]]) if (m[k]) for (let j = 0; j < w; j++) r[k][d * w + j] = m[k][s * w + j]; });
  return r;
}
function simplify(m, tris, err = 0.05) {
  if (m.idx.length / 3 <= tris) return m;
  const attr = new Float32Array(m.pos.length / 3 * 5), n = m.pos.length / 3;
  for (let i = 0; i < n; i++) { attr.set(m.nor.subarray(i * 3, i * 3 + 3), i * 5); attr[i * 5 + 3] = m.uv[i * 2]; attr[i * 5 + 4] = m.uv[i * 2 + 1]; }
  const [idx] = MS.simplifyWithAttributes(m.idx, m.pos, 3, attr, 5, [.3, .3, .3, .6, .6], null, tris * 3, err, []);
  return compact({ ...m, idx });
}
// keep a random subset of leaves (connected islands), enlarging survivors to preserve cover
function thin(m, keep, grow = 1.22) {
  const n = m.pos.length / 3, par = new Uint32Array(n).map((_, i) => i);
  const find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  // weld by position so uv seams do not split a leaf
  const h = new Map();
  for (let i = 0; i < n; i++) { const k = `${Math.round(m.pos[i*3]*5e4)},${Math.round(m.pos[i*3+1]*5e4)},${Math.round(m.pos[i*3+2]*5e4)}`; const o = h.get(k); if (o === undefined) h.set(k, i); else par[find(i)] = find(o); }
  for (let i = 0; i < m.idx.length; i += 3) { const a = find(m.idx[i]); par[find(m.idx[i + 1])] = a; par[find(m.idx[i + 2])] = a; }
  const isl = new Map();
  for (let i = 0; i < n; i++) { const r = find(i); let e = isl.get(r); if (!e) isl.set(r, e = { c: [0, 0, 0], n: 0, on: rnd() < keep }); e.n++; for (let j = 0; j < 3; j++) e.c[j] += m.pos[i * 3 + j]; }
  const s = Math.max(1, Math.pow(keep, -0.5) * grow), pos = m.pos.slice(), out = [];
  for (let i = 0; i < n; i++) { const e = isl.get(find(i)); if (e.on) for (let j = 0; j < 3; j++) { const c = e.c[j] / e.n; pos[i * 3 + j] = c + (pos[i * 3 + j] - c) * s; } }
  for (let i = 0; i < m.idx.length; i += 3) if (isl.get(find(m.idx[i])).on) out.push(m.idx[i], m.idx[i + 1], m.idx[i + 2]);
  console.log('   islands', isl.size, 'tris/island', (m.idx.length / 3 / isl.size).toFixed(1));
  return compact({ ...m, pos, idx: Uint32Array.from(out) });
}
// soft crown shading: bend normals outward and bake depth occlusion
function crown(m, soft = 0.6) {
  const n = m.pos.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
  m.col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const d = [0, 1, 2].map(j => (m.pos[i * 3 + j] - (lo[j] + hi[j]) / 2) / ((hi[j] - lo[j]) / 2));
    const l = Math.hypot(...d) || 1, a = Math.min(1, .32 + .68 * Math.pow(Math.min(1, l), 1.6)) * (0.8 + .2 * Math.max(0, d[1]));
    const q = [0, 1, 2].map(j => m.nor[i * 3 + j] * (1 - soft) + d[j] / l * soft + (j === 1 ? .15 : 0)), ql = Math.hypot(...q) || 1;
    for (let j = 0; j < 3; j++) { m.nor[i * 3 + j] = q[j] / ql; m.col[i * 3 + j] = a; }
  }
  return m;
}
const tex = async (dir, base, alpha, size) => {
  let im = sharp(`${dir}/${base}`).resize(size, size);
  if (alpha) {
    const a = await sharp(`${dir}/${alpha}`).resize(size, size).greyscale().extractChannel(0).raw().toBuffer();
    const { data } = await im.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    // bleed leaf colour into transparent texels so mips do not fringe
    const px = size * size, acc = [0, 0, 0]; let w = 0;
    for (let i = 0; i < px; i++) if (a[i] > 200) { w++; for (let j = 0; j < 3; j++) acc[j] += data[i * 3 + j]; }
    const o = Buffer.alloc(px * 4);
    for (let i = 0; i < px; i++) { const t = a[i] / 255; for (let j = 0; j < 3; j++) o[i * 4 + j] = data[i * 3 + j] * t + (acc[j] / Math.max(1, w)) * (1 - t); o[i * 4 + 3] = a[i]; }
    return sharp(o, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: 88, alphaQuality: 90, exact: true }).toBuffer();
  }
  return im.webp({ quality: 86 }).toBuffer();
};
async function build(name, opt) {
  const dir = `${RAW}/${name}`, src = await io.read(`${dir}/${name}.gltf`), json = JSON.parse(fs.readFileSync(`${dir}/${name}.gltf`));
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), files = fs.readdirSync(dir), mats = {};
  const uri = (m, slot) => { const t = slot(m); return t && json.images[json.textures[t.index].source].uri; };
  for (let i = 0; i < json.materials.length; i++) {
    const m = json.materials[i]; if (opt.skip?.includes(i)) continue;
    const leaf = opt.leaf?.includes(i), size = opt.size || 1024;
    const alpha = leaf && files.find(f => /alpha\.(png|jpg)$/i.test(f));
    const mat = mats[i] = doc.createMaterial(leaf ? 'leaf' : 'solid').setDoubleSided(!!leaf).setRoughnessFactor(leaf ? .75 : 1).setMetallicFactor(0);
    const mk = async (f, a) => doc.createTexture(f).setImage(await tex(dir, f, a, size)).setMimeType('image/webp');
    mat.setBaseColorTexture(await mk(uri(m, x => x.pbrMetallicRoughness.baseColorTexture), alpha));
    const nu = uri(m, x => x.normalTexture); if (nu) mat.setNormalTexture(await mk(nu));
    if (!leaf) { const r = uri(m, x => x.pbrMetallicRoughness.metallicRoughnessTexture); if (r) mat.setMetallicRoughnessTexture(await mk(r)); }
    if (leaf) mat.setAlphaMode('MASK').setAlphaCutoff(.4);
  }
  for (const node of src.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue; const nm = node.getName().replace('_LOD0', '');
    if (opt.only && !opt.only.test(nm)) continue;
    const prims = mesh.listPrimitives(), srcM = src.getRoot().listMaterials();
    for (let l = 0; l < opt.lods.length; l++) {
      const L = opt.lods[l], out = doc.createMesh(`${nm}_L${l}`); let total = 0;
      for (const p of prims) {
        const mi = srcM.indexOf(p.getMaterial()); if (!mats[mi]) continue;
        let m = read(p); const leaf = opt.leaf?.includes(mi);
        if (leaf && L.keep) m = thin(m, L.keep);
        const target = leaf ? L.leaf : L.solid; if (target) m = simplify(m, target, L.err || .05);
        if (opt.crown) { if (leaf) crown(m); else { m.col = new Float32Array(m.pos.length).fill(.85); } }
        total += m.idx.length / 3;
        const A = (a, t) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
        const q = doc.createPrimitive().setMaterial(mats[mi]).setIndices(A(m.pos.length / 3 < 65536 ? Uint16Array.from(m.idx) : m.idx, 'SCALAR')).setAttribute('POSITION', A(m.pos, 'VEC3')).setAttribute('NORMAL', A(m.nor, 'VEC3')).setAttribute('TEXCOORD_0', A(m.uv, 'VEC2'));
        if (m.col) q.setAttribute('COLOR_0', A(m.col, 'VEC3'));
        out.addPrimitive(q);
      }
      scene.addChild(doc.createNode(`${nm}_L${l}`).setMesh(out)); console.log(name, nm, 'L' + l, total | 0, 'tris');
    }
  }
  await doc.transform(dedup(), prune());
  await io.write(`${OUT}${name}.glb`, doc);
  console.log('=>', name, (fs.statSync(`${OUT}${name}.glb`).size / 1e6).toFixed(1), 'MB');
}
const one = (solid) => [{ solid }];
const JOBS = {
  tree_small_02: { leaf: [1], crown: 1, lods: [{ keep: .45, leaf: 95000, solid: 8000, err: .3 }, { keep: .16, leaf: 17000, solid: 1500, err: .5 }] },
  fir_sapling_medium: { leaf: [1], crown: 1, lods: [{ keep: .55, leaf: 62000, solid: 2500, err: .3 }, { keep: .2, leaf: 15000, solid: 500, err: .5 }] },
  island_tree_02: { leaf: [1], crown: 1, lods: [{ keep: .5, leaf: 65000, solid: 9000, err: .3 }, { keep: .18, leaf: 14000, solid: 1800, err: .5 }] },
  fern_02: { leaf: [0], lods: [{}] },
  grass_medium_01: { leaf: [0], only: /mid_a|mid_b|tall_a|tall_b|tall_c|small_a/, lods: [{ leaf: 900, err: .2 }] },
  grass_medium_02: { leaf: [0], only: /_a|_e|_c/, lods: [{ leaf: 700, err: .2 }] },
  dandelion_01: { leaf: [0], only: /_a|_b|_c/, lods: [{ leaf: 2200, err: .3 }] },
  celandine_01: { leaf: [0], only: /_a|_b|_e/, lods: [{}] },
  shrub_02: { leaf: [0], lods: [{}] }, shrub_04: { leaf: [0], lods: [{ leaf: 9000, err: .2 }] },
  rock_moss_set_01: { size: 2048, lods: one(5000) }, rock_moss_set_02: { size: 2048, lods: one(5000) },
  namaqualand_boulder_02: { size: 2048, lods: one(14000) },
  dead_tree_trunk: { size: 2048, lods: one(9000) }, tree_stump_01: { size: 2048, lods: one(9000) },
  street_rat: { lods: one(12000) },
};
for (const k of which === 'all' ? Object.keys(JOBS) : which.split(',')) await build(k, JOBS[k]);
