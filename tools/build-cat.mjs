// Sculpts Mirko as a signed distance field and bakes a skinned, fur-ready mesh -> public/assets/cat.bin
// Space: metres, +Z forward, +Y up, +X = cat's left. Head features are in millimetres around HEAD.
import fs from 'fs';
const { hypot, abs, max, min, exp, sin, cos, sqrt, PI } = Math;
const clamp = (x, a = 0, b = 1) => max(a, min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const v = (a, b, c) => [a, b, c], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => hypot(a[0], a[1], a[2]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
// value noise
const hsh = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let a = x - X, b = y - Y, c = z - Z; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
  let r = 0; for (let i = 0; i < 8; i++) r += hsh(X + (i & 1), Y + (i >> 1 & 1), Z + (i >> 2)) * (i & 1 ? a : 1 - a) * (i >> 1 & 1 ? b : 1 - b) * (i >> 2 ? c : 1 - c); return r; }
const fbm = (p, f) => noise(p[0] * f, p[1] * f, p[2] * f) * .6 + noise(p[0] * f * 2.1 + 9, p[1] * f * 2.1, p[2] * f * 2.1) * .28 + noise(p[0] * f * 4.3, p[1] * f * 4.3 + 5, p[2] * f * 4.3) * .12;

// ---------- skeleton ----------
const B = [], id = {}; const bone = (n, p, par) => { id[n] = B.length; B.push({ name: n, pos: p, parent: par == null ? -1 : id[par] }); };
bone('pelvis', v(0, .205, -.15)); bone('spine1', v(0, .212, -.09), 'pelvis'); bone('spine2', v(0, .212, -.03), 'spine1'); bone('chest', v(0, .21, .04), 'spine2');
bone('neck1', v(0, .222, .105), 'chest'); bone('neck2', v(0, .25, .15), 'neck1'); bone('head', v(0, .28, .19), 'neck2'); bone('jaw', v(0, .271, .213), 'head');
for (const [s, x] of [['L', 1], ['R', -1]]) bone('ear' + s, v(.026 * x, .324, .205), 'head');
const TAIL = []; for (let i = 0; i <= 10; i++) { const t = i / 10; TAIL.push(v(0, .222 - .035 * t - .012 * sin(t * PI), -.2 - .285 * t)); }
for (let i = 0; i < 10; i++) bone('tail' + i, TAIL[i], i ? 'tail' + (i - 1) : 'pelvis');
const J = {};
for (const [s, x] of [['L', 1], ['R', -1]]) {
  J[s] = { sc: v(.026 * x, .222, .082), sh: v(.036 * x, .165, .112), el: v(.040 * x, .128, .066), wr: v(.034 * x, .04, .078), fp: v(.034 * x, .015, .092), hi: v(.030 * x, .2, -.155), kn: v(.044 * x, .128, -.115), ho: v(.036 * x, .07, -.2), hp: v(.036 * x, .016, -.176) };
  const j = J[s]; bone('scap' + s, j.sc, 'chest'); bone('hum' + s, j.sh, 'scap' + s); bone('rad' + s, j.el, 'hum' + s); bone('paw' + s, j.wr, 'rad' + s); bone('fing' + s, j.fp, 'paw' + s);
  bone('fem' + s, j.hi, 'pelvis'); bone('tib' + s, j.kn, 'fem' + s); bone('met' + s, j.ho, 'tib' + s); bone('toe' + s, j.hp, 'met' + s);
}
const HEAD = v(0, .288, .213), H = (x, y, z) => v(HEAD[0] + x / 1000, HEAD[1] + y / 1000, HEAD[2] + z / 1000);

// ---------- primitives ----------
const P = [];
const ell = (c, r, bn, k = .02) => P.push({ c, R: max(...r), k, bn, d: (x, y, z) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], e = (z - c[2]) / r[2], k0 = hypot(a, b, e), k1 = hypot(a / r[0], b / r[1], e / r[2]); return k1 < 1e-9 ? -min(...r) : k0 * (k0 - 1) / k1; } });
const cone = (a, b, r1, r2, bn, k = .012) => { const ba = sub(b, a), L2 = dot(ba, ba); P.push({ c: a, k, bn, d: (x, y, z) => { const p = [x - a[0], y - a[1], z - a[2]], h = clamp(dot(p, ba) / L2); return hypot(p[0] - ba[0] * h, p[1] - ba[1] * h, p[2] - ba[2] * h) - mix(r1, r2, h); } }); };
const S = 'S'; // spine-interpolated weights
ell(v(0, .184, .055), v(.039, .060, .098), S, .03); ell(v(0, .172, .105), v(.030, .042, .042), S, .03);
ell(v(0, .19, -.04), v(.038, .047, .1), S, .04); ell(v(0, .196, -.135), v(.041, .046, .07), S, .04);
ell(v(0, .214, .04), v(.026, .03, .09), S, .03); ell(v(0, .213, -.17), v(.028, .026, .05), S, .03); ell(v(0, .16, -.04), v(.028, .026, .08), S, .04);
cone(v(0, .2, .095), v(0, .262, .172), .038, .030, S, .035); cone(v(0, .18, .125), v(0, .25, .185), .03, .026, S, .03);
for (const s of ['L', 'R']) { const j = J[s], x = s === 'L' ? 1 : -1;
  ell(v(.029 * x, .195, .088), v(.013, .042, .03), 'scap' + s, .025); cone(j.sh, j.el, .0185, .016, 'hum' + s, .022); ell(v(.036 * x, .15, .078), v(.012, .028, .024), 'hum' + s, .02);
  cone(add(j.el, v(0, .002, -.004)), v(.036 * x, .085, .07), .0165, .0115, 'rad' + s, .016); cone(v(.036 * x, .085, .07), j.wr, .0115, .0095, 'rad' + s, .01); cone(j.wr, j.fp, .0100, .0105, 'paw' + s, .008);
  const paw = (c, bn, w) => { ell(v(c[0], .0115, c[2] - .002), v(.0145 * w, .0105, .016), bn, .006);
    for (const [dx, dz] of [[-.0108, .0085], [-.0038, .0142], [.0038, .0142], [.0108, .0085]]) ell(v(c[0] + dx * w, .0086, c[2] + dz), v(.0051, .0076, .0092), bn, .0035); };
  paw(j.fp, 'fing' + s, 1);
  ell(v(.031 * x, .172, -.145), v(.02, .05, .044), 'fem' + s, .03); cone(j.hi, j.kn, .032, .0205, 'fem' + s, .025); cone(j.kn, v(.04 * x, .095, -.165), .021, .0135, 'tib' + s, .018); cone(v(.04 * x, .095, -.165), j.ho, .0135, .0085, 'tib' + s, .012);
  cone(add(j.ho, v(0, .002, -.003)), j.hp, .0092, .0098, 'met' + s, .008); paw(add(j.hp, v(0, 0, .006)), 'toe' + s, .95);
}
for (let i = 0; i < 10; i++) cone(TAIL[i], TAIL[i + 1], mix(.0118, .0062, i / 10), mix(.0118, .0062, (i + 1) / 10), 'tail' + i, i ? .004 : .022);
const NB = P.length; // head prims below
const mm = a => a.map(x => x / 1000);
const HE = (c, r, k = 10, bn = 'head') => ell(H(...c), mm(r), bn, k / 1000), HC = (a, b, r1, r2, k = 8, bn = 'head') => cone(H(...a), H(...b), r1 / 1000, r2 / 1000, bn, k / 1000);
HE([0, 6, -9], [37, 30, 37], 14); HE([0, 12.5, 9], [29, 17, 22], 14);
for (const x of [1, -1]) { HE([25 * x, -9, 1], [17.5, 18, 21], 14); HE([18 * x, -17, 13], [14, 12, 18], 12); HE([17 * x, 10.5, 22], [11, 6.5, 9], 9); HE([14 * x, -10, 30], [12, 10, 14], 10); HE([9.4 * x, -17.5, 48.5], [12.4, 9.4, 12.6], 5.5); }
HC([0, 5, 24], [0, -7, 55], 14.5, 8.8, 10); HC([0, -19, 10], [0, -27, 43], 17, 8, 10, 'jaw'); HE([0, -27.5, 45], [8.8, 6.2, 8.4], 6, 'jaw'); HE([0, -8.6, 59.6], [6.6, 3.6, 4.6], 4); HE([0, -11.5, 59.4], [3.2, 3.6, 4], 3);
const EYE = [1, -1].map(x => { const c = [17 * x, .4, 26.6], w = norm([.32 * x, .06, 1]); let u = norm(cross([0, 1, 0], w)); let vv = cross(w, u); const t = .30 * x, u2 = add(u.map(q => q * cos(t)), vv, sin(t)); vv = cross(w, u2); return { c, w, u: u2, v: vv, x }; });
export const EYE_R = 10.6;
for (const e of EYE) HE(e.c, [12.2, 12.2, 12.2], 6);
const eyeLocal = (q, e) => { const p = sub(q, e.c); return [dot(p, e.u) * e.x, dot(p, e.v), dot(p, e.w)]; }; // +u = outer corner
// almond: 0 at rim, negative inside (mm)
const almond = (u, w) => { const a = u < 0 ? 9.3 : 8.9, b = w > 0 ? 6.5 : 6.0, sk = w + (u < 0 ? .035 : -.015) * u * u * .5, k = hypot(u / a, sk / b); return (k - 1) * min(a, b) * (k > .2 ? 1 : 1); };
const EAR = [1, -1].map(x => { const b = [27 * x, 21, -9], t = [48 * x, 66, -10], ax = norm(sub(t, b)); let f = norm([.42 * x, .1, .9]); f = norm(add(f, ax, -dot(f, ax))); const u = cross(ax, f); return { b, ax, f, u, L: len(sub(t, b)), x }; });
function ear(q, e) { const p = sub(q, e.b), t = dot(p, e.ax) / e.L, u = dot(p, e.u), w = dot(p, e.f), tc = clamp(t, 0, 1), W = 21.5 * Math.pow(1 - tc * .985, .78) * (1 - .12 * ss(.25, 0, tc)) + .6;
  const depth = 12.5 * Math.pow(1 - tc, .9), w0 = -depth * (1 - (u / W) ** 2 * (abs(u) < W ? 1 : 0) - (abs(u) >= W ? 1 : 0)) + 2, th = mix(2.3, 1.25, tc);
  const slope = 1 / sqrt(1 + (2 * depth * u / (W * W)) ** 2), d = max((abs(w - w0) * slope - th), abs(u) - W); return { d: max(d * .9, (t - 1) * e.L, (-.12 - t) * e.L), front: w - w0, t, u: u / W }; }
