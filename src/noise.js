// Seeded deterministic noise + the infinite height field.
let P = new Uint8Array(512);
export function seedWorld(seed) { let s = seed >>> 0 || 1; const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296), p = [...Array(256).keys()]; for (let i = 255; i; i--) { const j = r() * (i + 1) | 0;[p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const G = [1, 0, -1, 0, 0, 1, 0, -1, .7071, .7071, -.7071, .7071, .7071, -.7071, -.7071, -.7071];
export function noise(x, y) { const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, i = X & 255, j = Y & 255, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10);
  const g = (h, p, q) => { h = (h & 7) * 2; return G[h] * p + G[h + 1] * q; }, A = P[i] + j, B = P[i + 1] + j;
  const n0 = g(P[A], a, b), n1 = g(P[B], a - 1, b), n2 = g(P[A + 1], a, b - 1), n3 = g(P[B + 1], a - 1, b - 1); return (n0 + (n1 - n0) * u + (n2 + (n3 - n2) * u - n0 - (n1 - n0) * u) * v) * 1.5; }
export const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const WATER = 0;
export function height(x, z) {
  const wx = x + noise(x * .011, z * .011) * 14, wz = z + noise(x * .011 + 40, z * .011) * 14;
  let h = 3.4 + noise(wx * .0042, wz * .0042) * 12 + noise(wx * .013 + 7, wz * .013) * 4.2 + noise(x * .045, z * .045 + 3) * .9 + noise(x * .19, z * .19) * .15 + noise(x * .7, z * .7) * .028;
  const m = ss(.25, .8, noise(x * .0021 + 90, z * .0021)); h += m * m * 34 * (0.6 + Math.abs(noise(wx * .009, wz * .009 + 50))); // hills
  return h < 1.2 ? h * (h < 0 ? .75 : 1) - ss(1.2, -1.5, h) * .35 : h;
}
export const forest = (x, z) => ss(-.12, .42, noise(x * .0085 + 200, z * .0085) + noise(x * .03, z * .03 + 60) * .28);
export const lush = (x, z) => ss(-.75, .22, noise(x * .028 + 11, z * .028 + 31) + noise(x * .11, z * .11 + 9) * .35);
export function rng(a, b, c = 0) { let s = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c + P[3] * 257 + P[9], 83492791)) | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
