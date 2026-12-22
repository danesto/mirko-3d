import * as THREE from 'three'; import { G as Q, LITE } from './device.js'; import { wrapLight } from './light.js';

const SHELLS = 34;

// tiling 3D field of hair cross-sections: R = closeness to strand centre, G = strand id
function strandTexture() {
  const N = 96, C = 20, pts = new Float32Array(C * C * C * 4), d = new Uint8Array(N * N * N * 4);
  for (let i = 0; i < C * C * C; i++) for (let j = 0; j < 4; j++) pts[i * 4 + j] = Math.random();
  const s = C / N;
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
    const X = (x + .5) * s, Y = (y + .5) * s, Z = (z + .5) * s, cx = X | 0, cy = Y | 0, cz = Z | 0; let b = 9, id = 0;
    for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const q = ((((cz + k + C) % C) * C + ((cy + j + C) % C)) * C + ((cx + i + C) % C)) * 4;
      const a = cx + i + pts[q] - X, e = cy + j + pts[q + 1] - Y, f = cz + k + pts[q + 2] - Z, r = a * a + e * e + f * f; if (r < b) { b = r; id = pts[q + 3]; }
    }
    d[o] = Math.max(0, 1 - Math.sqrt(b)) * 255; d[o + 1] = id * 255; d[o + 3] = 255;
  }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

