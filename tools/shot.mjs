// usage: node shot.mjs <out.jpg> <url> <js-run-before-each;;separated> [w h]  — one browser, montage of N views
import puppeteer from 'puppeteer-core'; import sharp from 'sharp';
const [, , out, url, js, w = 760, h = 620] = process.argv, W = +w, Hh = +h;
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio'], defaultViewport: { width: W, height: Hh } });
try {
  const p = await b.newPage(); const seen = new Set(); const log = t => { if (!seen.has(t) && seen.size < 12) { seen.add(t); console.log(t.slice(0, 1500)); } };
  p.on('console', m => { if (/error|warn/.test(m.type()) || m.text().startsWith('#')) log(m.type() + ': ' + m.text()); }); p.on('pageerror', e => log('PAGEERR ' + e.message + (e.stack || '').slice(0, 300)));
  let die; const dead = new Promise((_, j) => die = j); dead.catch(() => {});
  p.on('pageerror', e => die(e)); p.on('response', r => { if (r.status() >= 500) die(new Error(r.status() + ' ' + r.url())); });
  await p.goto(url); await Promise.race([dead, p.waitForFunction('window.ready', { timeout: 25000 })]);
  const im = []; for (const s of js.split(';;')) { const r = await p.evaluate(`(async()=>{${s}})()`); if (r !== undefined) console.log(JSON.stringify(r)); im.push(await p.screenshot({ type: 'png' })); }
  const C = im.length > 4 ? 3 : im.length > 1 ? 2 : 1; await sharp({ create: { width: C * W, height: Math.ceil(im.length / C) * Hh, channels: 3, background: '#000' } }).composite(im.map((input, i) => ({ input, left: i % C * W, top: (i / C | 0) * Hh }))).jpeg({ quality: 88 }).toFile(out);
} catch (e) { console.log('FAIL', e.message); } finally { await b.close(); }
