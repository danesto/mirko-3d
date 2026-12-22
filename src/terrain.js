import * as THREE from 'three'; import { height, forest, lush, WATER } from './noise.js';
export const HM = 256, HS = .5; // must match hTex below
// bilinear by hand: iPhones cannot filter float textures
export const HTEX = 'vec4 hTex(sampler2D t, vec2 w){ vec2 p = w * 2., f = fract(p); ivec2 i = ivec2(floor(p)), m = ivec2(255); return mix(mix(texelFetch(t, i & m, 0), texelFetch(t, (i + ivec2(1, 0)) & m, 0), f.x), mix(texelFetch(t, (i + ivec2(0, 1)) & m, 0), texelFetch(t, (i + ivec2(1)) & m, 0), f.x), f.y); }'; // toroidal height window for GPU grass

async function layers(url, srgb, aniso) {
  const px = async u => { const b = await createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none' }), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); return g.getImageData(0, 0, b.width, b.height); };
  const [c, a] = await Promise.all([px(url + '_rgb.webp'), px(url + '_a.webp')]), d = new Uint8Array(c.data.buffer); for (let i = 3; i < d.length; i += 4) d[i] = a.data[i - 3];
  const t = new THREE.DataArrayTexture(d, 1024, 1024, 4); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
export class Terrain {
  constructor(scene, patch) { this.scene = scene; this.patch = patch; this.chunks = new Map(); this.queue = []; this.u = { uC: { value: null }, uN: { value: null }, uCam: { value: new THREE.Vector3() }, uWetY: { value: WATER } };
    this.hd = new Float32Array(HM * HM * 4); this.htex = new THREE.DataTexture(this.hd, HM, HM, THREE.RGBAFormat, THREE.FloatType); this.htex.wrapS = this.htex.wrapT = THREE.RepeatWrapping; this.htex.minFilter = this.htex.magFilter = THREE.NearestFilter; this.hc = null; }
  async load(aniso) { [this.u.uC.value, this.u.uN.value] = await Promise.all([layers('assets/ground_c', true, aniso), layers('assets/ground_n', false, aniso)]);
    const m = this.mat = new THREE.MeshStandardMaterial({ roughness: 1 }); const far = this.farMat = new THREE.MeshStandardMaterial({ roughness: 1 });
    for (const [mt, isFar] of [[m, 0], [far, 1]]) { mt.onBeforeCompile = s => { Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 mask; varying vec2 vMask; varying vec3 vW, vWN; uniform vec3 uCam;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvMask = mask; vW = (modelMatrix * vec4(position, 1.)).xyz; vWN = normal; ${isFar ? 'transformed.y -= smoothstep(118., 88., distance(vW.xz, uCam.xz)) * 3.5 + .12;' : ''}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        precision highp sampler2DArray; uniform sampler2DArray uC, uN; uniform vec3 uCam; uniform float uWetY; varying vec2 vMask; varying vec3 vW, vWN;
        float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
        vec4 gC, gN;
        void lay(float l, vec2 p, float mixr, out vec4 c, out vec4 n){ vec2 q = mat2(.8,.6,-.6,.8) * p * .37 + 3.7; c = mix(texture(uC, vec3(p, l)), texture(uC, vec3(q, l)), mixr); n = mix(texture(uN, vec3(p, l)), texture(uN, vec3(q, l)), mixr); }`)
      .replace('#include <map_fragment>', `
        vec2 wp = vW.xz; float n1 = vn(wp * .35), n2 = vn(wp * 1.7), n3 = vn(wp * .06), dist = distance(vW, uCam), mr = clamp(smoothstep(.35, .65, n1) * .7 + smoothstep(15., 90., dist) * .5, 0., 1.);
        float slope = 1. - normalize(vWN).y; vec4 c0, c1, c2, c3, m0, m1, m2, m3;
        lay(0., wp * .52, mr, c0, m0); lay(1., wp * 1.05, mr, c1, m1); lay(2., wp * .5, mr, c2, m2); lay(3., (abs(vWN.x) > abs(vWN.z) ? vW.zy : vW.xy) * .22, mr, c3, m3);
        float fo = smoothstep(.25, .75, vMask.x + (n1 - .5) * .7), wf = smoothstep(uWetY + .75, uWetY + .12, vW.y + (n1 - .5) * .5), rk = smoothstep(.16, .34, slope + (n2 - .5) * .10), bare = smoothstep(.30, .06, vMask.y + (n2 - .5) * .3) * .75;
        vec4 w = vec4((1. - fo) * (1. - bare * .5), max(fo, bare * .5), 0., 0.); w *= 1. - rk; w.w = rk; w *= 1. - wf; w.z = wf;
        vec4 hh = vec4(c0.a, c1.a, c2.a, c3.a) * .55 + w * 1.6; hh *= step(.004, w); float mh = max(max(hh.x, hh.y), max(hh.z, hh.w)) - .28; w = max(hh - mh, 0.); w /= dot(w, vec4(1.));
        gC = c0 * w.x + c1 * w.y + c2 * w.z + c3 * w.w; gN = m0 * w.x + m1 * w.y + m2 * w.z + m3 * w.w;
        gC.rgb *= .82 + .36 * n3; gC.rgb = mix(gC.rgb, vec3(.10, .15, .030) * (.7 + .6 * n1), w.x * smoothstep(8., 60., dist) * .82 * smoothstep(.1, .5, vMask.y));
        float wet = smoothstep(uWetY + .22, uWetY + .02, vW.y); gC.rgb *= mix(1., .38, wet); float under = smoothstep(uWetY, uWetY - 1.4, vW.y); gC.rgb *= mix(vec3(1.), vec3(.25, .42, .36), under);
        diffuseColor.rgb = gC.rgb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(gN.b * 1.05, .3, 1.), .18, wet * .8);')
      .replace('#include <normal_fragment_maps>', `{ vec2 nxy = (gN.rg * 2. - 1.) * smoothstep(120., 20., dist) * 1.15; vec3 Nw = normalize(vWN), T = normalize(cross(Nw, vec3(0., 0., 1.))), B = cross(Nw, T); vec3 q = normalize(Nw + T * nxy.x + B * -nxy.y); normal = normalize((viewMatrix * vec4(q, 0.)).xyz); }`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gN.a; reflectedLight.indirectSpecular *= gN.a * .6;'); }; this.patch(mt); } }
  geo(ox, oz, size, seg, skirt) { const n = seg + 1, N = n * n, pos = new Float32Array((N + n * 4) * 3), nor = new Float32Array((N + n * 4) * 3), mk = new Float32Array((N + n * 4) * 2), s = size / seg, H = new Float32Array((n + 2) * (n + 2)); let mn = 1e9, mx = -1e9;
    for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) H[(j + 1) * (n + 2) + i + 1] = height(ox + i * s, oz + j * s);
    for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o++) { const k = (j + 1) * (n + 2) + i + 1, h = H[k], x = i * s, z = j * s; mn = Math.min(mn, h); mx = Math.max(mx, h); pos[o * 3] = x; pos[o * 3 + 1] = h; pos[o * 3 + 2] = z; const a = H[k - 1] - H[k + 1], b = H[k - n - 2] - H[k + n + 2], l = Math.hypot(a, 2 * s, b); nor[o * 3] = a / l; nor[o * 3 + 1] = 2 * s / l; nor[o * 3 + 2] = b / l; mk[o * 2] = forest(ox + x, oz + z); mk[o * 2 + 1] = lush(ox + x, oz + z); }
    const idx = []; for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    let o = N; const edge = (f, flip) => { const st = o; for (let i = 0; i < n; i++, o++) { const a = f(i); for (let k = 0; k < 3; k++) { pos[o * 3 + k] = pos[a * 3 + k]; nor[o * 3 + k] = nor[a * 3 + k]; } pos[o * 3 + 1] -= skirt; mk[o * 2] = mk[a * 2]; mk[o * 2 + 1] = mk[a * 2 + 1]; if (i) { const b = f(i - 1), c = st + i - 1; flip ? idx.push(b, a, c, a, o, c) : idx.push(b, c, a, a, c, o); } } };
    edge(i => i, true); edge(i => (n - 1) * n + i, false); edge(i => i * n, false); edge(i => i * n + n - 1, true);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('mask', new THREE.BufferAttribute(mk, 2)); g.setIndex(idx); g.boundingBox = new THREE.Box3(new THREE.Vector3(0, mn - skirt - 4, 0), new THREE.Vector3(size, mx, size)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); return g; }
  update(p, all) { this.u.uCam.value.copy(p); const need = new Set(), jobs = [];
    for (const [tag, size, seg, R, sk] of [['n', 32, 64, 4, .5], ['f', 160, 40, 5, 8]]) { const cx = Math.floor(p.x / size), cz = Math.floor(p.z / size);
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { if (tag === 'n' && i * i + j * j > 16) continue; const k = tag + (cx + i) + ',' + (cz + j); need.add(k); if (!this.chunks.has(k)) jobs.push([i * i + j * j + (tag === 'f' ? 6 : 0), k, tag, (cx + i) * size, (cz + j) * size, size, seg, sk]); } }
    for (const [k, m] of this.chunks) if (!need.has(k)) { this.scene.remove(m); m.geometry.dispose(); this.chunks.delete(k); }
    jobs.sort((a, b) => a[0] - b[0]); const t0 = performance.now(); for (const [, k, tag, x, z, size, seg, sk] of jobs) { const m = new THREE.Mesh(this.geo(x, z, size, seg, sk), tag === 'n' ? this.mat : this.farMat); m.position.set(x, 0, z); m.receiveShadow = true; m.castShadow = tag === 'n'; this.scene.add(m); m.updateMatrixWorld(); this.chunks.set(k, m); if (!all && performance.now() - t0 > 3.5) break; }
    this.heights(p); return jobs.length; }
  heights(p) { const gx = Math.round(p.x / HS), gz = Math.round(p.z / HS), h = HM / 2; if (this.hc && Math.abs(gx - this.hc[0]) < 4 && Math.abs(gz - this.hc[1]) < 4) return; const w = i => ((i % HM) + HM) % HM, o = this.hc;
    for (let j = gz - h; j < gz + h; j++) { const oldRow = o && j >= o[1] - h && j < o[1] + h; for (let i = gx - h; i < gx + h; i++) { if (oldRow && i >= o[0] - h && i < o[0] + h) { i = o[0] + h - 1; continue; } const k = (w(j) * HM + w(i)) * 4, x = i * HS, z = j * HS; this.hd[k] = height(x, z); this.hd[k + 1] = forest(x, z); this.hd[k + 2] = lush(x, z); } }
    this.hc = [gx, gz]; this.htex.needsUpdate = true; }
}