function furMaterial(u) {
  const m = new THREE.MeshStandardMaterial({ roughness: .82, metalness: 0, transparent: true, depthWrite: true });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 comb; attribute vec4 coat; attribute vec4 furp; uniform vec3 uFlow; uniform float uShells, uBreath;
      varying vec3 vRest; varying vec4 vCoat; varying vec4 vFur; varying vec3 vComb; varying float vH; varying vec3 vComb0;`)
      .replace('#include <begin_vertex>', `
      float h = float(gl_InstanceID) / (uShells - 1.0); vH = h; vRest = position; vCoat = coat; float fl = furp.x * 0.018; vFur = vec4(fl, furp.y, furp.z, 0.);
      vec3 cdir = comb.xyz; vComb0 = cdir;
      vec3 transformed = position + normal * uBreath * smoothstep(-.16, -.02, position.z) * smoothstep(.13, .05, position.z) * smoothstep(.13, .16, position.y) + normal * fl * h * (0.66 - 0.2 * h) + (cdir * (0.62 * h + 0.34) + uFlow * .5 * h) * fl * h;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
      { mat4 bm = boneMatX * skinWeight.x + boneMatY * skinWeight.y + boneMatZ * skinWeight.z + boneMatW * skinWeight.w; vComb = normalize(normalMatrix * mat3(bindMatrixInverse) * mat3(bm) * mat3(bindMatrix) * comb.xyz); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      precision highp sampler3D; uniform sampler3D uStrand; uniform float uWet, uShells;
      varying vec3 vRest; varying vec4 vCoat; varying vec4 vFur; varying vec3 vComb; varying float vH; varying vec3 vComb0;`)
      .replace('#include <color_fragment>', `
      float h = vH, fl = vFur.x;
      vec3 q = vRest * 86.0;
      vec4 clump = texture(uStrand, vRest * 9.0 + .37);
      vec4 st = texture(uStrand, q + (clump.rgr - .5) * .02 * h);
      float far = smoothstep(.10, .34, length(fwidth(q)));
      vec3 cr = vComb0 * .0028; float streak = 0., wisp = 0.; // line-integral streaks along the lay of the fur
      for (int i = -2; i <= 2; i++) { vec3 o = vRest + cr * float(i); streak += texture(uStrand, o * 31.0).r; wisp += texture(uStrand, o * 12.0 + .2).g; }
      streak = smoothstep(.40, .66, streak * .2); wisp = smoothstep(.25, .75, wisp * .2);
      float id = mix(st.g, streak, max(.35, far * .9));
      float a = 1.0;
      if (h > 0.001) {
        float top = mix(.62, 1.0, id) * mix(.86, 1.0, clump.r);
        top *= mix(.72, 1.0, wisp); float hh = h / top;
        float rad = mix(.80, .10, pow(clamp(hh, 0., 1.), 1.35));
        float dn = 1.0 - st.r;
        a = smoothstep(rad, rad - .16, dn) * step(hh, 1.0);
        a = mix(a, clamp(1.05 - hh * (1.12 - .5 * streak), 0., 1.) * (.35 + .4 * streak), far); a = 1. - pow(1. - min(a, .995), 34. / uShells);
        a *= smoothstep(.0004, .0014, fl);
        if (a < .06) discard;
      }
      float j = (id - .5);
      float tab = smoothstep(.30, .70, vCoat.x + j * .60 + (clump.r - .5) * .12);
      float stp = smoothstep(.25, .75, vCoat.y + j * .5);
      // agouti: every hair is banded dark root -> tan -> dark tip
      float band = smoothstep(.22, .5, h + j * .3) * mix(1., smoothstep(1.02, .72, h), step(.62, id));
      vec3 ag = mix(vec3(.066, .050, .036), vec3(.47, .345, .225), band * (.42 + .80 * id));
      vec3 blk = mix(vec3(.013, .011, .010), vec3(.095, .070, .048), band * id);
      vec3 dark = mix(ag, blk, stp);
      vec3 white = mix(vec3(.60, .55, .50), vec3(.90, .875, .84), smoothstep(0., .55, h)) * (.80 + .24 * id) * mix(.90, 1.04, wisp);
      vec3 col = mix(white, dark, tab);
      vec3 skinC = mix(mix(vec3(.40, .26, .235), vec3(.52, .37, .335), clump.r), vec3(.66, .27, .25), vFur.z);
      float bare = smoothstep(.0028, .0008, fl);
      col = mix(col, skinC, vCoat.z * mix(.72, 1., bare));
      col = mix(col, vec3(.012, .010, .009), vCoat.w);
      float self = mix(mix(.60, .70, 1. - tab), 1.0, pow(h, .8)); self = mix(self, 1.0, bare);
      diffuseColor = vec4(col * mix(1., .5, uWet), a);`)
      .replace('#include <lights_physical_pars_fragment>', wrapLight('float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + .28 ) / 1.28 );'))
      .replace('#include <normal_fragment_maps>', `
      { vec3 Tn = normalize(mix(normal, normalize(vComb), .35)); normal = normalize(mix(normal, Tn, .5 * (1. - bare)) + ((vec3(clump.r, st.g, st.r) - .5) * .30 * (1. - far) + (vec3(streak, wisp, 1. - streak) - .5) * .42) * (1. - bare)); }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(.86, .42, uWet), .40, max(vFur.z, vCoat.w * .8));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 V = normalize(vViewPosition), T = normalize(normalize(vComb) + normal * .35 + (id - .5) * .35);
        vec3 lit = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(.01));
        #if NUM_DIR_LIGHTS > 0
        vec3 L = directionalLights[0].direction, HV = normalize(L + V); float th = dot(T, HV);
        float sp = pow(max(0., sqrt(max(1e-4, 1. - th * th))), 70.) * .16 + pow(max(0., sqrt(max(1e-4, 1. - th * th))), 14.) * .05;
        reflectedLight.directSpecular *= mix(.3, 1., max(vFur.z, vCoat.w));
        reflectedLight.directSpecular += lit * sp * (1. - bare) * h * mix(vec3(1.), col * 2. + .2, .5);
        float rim = pow(1. - saturate(dot(normalize(vNormal), V)), 2.5) * saturate(dot(-L, V) * .6 + .5);
        reflectedLight.directDiffuse += lit * min(rim, .28) * h * (col * .7 + .02) * (1. - bare);
        #endif
        float ao = vFur.y * self; reflectedLight.indirectDiffuse *= ao * vec3(1.06, 1., .92); reflectedLight.directDiffuse *= self; reflectedLight.indirectSpecular *= ao * mix(.35, .8, bare); }`);
  };
  return m;
}

function eyeMaterial(u) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .5, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vE, vVl;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = normalize(position); vVl = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz - position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vE, vVl; uniform float uPupil; float hs(float n){return fract(sin(n*127.1)*43758.5);} float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=i.x+i.y*57.;return mix(mix(hs(a),hs(a+1.),f.x),mix(hs(a+57.),hs(a+58.),f.x),f.y);}`)
      .replace('#include <color_fragment>', `
      vec3 V0 = normalize(vVl), r = refract(-V0, normalize(vE), 1. / 1.336); float t = (.70 - vE.z) / min(r.z, -.12); vec2 ip = (vE + r * max(t, 0.)).xy; float rr = length(ip) / .83, an = atan(ip.y, ip.x);
      float fib = ns(vec2(an * 24., rr * 3.)) * .55 + ns(vec2(an * 61. + 9., rr * 5.)) * .45, blot = ns(ip * 7. + 3.);
      vec3 iris = mix(vec3(.40, .36, .13), vec3(.30, .32, .15), smoothstep(.35, .95, rr)); iris = mix(iris, vec3(.43, .30, .09), smoothstep(.5, .15, rr) * .5);
      iris *= .66 + .62 * fib; iris = mix(iris, iris * vec3(.8, .62, .45), smoothstep(.55, .85, blot) * .55);
      iris *= mix(1., .10, smoothstep(.80, 1.02, rr));
      vec2 pp = ip / vec2(mix(.085, .56, uPupil), mix(.52, .62, uPupil)); float pu = smoothstep(1.10, .93, pow(pow(abs(pp.x), mix(1.25, 2., uPupil)) + pow(abs(pp.y), mix(1.55, 2., uPupil)), .62));
      iris = mix(iris, vec3(.002), pu);
      vec3 ec = mix(iris, vec3(.05, .032, .026), smoothstep(1.0, 1.06, rr)); diffuseColor = vec4(ec, 1.);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { float lid = smoothstep(.95, .1, vE.y + .12); reflectedLight.indirectDiffuse *= mix(.35, 1.15, lid); reflectedLight.directDiffuse *= mix(.4, 1.2, lid); reflectedLight.indirectDiffuse *= 1.5; clearcoatSpecularIndirect *= .16 + .5 * smoothstep(.35, .75, vE.y) * smoothstep(.2, .7, vE.z); reflectedLight.indirectSpecular *= .15; }`);
  };
  return m;
}