// mouth: distance (mm) to the lip line; philtrum drops from the nose, then curves under each whisker pad
const lipY = ax => -18.2 - 6.2 * ss(0, 9.5, ax) + 2.2 * ss(13, 21, ax);
const lip = q => { const ax = abs(q[0]); return { d: abs(q[1] - lipY(ax)) * (ax < 9 ? .8 : 1), m: ss(22, 18, ax) * ss(30, 37, q[2]) }; };
const toH = (x, y, z) => [(x - HEAD[0]) * 1000, (y - HEAD[1]) * 1000, (z - HEAD[2]) * 1000];
function sdf(x, y, z, act = P) {
  let d = 1; for (const p of act) { const e = p.d(x, y, z); d = d === 1 ? e : smin(d, e, p.k); }
  if (z > .12 && y > .22) { const q = toH(x, y, z);
    for (const e of EAR) { const r = ear(q, e); d = smin(d, r.d / 1000, .007); }
    for (const e of EYE) { const l = eyeLocal(q, e); if (l[2] > 0) { const c = almond(l[0], l[1]); d = smax(d, -max(c, 3 - l[2]) / 1000, .0014); } }
    for (const s of [1, -1]) { const a = hypot((q[0] - 2.9 * s) / 1.5, (q[1] + 10 + abs(q[0]) * .12) / 1.0, (q[2] - 65) / 3); d = smax(d, -(a - 1) * .0011, .0008); }
    { const l = lip(q); d += .0010 * exp(-((l.d / 1.0) ** 2)) * l.m; d += .0011 * exp(-((q[0] / .9) ** 2)) * ss(-19.5, -18, q[1]) * ss(-11.5, -13, q[1]) * ss(52, 56, q[2]); }
  }
  return d;
}
const grad = (p, h = .0006) => norm([sdf(p[0] + h, p[1], p[2]) - sdf(p[0] - h, p[1], p[2]), sdf(p[0], p[1] + h, p[2]) - sdf(p[0], p[1] - h, p[2]), sdf(p[0], p[1], p[2] + h) - sdf(p[0], p[1], p[2] - h)]);

