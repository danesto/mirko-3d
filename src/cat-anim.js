import * as THREE from 'three';
const { sin, cos, PI, exp, max, min, abs, atan2, acos, sqrt } = Math, TAU = PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a = 0, b = 1) => max(a, min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, fr = x => x - Math.floor(x);
const damp = (a, b, k, dt) => mix(a, b, 1 - exp(-k * dt)), X = V(1, 0, 0), Y = V(0, 1, 0);
const EUL = new THREE.Euler(), Q = () => new THREE.Quaternion();

export class CatAnim {
  constructor(cat) {
    this.cat = cat; this.b = cat.bones; this.t = 0; this.cycle = 0; this.speed = 0; this.gait = { trot: 0, gal: 0 };
    this.w = { sit: 0, lie: 0, crouch: 0, air: 0, sniff: 0, bat: 0 }; this.squash = 0; this.sqV = 0; this.pitch = 0; this.roll = 0; this.turn = 0; this.vy = 0;
    this.look = { yaw: 0, pitch: 0 }; this.blink = 0; this.nextBlink = 2; this.ear = [0, 0]; this.earT = [0, 0]; this.tail = Array.from({ length: 10 }, () => ({ x: 0, y: 0 })); this.jaw = 0; this.pup = .15; this.moving = 0; this.steps = 0;
    this.rest = {}; for (const k in this.b) this.rest[k] = this.b[k].userData.rest; this.m = new Map(); this.footY = [0, 0, 0, 0]; this.onStep = null; this.prevPh = [0, 0, 0, 0];
  }
  // model-space forward kinematics (group transform excluded)
  fk(b) { const p = b.parent?.isBone ? this.fk(b.parent) : null, o = this.m.get(b) || { p: V(), q: Q() }; this.m.set(b, o);
    if (p) { o.p.copy(b.position).applyQuaternion(p.q).add(p.p); o.q.copy(p.q).multiply(b.quaternion); } else { o.p.copy(b.position); o.q.copy(b.quaternion); } return o; }
  // point a bone (rest direction rd) along model-space direction d
  aim(b, rd, d) { const pq = this.fk(b.parent).q; b.quaternion.copy(pq).invert().multiply(Q().setFromUnitVectors(rd, d)); }
  ik(up, lo, end, target, pole) {
    const R = this.rest, r1 = V().subVectors(R[lo], R[up]), r2 = V().subVectors(R[end], R[lo]), a = r1.length(), b = r2.length(), h = this.fk(this.b[up]).p.clone(), d = V().subVectors(target, h);
    let D = clamp(d.length(), abs(a - b) + .004, (a + b) * .997); d.normalize(); const x = (a * a - b * b + D * D) / (2 * D), y = sqrt(max(0, a * a - x * x)), pp = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const k = h.clone().addScaledVector(d, x).addScaledVector(pp, y), e = h.clone().addScaledVector(d, D);
    this.aim(this.b[up], r1.normalize(), V().subVectors(k, h).normalize()); this.aim(this.b[lo], r2.normalize(), V().subVectors(e, k).normalize()); return e;
  }
  // s: {pos, yaw, speed, turn, grounded, vy, crouch, pose, ground(x,z), look:{yaw,pitch}, alert, dark, meow, bat}
  update(dt, s) {
    dt = min(dt, .05); const { b, w, rest } = this; this.t += dt; const t = this.t;
    this.speed = damp(this.speed, s.speed, 14, dt); const sp = this.speed, mv = this.moving = damp(this.moving, sp > .06 || abs(s.turn) > .5 ? 1 : 0, 10, dt);
    this.turn = damp(this.turn, s.turn, 7, dt);
    w.sit = damp(w.sit, s.pose === 'sit' ? 1 : 0, 5, dt); w.lie = damp(w.lie, s.pose === 'lie' ? 1 : 0, 4, dt); w.crouch = damp(w.crouch, s.crouch, 9, dt); w.air = damp(w.air, s.grounded ? 0 : 1, s.grounded ? 22 : 16, dt); w.bat = max(0, w.bat - dt * 2.6); if (s.bat) w.bat = 1;
    this.vy = damp(this.vy, s.vy, 14, dt); this.sqV += (-this.squash * 260 - this.sqV * 20) * dt; this.squash += this.sqV * dt;
    const g = this.gait; g.trot = damp(g.trot, ss(.85, 1.25, sp), 6, dt); g.gal = damp(g.gal, ss(2.3, 3.0, sp), 6, dt); const gal = g.gal, trot = g.trot * (1 - gal);
    const freq = mix(mix(1.05 + sp * .95, 1.7 + sp * .42, g.trot), 1.9 + sp * .22, gal); this.cycle += dt * freq * (sp > .06 ? 1 : mv * .8);
    const duty = mix(mix(.66, .5, g.trot), .30, gal), S = sp > .06 ? sp / freq : 0, stride = min(S, mix(.24, .5, gal) / duty) * mv, still = (1 - mv);
    const off = [mix(mix(.25, .5, g.trot), .5, gal), mix(mix(.75, 1, g.trot), .64, gal), 0, mix(.5, .13, gal)]; // LF RF LH RH
    const c = this.cycle, grd = 1 - w.air, rest_ = max(w.sit, w.lie), flex = sin(TAU * (c + .12)) * gal * grd;

    // ground sampling for slope
    const sy = sin(s.yaw), cy = cos(s.yaw), gh = (x, z) => clamp(s.ground(s.pos.x + x * cy + z * sy, s.pos.z - x * sy + z * cy) - s.pos.y, -.16, .16);
    const gF = gh(0, .1), gB = gh(0, -.17), slope = s.grounded ? atan2(gF - gB, .27) : 0;
    this.pitch = damp(this.pitch, s.grounded ? -slope * .85 : clamp(-this.vy * .15, -.55, .34), s.grounded ? 12 : 9, dt); this.roll = damp(this.roll, -this.turn * min(sp, 5) * .018, 6, dt);

    // pelvis
    const bob = sin(TAU * 2 * c) * mix(.0035, .006, trot) * mv * (1 - gal) * grd + sin(TAU * c + 1.2) * .022 * gal * grd, cr = w.crouch;
    let py = rest.pelvis.y + gB * .75 * grd + bob - cr * .062 + this.squash - rest_ * 0; py = mix(py, .088, w.sit); py = mix(py, .072, w.lie);
    const P = b.pelvis; P.position.set(sin(TAU * c) * .004 * mv * (1 - gal), py, rest.pelvis.z + w.sit * .035);
    const sitP = -.86 * w.sit, pp = this.pitch * (1 - rest_) + flex * .30 + sitP - cr * .06;
    P.quaternion.setFromEuler(EUL.set(pp, sin(TAU * c) * .05 * mv * (1 - gal), this.roll + sin(TAU * c) * .035 * mv * (1 - gal)));
    const sway = -this.turn * .07 * (1 - rest_), arch = -flex * .22 + w.sit * .10 + cr * .03 + (s.arch || 0) * .2, br = sin(t * TAU * (sp > 2.5 ? 1.6 : .42)); this.cat.uniforms.uBreath.value = br * .0016 + .001;
    const sr = -sin(TAU * c) * .03 * mv * (1 - gal), R3 = (n, x, y = 0, z = 0) => b[n].quaternion.setFromEuler(EUL.set(x, y, z));
    R3('spine1', arch, sway + sr, 0); R3('spine2', arch, sway + sr, 0); R3('chest', arch * .8 + w.sit * .12, sway + sr, 0);

    // head & neck: stabilised against body pitch
    const ch = EUL.setFromQuaternion(this.fk(b.chest).q, 'YXZ'), cp = ch.x, cyaw = ch.y; EUL.order = 'XYZ';
    const L = this.look, rng = 1.25; L.yaw = damp(L.yaw, clamp(s.look.yaw + this.turn * .12, -rng, rng), 6, dt); L.pitch = damp(L.pitch, clamp(s.look.pitch, -.7, .8), 6, dt);
    const low = cr * .45 + gal * .30 + ss(.2, 1, sp) * .12 * (1 - gal) + w.lie * .05 + w.sniff * .7, nb = -cp * .5 + low, nod = sin(TAU * 2 * c + .6) * .018 * mv * (1 - gal);
    R3('neck1', nb * .5 - w.sit * .05, (L.yaw - cyaw) * .28); R3('neck2', nb * .5, (L.yaw - cyaw) * .30);
    const nq = this.fk(b.neck2).q, want = Q().setFromEuler(EUL.set(L.pitch + nod + .02, L.yaw, sin(t * .37) * .03 * still + (s.tilt || 0), 'YXZ')); EUL.order = 'XYZ'; b.head.quaternion.copy(nq.clone().invert().multiply(want));

    // ---- legs ----
    const legs = [['L', 1, 0], ['R', 1, 1], ['L', 0, 2], ['R', 0, 3]];
    for (const [side, front, i] of legs) {
      const x = side === 'L' ? 1 : -1, ph = fr(c + off[i]), st = ph < duty, u = st ? ph / duty : (ph - duty) / (1 - duty);
      if (st && this.prevPh[i] > .5 && ph < .3 && mv > .5 && s.grounded) this.onStep?.(i, sp); this.prevPh[i] = ph;
      const e = u * u * (3 - 2 * u), base = front ? rest['fing' + side] : rest['toe' + side]; let fz = (st ? mix(.5, -.5, u) : mix(-.5, .5, e)) * stride * duty, lift = st ? 0 : sin(PI * Math.pow(u, .8)) * mix(.026 + sp * .012, .075, gal) * mv;
      const f = V(base.x * mix(1, .72, mv * (1 - cr * .4)), base.y, base.z + fz + (front ? .008 : -.006) * gal * 3); f.x += this.turn * fz * .12;
      let roll = st ? ss(.62, 1, u) * .75 * mv : mix(.75, 0, ss(.55, 1, u)) * mv + sin(PI * u) * .55 * mv; // wrist/hock flexion
      // seated / lying / airborne targets
      if (front) { f.lerp(V(.024 * x, base.y, .072), w.sit); f.lerp(V(.036 * x, base.y, .165), w.lie); if (cr) f.z += .01 * cr; }
      else { f.lerp(V(.052 * x, base.y, .012), w.sit); f.lerp(V(.066 * x, base.y, -.085), w.lie); if (cr) f.z += .012 * cr; roll = mix(roll, -.92, max(w.sit, w.lie)); roll -= cr * .28 * still; }
      const gy = gh(f.x, f.z) * grd; this.footY[i] = damp(this.footY[i], gy, 25, dt); f.y += this.footY[i] + lift;
      if (w.air > .01) { const up = ss(-1.2, 1.6, this.vy), hipY = py + (front ? sin(-pp) * .27 : 0); const a = front ? V(base.x, hipY - mix(.155, .085, up), mix(.175, .185, up)) : V(base.x, hipY - mix(.150, .135, up), mix(-.165, -.275, up)); a.y = max(a.y, base.y - (s.alt ?? 9)); f.lerp(a, w.air); roll = mix(roll, front ? mix(.1, 1.0, up) : mix(-.1, .9, up), w.air); }
      if (front && side === 'R' && w.bat > 0) { const k = sin(w.bat * PI); f.y += .095 * k; f.z += .085 * k; f.x += .035 * sin(w.bat * TAU); roll = mix(roll, .1, k); }
      if (front) {
        R3('scap' + side, (this.pitch * -.3 - fz * 1.5) * (1 - rest_) + w.sit * .55, 0, 0);
        const pr = V().subVectors(rest['fing' + side], rest['paw' + side]), pv = pr.clone().applyAxisAngle(X, roll), wr = f.clone().sub(pv); if (w.lie > .01) wr.y = max(wr.y, mix(0, .03, w.lie));
        const e2 = this.ik('hum' + side, 'rad' + side, 'paw' + side, wr, V(.12 * x, w.lie * .3 - .1, -1)); this.aim(b['paw' + side], pr.clone().normalize(), V().subVectors(f, e2).normalize());
        const ft = Q().setFromAxisAngle(X, mix(roll * (st ? .15 : 1.0), .9 * (1 - ss(-1, 1, this.vy)) * 0, w.air) - slope * grd * (st ? 1 : .3)); b['fing' + side].quaternion.copy(this.fk(b['paw' + side]).q.clone().invert().multiply(ft));
      } else {
        const mr = V().subVectors(rest['toe' + side], rest['met' + side]), mvv = mr.clone().applyAxisAngle(X, roll), hk = f.clone().sub(mvv);
        const e2 = this.ik('fem' + side, 'tib' + side, 'met' + side, hk, V(.22 * x + (w.sit * .4 + w.lie * .35) * x, .15 + w.sit * .3 - w.lie * .75 - w.air * .5, 1 + w.lie * .3)); this.aim(b['met' + side], mr.clone().normalize(), V().subVectors(f, e2).normalize());
        const ft = Q().setFromAxisAngle(X, roll * (st || rest_ > .5 ? .1 * (1 - rest_) : .9) * (1 - rest_) - slope * grd * (st ? 1 : .3)); b['toe' + side].quaternion.copy(this.fk(b['met' + side]).q.clone().invert().multiply(ft));
      }
    }

    // ---- tail: curve targets with travelling lag ----
    const bp = EUL.setFromQuaternion(this.fk(P).q, 'YXZ').x; EUL.order = 'XYZ'; const happy = s.happy || 0;
    for (let i = 0; i < 10; i++) { const k = i / 9; let ax = i === 0 ? -bp * .9 + mix(-.62, -.12, max(gal, trot * .5)) + sin(TAU * 2 * c) * .03 * mv : mix(mix(-.05, .20, k), .01, gal), ay = sin(t * 1.25 - i * .42) * (.055 + .05 * k) * (still * .8 + .35) - this.turn * .035 + (cr > .4 ? sin(t * 7 - i * .5) * .10 * k * k : 0);
      ax += flex * .10; ax = mix(ax, i === 0 ? 1.0 : (k > .6 ? -.12 : .05) + sin(t * 1.6 - i * .4) * .03, happy * (1 - rest_)); ax += w.air * clamp(-this.vy * .05, -.12, .15) * (i < 4 ? 1 : .3);
      if (rest_ > .01) { ax = mix(ax, i === 0 ? -bp - .12 - .34 * w.lie : i === 1 ? .08 : i === 2 ? .1 : .0, rest_); ay = mix(ay, i === 0 ? .15 : .30 + sin(t * .9 - i * .5) * .03 * (k > .6 ? 4 : 0), rest_); }
      const q = this.tail[i], r = 15 - i * .9; q.x = damp(q.x, ax, r, dt); q.y = damp(q.y, ay, r, dt); R3('tail' + i, q.x, q.y); }

    // ---- face ----
    this.nextBlink -= dt; if (this.nextBlink < 0) { this.blink = 1; this.nextBlink = 1.8 + Math.random() * 4.5; } this.blink = max(0, this.blink - dt * 5.5);
    const sleepy = w.lie * (.35 + .35 * ss(6, 14, s.idle || 0)), lid = max(sin(this.blink * PI), sleepy, (s.meow || 0) * .5); this.cat.setLids(lid);
    for (let e = 0; e < 2; e++) { if (Math.random() < dt * .22) this.earT[e] = (Math.random() - .5) * 1.0; else if (Math.random() < dt * 3) this.earT[e] *= .2; this.ear[e] = damp(this.ear[e], this.earT[e], 14, dt); const x = e ? -1 : 1, back = max(gal * .45, w.air * .3) - (s.alert || 0) * .1; R3(e ? 'earR' : 'earL', -back * .8 + abs(this.ear[e]) * -.12, x * (back * .5) + this.ear[e] * .45, -x * back * .25); }
    this.jaw = damp(this.jaw, s.meow || 0, 18, dt); R3('jaw', this.jaw * .16);
    this.pup = damp(this.pup, clamp((s.dark || .12) + (s.alert || 0) * .5), 3, dt); this.cat.uniforms.uPupil.value = this.pup;
    const ex = sin(t * .7) * .04 + (Math.floor(t * .8) % 3 - 1) * .035; for (const m of this.cat.eyes) m.rotation.set(0, ex * .8, 0);
    this.cat.uniforms.uFlow.value.set(-this.turn * .05, -w.air * this.vy * .06, -min(sp, 6) * .035);
  }
  land(v) { this.sqV -= min(v, 7) * .30; }
}