// tapered curved hairs merged in one mesh. each: {p, d, bend, len, r}
function hairs(list) {
  const pos = [], nor = [], idx = [], SG = 9, SD = 4, p = new THREE.Vector3(), t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const h of list) {
    const base = pos.length / 3;
    for (let i = 0; i <= SG; i++) { const k = i / SG; p.copy(h.p).addScaledVector(h.d, h.len * k).addScaledVector(h.bend, h.len * k * k); t.copy(h.d).addScaledVector(h.bend, 2 * k).normalize(); a.set(0, 1, .01).cross(t).normalize(); b.crossVectors(t, a); const r = h.r * (1 - k * .88);
      for (let j = 0; j < SD; j++) { const q = j / SD * 6.283, c = Math.cos(q), s = Math.sin(q); nor.push(a.x * c + b.x * s, a.y * c + b.y * s, a.z * c + b.z * s); pos.push(p.x + (a.x * c + b.x * s) * r, p.y + (a.y * c + b.y * s) * r, p.z + (a.z * c + b.z * s) * r); } }
    for (let i = 0; i < SG; i++) for (let j = 0; j < SD; j++) { const A = base + i * SD + j, C = base + i * SD + (j + 1) % SD; idx.push(A, C, A + SD, C, C + SD, A + SD); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}

async function readMesh(url) {
  const ab = await (await fetch(url)).arrayBuffer(), L = new DataView(ab).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, L))); let o = 4 + L; const n = H.n;
  const take = (T, c) => { const r = new T(ab, o, c); o += r.byteLength; return r; };
  const g = new THREE.InstancedBufferGeometry(), at = (k, a, w, nm) => g.setAttribute(k, new THREE.BufferAttribute(a, w, nm));
  at('position', take(Float32Array, n * 3), 3); at('normal', take(Float32Array, n * 3), 3); at('comb', take(Int8Array, n * 4), 4, true); at('coat', take(Uint8Array, n * 4), 4, true); at('furp', take(Uint8Array, n * 4), 4, true);
  at('skinIndex', take(Uint8Array, n * 4), 4); at('skinWeight', take(Uint8Array, n * 4), 4, true); g.setIndex(new THREE.BufferAttribute(take(Uint32Array, H.tris * 3), 1)); g.instanceCount = SHELLS;
  return { H, g };
}