// ---------- surface nets with block pruning ----------
function nets(lo, hi, h, keepQuad) {
  const N = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / h)), pos = [], tri = [], vid = new Map(), BS = 8, cache = new Map();
  const K = (i, j, k) => (i * (N[1] + 9) + j) * (N[2] + 9) + k;
  const blocks = [];
  for (let I = 0; I < N[0]; I += BS) for (let Jj = 0; Jj < N[1]; Jj += BS) for (let k = 0; k < N[2]; k += BS) {
    const c = [lo[0] + (I + BS / 2) * h, lo[1] + (Jj + BS / 2) * h, lo[2] + (k + BS / 2) * h], R = BS * h * .95;
    const ds = P.map(p => p.d(...c)), m = min(...ds); if (abs(sdf(...c)) > R * 2 + .004) continue; blocks.push([I, Jj, k, P.filter((_, i) => ds[i] < max(m, 0) + 2 * R + .045)]); }
  for (const [I, Jj, Kk, act] of blocks) {
    const n = BS + 1, f = new Float32Array(n * n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) f[(i * n + j) * n + k] = sdf(lo[0] + (I + i) * h, lo[1] + (Jj + j) * h, lo[2] + (Kk + k) * h, act);
    for (let i = 0; i < BS; i++) for (let j = 0; j < BS; j++) for (let k = 0; k < BS; k++) {
      const at = (a, b, c) => f[((i + a) * n + j + b) * n + k + c]; let s = 0, cx = 0, cy = 0, cz = 0, cnt = 0;
      for (let q = 0; q < 8; q++) if (at(q & 1, q >> 1 & 1, q >> 2) < 0) s++;
      if (s && s < 8) { for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) { if (a >> b & 1) continue; const c = a | 1 << b, da = at(a & 1, a >> 1 & 1, a >> 2), db = at(c & 1, c >> 1 & 1, c >> 2); if (da < 0 === db < 0) continue; const t = da / (da - db); cx += mix(a & 1, c & 1, t); cy += mix(a >> 1 & 1, c >> 1 & 1, t); cz += mix(a >> 2, c >> 2, t); cnt++; }
        vid.set(K(I + i, Jj + j, Kk + k), pos.length); pos.push([lo[0] + (I + i + cx / cnt) * h, lo[1] + (Jj + j + cy / cnt) * h, lo[2] + (Kk + k + cz / cnt) * h]); }
      const g = at(0, 0, 0); cache.set(K(I + i, Jj + j, Kk + k), (g < 0 ? 1 : 0) | (g < 0 !== at(1, 0, 0) < 0 ? 2 : 0) | (g < 0 !== at(0, 1, 0) < 0 ? 4 : 0) | (g < 0 !== at(0, 0, 1) < 0 ? 8 : 0)); if (cache.get(K(I + i, Jj + j, Kk + k)) < 2) cache.delete(K(I + i, Jj + j, Kk + k));
    } }
  const M1 = N[1] + 9, M2 = N[2] + 9;
  for (const [key, b] of cache) { const k = key % M2, j = (key / M2 | 0) % M1, i = key / M2 / M1 | 0;
    const q = (a, c, d, e, fl) => { const w = [a, c, d, e].map(o => vid.get(K(i + o[0], j + o[1], k + o[2]))); if (w.some(o => o === undefined)) return; const cen = pos[w[0]]; if (!keepQuad(cen)) return; const t = fl ? w : w.reverse(); tri.push(t[0], t[1], t[2], t[0], t[2], t[3]); };
    if (b & 2) q([0, -1, -1], [0, 0, -1], [0, 0, 0], [0, -1, 0], b & 1); if (b & 4) q([-1, 0, -1], [-1, 0, 0], [0, 0, 0], [0, 0, -1], b & 1); if (b & 8) q([-1, -1, 0], [0, -1, 0], [0, 0, 0], [-1, 0, 0], b & 1); }
  const map = new Map(), P2 = [], T2 = tri.map(i => { if (!map.has(i)) { map.set(i, P2.length); P2.push(pos[i]); } return map.get(i); });
  return { P: P2, T: T2 };
}
// cut across the neck, tilted with it. >0 = head side
const cut = p => (p[2] - .162) * .77 + (p[1] - .252) * .64;
function bake(hBody, hHead, file, its) {
const body = nets(v(-.085, -.006, -.51), v(.085, .30, .24), hBody, p => cut(p) < .0065);
const head = nets(v(-.06, .2, .12), v(.06, .385, .30), hHead, p => cut(p) > -.0065);
console.log('body', body.P.length, 'head', head.P.length);
const V = [...body.P, ...head.P], T = [...body.T, ...head.T.map(i => i + body.P.length)], n = V.length;
// project onto true surface
const Nn = V.map((p, i) => { let g; for (let k = 0; k < 2; k++) { g = grad(p); const d = sdf(...p); p = V[i] = add(p, g, -clamp(d, -.001, .001)); } return grad(p); });

// ---------- weights ----------
const SP = ['pelvis', 'spine1', 'spine2', 'chest', 'neck1', 'neck2', 'head'].map(k => id[k]);
const spineW = (p, w, s) => { const keys = SP.map((b, i) => i < 4 ? [B[b].pos[2] + .03, b] : [B[b].pos[2] + (B[b].pos[1] - .215) * .5 + .018, b]); let t = p[2] + max(0, p[1] - .215) * (p[2] > .1 ? .5 : 0); if (t <= keys[0][0]) { w[keys[0][1]] += s; return; } for (let i = 0; i < keys.length - 1; i++) if (t < keys[i + 1][0]) { const a = ss(keys[i][0], keys[i + 1][0], t); w[keys[i][1]] += s * (1 - a); w[keys[i + 1][1]] += s * a; return; } w[keys.at(-1)[1]] += s; };
let W = V.map(p => { const w = new Float32Array(B.length), q = toH(...p); let any = 0;
  for (const e of EAR) { const r = ear(q, e); if (r.d < 1.2) { const a = ss(.0, .3, r.t); w[id[e.x > 0 ? 'earL' : 'earR']] += a; w[id.head] += 1 - a; any = 1; } }
  if (!any) { let m = 9; const ds = P.map(o => { const d = o.d(...p); m = min(m, d); return d; }); P.forEach((o, i) => { const e = exp(-(ds[i] - m) / (i >= NB ? .003 : .0065)); if (e < .004) return; if (o.bn === S) spineW(p, w, e); else w[id[o.bn]] += e; }); }
  const s = w.reduce((a, b) => a + b); for (let i = 0; i < w.length; i++) w[i] /= s; return w; });
const adj = V.map(() => new Set()); for (let i = 0; i < T.length; i += 3) for (let a = 0; a < 3; a++) { adj[T[i + a]].add(T[i + (a + 1) % 3]); adj[T[i + a]].add(T[i + (a + 2) % 3]); }
const smooth = (its, lo, hi) => { for (let it = 0; it < its; it++) W = W.map((w, i) => { if (i < lo || i >= hi || !adj[i].size) return w; const r = w.slice(); for (const j of adj[i]) for (let b = 0; b < r.length; b++) r[b] += W[j][b]; const s = adj[i].size + 1; for (let b = 0; b < r.length; b++) r[b] /= s; return r; }); };
smooth(its[0], 0, body.P.length); smooth(its[1], body.P.length, n);
// seam: neck weights must agree on both meshes
V.forEach((p, i) => { if (abs(cut(p)) < .012) { const w = new Float32Array(B.length); spineW(p, w, 1); const a = ss(.012, .0075, abs(cut(p))); for (let b = 0; b < w.length; b++) W[i][b] = mix(W[i][b], w[b], a); } });

// ---------- coat ----------
const heart = (x, y) => { x = abs(x); y += .28; if (y + x > 1) return hypot(x - .25, y - .75) - .35355; return min(hypot(x, y - 1), hypot(x - .5 * max(x + y, 0), y - .5 * max(x + y, 0))) * Math.sign(x - y); };
const spot = (z, y, cz, cy, rz, ry, rot = 0) => { const a = z - cz, b = y - cy, c = cos(rot), s = sin(rot), k = hypot((a * c + b * s) / rz, (-a * s + b * c) / ry); return (k - 1) * min(rz, ry); };
function coat(p, nr) {
  const q = toH(...p), wob = (fbm(p, 48) - .5) * .034 + (fbm(add(p, [2, 7, 1]), 150) - .5) * .012, onHead = cut(p) > 0;
  let tab = 0, stripe = 0, skin = 0, liner = 0, wet = 0, fl = .0125, comb;
  if (onHead) {
    const ax = abs(q[0]), y = q[1] + (fbm(p, 160) - .5) * 7, xx = q[0] + (fbm(add(p, [3, 1, 2]), 130) - .5) * 3.5;
    const yb = [[0, 8], [10, 7], [19, 4], [27, -2], [34, -10], [41, -17], [60, -19]]; let k = 0; while (k < 5 && ax > yb[k + 1][0]) k++; const b = mix(yb[k][1], yb[k + 1][1], clamp((ax - yb[k][0]) / (yb[k + 1][0] - yb[k][0])));
    const back = ss(-14, -34, q[2]); tab = ss(-2.2, 2.2, y - mix(b, -8, back));
    const bw = [[-60, 14], [2, 12], [9, 11.8], [14, 11], [18, 8.6], [21.5, 3.2], [24, -2], [38, -4], [99, -4]]; k = 0; while (k < 7 && y > bw[k + 1][0]) k++; const w = mix(bw[k][1], bw[k + 1][1], clamp((y - bw[k][0]) / (bw[k + 1][0] - bw[k][0])));
    tab *= mix(ss(-1.6, 1.8, abs(xx + .8) - w), 1, back);
    { const sx = xx + 1 + (fbm(p, 60) - .5) * 5, st = ss(17, 22, y) * ss(46, 26, y) * ss(5.5, 1.5, abs(sx)) * ss(.46, .66, noise(q[0] * .85, q[1] * .10, 3)); tab *= 1 - .5 * st; }
    // forehead "M" stripes, crown stripes, cheek line from the outer eye corner
    const top = ss(13, 24, q[1]); stripe = top * ss(.25, .75, sin(ax * .78 + .9 + (fbm(p, 90) - .5) * 2.4)) * .95;
    stripe = max(stripe, top * ss(-4, -22, q[2]) * ss(17, 8, ax) * .85);
    const cl = q[1] - (1.5 - (ax - 28) * .45 + sin(ax * .3) * .8); stripe = max(stripe, ss(2.3, .7, abs(cl)) * ss(26, 30, ax) * ss(-30, -14, q[2]));
    const c2 = q[1] - (-7.5 - (ax - 30) * .4); stripe = max(stripe, .8 * ss(2, .6, abs(c2)) * ss(29, 32, ax) * ss(-26, -10, q[2]));
    stripe = max(stripe, ss(.55, .72, fbm(p, 210)) * .55 * tab);
    fl = mix(.0021, .0068, ss(38, -16, q[2])); fl = mix(fl, .0115, ss(-14, -34, q[2])); fl = mix(fl, .0085, ss(-14, -30, q[1]) * ss(36, 10, q[2]));
    for (const e of EYE) { const l = eyeLocal(q, e); if (l[2] > 0) { const a = almond(l[0], l[1]); const lw = 1.0 + 1.5 * ss(-6.5, -9.5, l[0]) + .7 * ss(6.5, 9, l[0]) + .35 * ss(0, 5, l[1]); liner = max(liner, ss(lw + .55, lw - .35, a)); fl *= mix(.12, 1, ss(.5, 6.5, a)); } }
    const nd = hypot(q[0] / clamp(7.4 + (q[1] + 7) * .62, 2.2, 7.6), (q[1] + 9.4) / 5, (q[2] - 63) / 6.4); const nose = ss(1.12, .93, nd) * ss(57.5, 59.5, q[2]); skin = nose; wet = nose; fl *= 1 - nose;
    const phil = ss(.9, .3, ax) * ss(-12, -14, q[1]) * ss(-20, -18, q[1]) * ss(54, 57, q[2]); skin = max(skin, phil * .8);
    const lp = lip(q), mouth = ss(1.7, .6, lp.d + (q[1] > lipY(ax) ? .5 : 0)) * lp.m; skin = max(skin, mouth); liner = max(liner, ss(1.15, .25, lp.d) * lp.m * .72, phil * .35); wet = max(wet, mouth * .55); fl *= 1 - .95 * max(phil, mouth);
    if (nd > 1.3 && nd < 3) fl *= mix(.45, 1, ss(1.3, 3, nd));
    comb = norm(sub(q, [0, -6, 69])); comb = norm(add(comb, [0, .0, -.35])); if (q[1] < -12) comb = norm(add(comb, [0, -.35, -.2]));
    for (const e of EAR) { const r = ear(q, e); if (r.d < 1.6 && r.t > -.05) { const f = ss(-.4, .5, r.front) * ss(.99, .86, abs(r.u)), a = ss(-.02, .2, r.t); skin = max(skin, f * a * .92); fl = mix(fl, mix(.0034, .0012, f), a); fl = mix(fl, .0024, ss(.8, 1, abs(r.u)) * a); tab = mix(tab, 1 - f * .85, a); stripe = mix(stripe, .25 + .5 * ss(.75, 1, r.t), a * (1 - f)); comb = norm(add(comb.map(o => o * (1 - a)), e.ax, a)); } }
  } else {
    const z = p[2] + wob * .6, y = p[1] + wob, L = p[0] > 0, side = ss(.0, .012, abs(p[0])); let d = 9;
    const u = (...a) => { d = smin(d, a[0], .008); };
    u(spot(z, y, .142, .262, .042, .032, .7)); // nape, continuing the head cap
    if (L) {
      u(spot(z, y, .062, .212, .031, .043, .3)); // shoulder patch
      { const hz = p[2] + wob * .22, hy = p[1] + wob * .22; d = min(d, heart((hz + .024 + (hy - .19) * .12) / .074, (hy - .186) / .070) * .07 + .001); }; // THE heart
      u(spot(z, y, -.105, .188, .021, .042, -.3)); u(spot(z, y, -.178, .19, .034, .06, .3)); u(spot(z, y, -.15, .225, .05, .02));
      u(spot(z, y, .066, .136, .024, .012, .5));
    } else {
      u(spot(z, y, .078, .208, .021, .054, .25)); u(spot(z, y, -.088, .206, .044, .021, .35)); u(spot(z, y, -.138, .158, .046, .025, .35)); u(spot(z, y, -.19, .2, .027, .045, .2));
    }
    // spine blotches seen from above
    const ds = (cz, rz, rx, ox = 0) => (hypot((z - cz) / rz, (p[0] - ox + wob * .8) / rx) - 1) * min(rz, rx) + ss(.226, .212, p[1]) * .03;
    u(ds(.04, .036, .026, .008)); u(ds(-.07, .055, .025, -.004)); u(ds(-.155, .07, .038));
    tab = ss(.0042, -.0042, d);
    if (p[2] < -.2 && p[1] > .14) { tab = max(tab, ss(-.2, -.208, p[2])); }
    stripe = ss(.40, .60, fbm([p[0], p[1] * .7, p[2] * 1.7], 62)) * .95; stripe = max(stripe, ss(.235, .25, p[1]) * .8);
    const tail = p[2] < -.205 && p[1] > .13; if (tail) { const t = (-.205 - p[2]) / .28; stripe = max(ss(.1, .75, sin(t * 44 + sin(t * 9))) * .95, ss(.86, .92, t)); fl = mix(.0125, .0105, t); }
    comb = [0, -.28, -1]; const legF = p[2] > .02 && p[1] < .15 ? ss(.15, .115, p[1]) : 0, legH = p[2] < -.08 && !tail ? ss(.17, .115, p[1]) : 0;
    const lg = max(legF, legH); comb = norm(add(comb.map(o => o * (1 - lg)), [0, -1, -.25], lg)); if (tail) comb = norm(sub(TAIL[10], TAIL[4]));
    if (!tail) { fl = mix(fl, .0062, max(legF * ss(.12, .085, p[1]), legH * ss(.13, .09, p[1]))); fl = mix(fl, .0034, ss(.034, .016, p[1])); fl = mix(fl, .0155, ss(.16, .14, p[1]) * ss(.05, .02, abs(p[2] + .04) - .05) * ss(.032, .012, abs(p[0]))); fl = mix(fl, .0145, ss(.09, .13, p[2]) * ss(.21, .18, p[1]) * (1 - legF)); }
    if (p[1] < .0065 && nr[1] < -.35) { skin = ss(-.35, -.7, nr[1]) * .9; fl *= 1 - skin * .9; }
  }
  comb = add(comb, nr, -dot(comb, nr)); return { wet, tab, stripe, skin, liner, fl, comb: norm(comb) };
}
// ---------- pack ----------
const F = (w) => new Float32Array(n * w), pos = F(3), nor = F(3), cb = new Int8Array(n * 4), c1 = new Uint8Array(n * 4), c2 = new Uint8Array(n * 4), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
for (let i = 0; i < n; i++) { const p = V[i], N = Nn[i], c = coat(p, N); pos.set(p, i * 3); nor.set(N, i * 3);
  let ao = 0; for (let k = 1; k <= 5; k++) { const h = k * .0065; ao += max(0, h - sdf(p[0] + N[0] * h, p[1] + N[1] * h, p[2] + N[2] * h)) / h * (1 / k); } ao = clamp(1 - ao * .42, .12, 1);
  cb.set(c.comb.map(o => Math.round(o * 127)), i * 4); c1.set([c.tab, c.stripe, c.skin, c.liner].map(o => Math.round(clamp(o) * 255)), i * 4); c2.set([clamp(c.fl / .018), ao, c.wet, 0].map(o => Math.round(o * 255)), i * 4);
  const o = [...W[i].keys()].sort((a, b) => W[i][b] - W[i][a]).slice(0, 4), s = o.reduce((a, b) => a + W[i][b], 0); let r = 255; o.forEach((b, k) => { const w = k ? Math.round(W[i][b] / s * 255) : 0; si[i * 4 + k] = b; sw[i * 4 + k] = w; if (k) r -= w; }); sw[i * 4] = r; }
const head_ = { n, tris: T.length / 3, bones: B, eyes: EYE.map(e => ({ c: H(...e.c), w: e.w, u: e.u, v: e.v, x: e.x })), eyeR: EYE_R / 1000, ears: EAR.map(e => ({ b: H(...e.b), ax: e.ax, f: e.f, u: e.u, L: e.L / 1000, x: e.x })), head: HEAD };
const pad = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4, 32)]), js = pad(Buffer.from(JSON.stringify(head_))), L = Buffer.alloc(4); L.writeUInt32LE(js.length);
const out = Buffer.concat([L, js, ...[pos, nor, cb, c1, c2, si, sw, Uint32Array.from(T)].map(a => Buffer.from(a.buffer))]);
fs.writeFileSync(new URL('../public/assets/' + file, import.meta.url), out); console.log('verts', n, 'tris', T.length / 3, (out.length / 1e6).toFixed(1) + 'MB');
}
// close-up mesh, or the lighter one used at play distance (node runs both in parallel)
if (process.argv[2] === 'lod') bake(.0050, .0019, 'cat_lod.bin', [4, 3]); else bake(.0031, .00115, 'cat.bin', [9, 6]);
