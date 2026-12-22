// left thumb: floating stick (push to the rim to sprint). right thumb: look, pinch to zoom.
export const stick = { x: 0, y: 0, run: false };
export function touchControls({ look, zoom, press, playing }) {
  const pad = document.querySelector('#pad'), nub = pad.firstElementChild, R = 58, T = new Map(); let sid = null, sx = 0, sy = 0, pinch = 0;
  const reset = () => { sid = null; stick.x = stick.y = 0; stick.run = false; pad.classList.remove('on', 'run'); };
  const view = document.querySelector('#view');
  view.addEventListener('pointerdown', e => { if (!playing()) return; e.preventDefault(); view.setPointerCapture(e.pointerId); if (sid === null && e.clientX < innerWidth * .45) { sid = e.pointerId; sx = e.clientX; sy = e.clientY; pad.style.transform = `translate(${sx}px,${sy}px)`; nub.style.transform = ''; pad.classList.add('on'); } else { T.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; } });
  view.addEventListener('pointermove', e => { if (e.pointerId === sid) { let x = e.clientX - sx, y = e.clientY - sy; const l = Math.hypot(x, y), k = l > R ? R / l : 1; x *= k; y *= k; nub.style.transform = `translate(${x}px,${y}px)`; const m = l < 8 ? 0 : 1; stick.x = x / R * m; stick.y = -y / R * m; stick.run = l > R * 1.12; pad.classList.toggle('run', stick.run); return; }
    const p = T.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; T.set(e.pointerId, [e.clientX, e.clientY]); if (T.size > 1) { const [a, b] = [...T.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; } else look(dx, dy); });
  const up = e => { if (e.pointerId === sid) reset(); T.delete(e.pointerId); pinch = 0; }; view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up); addEventListener('blur', () => { reset(); T.clear(); });
  for (const b of document.querySelectorAll('#touch button')) { const k = b.dataset.k; b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('down'); press(k, true, b); }); const off = () => { if (b.classList.contains('down')) { b.classList.remove('down'); press(k, false, b); } }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); }
  document.addEventListener('contextmenu', e => e.preventDefault()); document.addEventListener('gesturestart', e => e.preventDefault()); return reset;
}