export async function loadCat(url) {
  const [{ H, g }, lo] = await (LITE ? readMesh(url.replace('.bin', '_lod.bin')).then(m => [m, m]) : Promise.all([readMesh(url), readMesh(url.replace('.bin', '_lod.bin'))]));
  const bones = H.bones.map(b => { const x = new THREE.Bone(); x.name = b.name; return x; }), by = {};
  H.bones.forEach((b, i) => { by[b.name] = bones[i]; bones[i].userData.rest = new THREE.Vector3(...b.pos); const p = b.parent < 0 ? [0, 0, 0] : H.bones[b.parent].pos; bones[i].position.set(b.pos[0] - p[0], b.pos[1] - p[1], b.pos[2] - p[2]); if (b.parent >= 0) bones[b.parent].add(bones[i]); });
  const group = new THREE.Group(); group.add(bones[0]); group.updateMatrixWorld(true);
  const skel = new THREE.Skeleton(bones);
  const u = { uStrand: { value: strandTexture() }, uFlow: { value: new THREE.Vector3() }, uShells: { value: SHELLS }, uWet: { value: 0 }, uBreath: { value: 0 }, uPupil: { value: .15 } };
  const fur = new THREE.SkinnedMesh(g, furMaterial(u)); fur.frustumCulled = false; fur.receiveShadow = true; group.add(fur); fur.bind(skel, new THREE.Matrix4());
  const furLo = new THREE.SkinnedMesh(lo.g, fur.material); furLo.frustumCulled = false; furLo.receiveShadow = true; furLo.visible = false; group.add(furLo); furLo.bind(skel, new THREE.Matrix4());
  // fewer, denser fur layers as he gets smaller on screen; px = his approximate height in pixels
  const setDetail = px => { const near = !LITE && px > 440, n = Math.round(THREE.MathUtils.clamp(px / 17, 9, Q.shells)); fur.visible = near; furLo.visible = !near; (near ? g : lo.g).instanceCount = n; u.uShells.value = n; };
  const g2 = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) g2.setAttribute(k, lo.g.attributes[k]); g2.setIndex(lo.g.index);
  const cast = new THREE.SkinnedMesh(g2, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); cast.castShadow = true; cast.frustumCulled = false; group.add(cast); cast.bind(skel, new THREE.Matrix4());
  const V = a => new THREE.Vector3(...a), rel = (a, b) => V(a).sub(b.userData.rest), R = Math.random;
  // eyes + lids
  const eyes = [], lids = [], eg = new THREE.SphereGeometry(H.eyeR, 48, 32), em = eyeMaterial(u);
  const lm = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: .9, side: THREE.DoubleSide });
  for (const e of H.eyes) {
    const piv = new THREE.Group(); piv.position.copy(rel(e.c, by.head)); piv.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(e.u), V(e.v), V(e.w))); by.head.add(piv);
    const m = new THREE.Mesh(eg, em); piv.add(m); eyes.push(m);
    const cap = up => { const c = new THREE.Mesh(new THREE.SphereGeometry(H.eyeR * 1.045, 28, 14, 0, Math.PI, 0, Math.PI), lm); c.userData.up = up; piv.add(c); return c; };
    // half-sphere facing +v (upper) / -v (lower); rotated about u to close
    const a = cap(1), b = cap(-1); lids.push([a, b]);
  }
  const setLids = (c) => { for (const [a, b] of lids) { a.rotation.x = -Math.PI / 2 - .75 + c * .72; b.rotation.x = Math.PI / 2 + .72 - c * .70; } };
  setLids(0);
  // whiskers, brows, ear tufts
  const wm = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: .35, emissive: 0x222222 }), wl = [], hd = H.head;
  const HP = (x, y, z) => rel([hd[0] + x / 1000, hd[1] + y / 1000, hd[2] + z / 1000], by.head);
  for (const x of [1, -1]) {
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { if (r === 3 && c > 2) continue; const len = (.036 + .021 * (c / 3) + R() * .010) * (r === 0 ? .8 : 1);
      wl.push({ p: HP(x * (13.5 + c * 1.7), -13 - r * 2.7, 55 - c * 3.6), d: new THREE.Vector3(x * (.92 - R() * .1), .22 - r * .17 + R() * .1, .34 - c * .2).normalize(), bend: new THREE.Vector3(x * .02, -.20 - R() * .16, -.24), len, r: .00026 }); }
    for (let c = 0; c < 4; c++) wl.push({ p: HP(x * (14 + c * 2.6), 13.5, 31 - c * 1.8), d: new THREE.Vector3(x * (.3 + c * .12), .85, .42).normalize(), bend: new THREE.Vector3(x * .22, .02, -.36), len: .026 + R() * .012, r: .00018 });
  }
  by.head.add(new THREE.Mesh(hairs(wl), wm));
  H.ears.forEach(e => { const bn = by[e.x > 0 ? 'earL' : 'earR'], l = [], ax = V(e.ax), f = V(e.f), uu = V(e.u), b = rel(e.b, bn);
    for (let i = 0; i < 240; i++) { const inn = R() < .72 ? -1 : 1, t = .04 + R() * .5, w = .0175 * Math.pow(1 - t, .72) * (.72 + R() * .22), sd = inn * e.x * Math.sign(uu.x * e.x || 1) * e.x;
      l.push({ p: b.clone().addScaledVector(ax, e.L * t).addScaledVector(uu, sd * w).addScaledVector(f, -.0045 + R() * .002), d: ax.clone().multiplyScalar(.75).addScaledVector(uu, -sd * .55).addScaledVector(f, .2 + R() * .7).addScaledVector(uu, R() * .5 - .25).normalize(), bend: ax.clone().multiplyScalar(.3).addScaledVector(uu, -sd * .15), len: .007 + R() * .014, r: .00011 }); }
    bn.add(new THREE.Mesh(hairs(l), new THREE.MeshStandardMaterial({ color: 0xe9e2d8, roughness: .7 }))); });
  return { setDetail, group, fur, bones: by, list: bones, uniforms: u, eyes, setLids, info: H };
}
