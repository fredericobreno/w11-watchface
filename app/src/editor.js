// Stage: watch screen (410x480) scaled to fit, grid overlay, selection, drag, marquee, keyboard.
import { SCREEN, boundsOf, drawDesign } from './layout.js';
import { selected, unionBounds, isMovable } from './store.js';

const PAD = 40;
const HINT_SPACE = 40;

const createEditor = ({ store, actions, stage, inner, screen, overlay }) => {
  const sctx = screen.getContext('2d');
  const octx = overlay.getContext('2d');
  let scale = 1;
  let drag = null; // { mode: 'move' | 'marquee', start, origin, current }

  const fit = () => {
    const r = stage.getBoundingClientRect();
    scale = Math.max(0.2, Math.min((r.width - PAD * 2) / SCREEN.w, (r.height - PAD * 2 - HINT_SPACE) / SCREEN.h));
    const w = Math.round(SCREEN.w * scale);
    const h = Math.round(SCREEN.h * scale);
    inner.style.width = `${w}px`;
    inner.style.height = `${h}px`;
    const dpr = window.devicePixelRatio || 1;
    overlay.width = Math.round(w * dpr);
    overlay.height = Math.round(h * dpr);
    draw();
  };

  const drawScreen = () => {
    drawDesign(sctx, store.get().design, new Date());
  };

  const drawOverlay = () => {
    const state = store.get();
    const dpr = window.devicePixelRatio || 1;
    const k = scale * dpr;
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);

    const { size, show } = state.grid;
    if (show && size >= 2) {
      octx.lineWidth = 1;
      for (let gx = 0; gx <= SCREEN.w; gx += size) {
        const major = gx % (size * 5) === 0;
        octx.strokeStyle = major ? 'rgba(120,160,255,0.28)' : 'rgba(120,160,255,0.11)';
        const px = Math.round(gx * k) + 0.5;
        octx.beginPath();
        octx.moveTo(px, 0);
        octx.lineTo(px, overlay.height);
        octx.stroke();
      }
      for (let gy = 0; gy <= SCREEN.h; gy += size) {
        const major = gy % (size * 5) === 0;
        octx.strokeStyle = major ? 'rgba(120,160,255,0.28)' : 'rgba(120,160,255,0.11)';
        const py = Math.round(gy * k) + 0.5;
        octx.beginPath();
        octx.moveTo(0, py);
        octx.lineTo(overlay.width, py);
        octx.stroke();
      }
      // Center lines.
      octx.strokeStyle = 'rgba(255,214,10,0.35)';
      octx.setLineDash([4 * dpr, 4 * dpr]);
      octx.beginPath();
      octx.moveTo(Math.round(SCREEN.cx * k) + 0.5, 0);
      octx.lineTo(Math.round(SCREEN.cx * k) + 0.5, overlay.height);
      octx.moveTo(0, Math.round(SCREEN.cy * k) + 0.5);
      octx.lineTo(overlay.width, Math.round(SCREEN.cy * k) + 0.5);
      octx.stroke();
      octx.setLineDash([]);
    }

    const rect = (b, color, dash = []) => {
      octx.strokeStyle = color;
      octx.lineWidth = 1.5 * dpr;
      octx.setLineDash(dash.map((d) => d * dpr));
      octx.strokeRect(Math.round(b.x * k) + 0.5, Math.round(b.y * k) + 0.5, Math.round(b.w * k), Math.round(b.h * k));
      octx.setLineDash([]);
    };

    const sel = selected(state);
    for (const el of sel) rect(boundsOf(el), '#0a84ff');
    const groups = new Set(sel.map((e) => e.groupId).filter(Boolean));
    for (const g of groups) {
      const members = state.design.elements.filter((e) => e.groupId === g);
      const b = unionBounds(members);
      rect({ x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 }, '#bf5af2', [6, 4]);
    }
    if (sel.length > 1) {
      const b = unionBounds(sel);
      octx.fillStyle = '#0a84ff';
      octx.font = `${11 * dpr}px -apple-system, sans-serif`;
      octx.fillText(`${sel.length} itens · ${Math.round(b.w)}×${Math.round(b.h)}`, b.x * k, b.y * k - 6 * dpr);
    } else if (sel.length === 1) {
      const b = boundsOf(sel[0]);
      octx.fillStyle = '#0a84ff';
      octx.font = `${11 * dpr}px -apple-system, sans-serif`;
      octx.fillText(`${b.x}, ${b.y} · ${b.w}×${b.h}`, b.x * k, Math.max(12 * dpr, b.y * k - 6 * dpr));
    }
    if (drag?.mode === 'marquee') {
      const m = marqueeRect();
      octx.fillStyle = 'rgba(10,132,255,0.12)';
      octx.fillRect(m.x * k, m.y * k, m.w * k, m.h * k);
      rect(m, '#0a84ff', [4, 3]);
    }
  };

  const draw = () => {
    drawScreen();
    drawOverlay();
  };

  const toScreen = (e) => {
    const r = overlay.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  // Hands cover most of the screen, so they only win when nothing else is under the pointer.
  const hit = (p) => {
    const els = [...store.get().design.elements].reverse();
    const inside = (el) => {
      const b = boundsOf(el);
      return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    };
    return els.find((el) => el.type !== 'hands' && inside(el)) || els.find((el) => el.type === 'hands' && inside(el)) || null;
  };

  const marqueeRect = () => {
    const { start, current } = drag;
    return { x: Math.min(start.x, current.x), y: Math.min(start.y, current.y), w: Math.abs(current.x - start.x), h: Math.abs(current.y - start.y) };
  };

  overlay.addEventListener('pointerdown', (e) => {
    overlay.setPointerCapture(e.pointerId);
    const p = toScreen(e);
    const target = hit(p);
    if (!target) {
      if (!e.shiftKey) actions.select([]);
      drag = { mode: 'marquee', start: p, current: p };
      return;
    }
    const state = store.get();
    if (e.shiftKey) actions.select([target.id], { additive: true });
    else if (!state.selection.includes(target.id)) actions.select([target.id]);
    const sel = selected(store.get());
    if (!sel.length) return;
    drag = {
      mode: 'move',
      start: p,
      origin: Object.fromEntries(sel.map((el) => [el.id, { x: el.x, y: el.y }])),
      bounds: unionBounds(sel.filter(isMovable).length ? sel.filter(isMovable) : sel),
    };
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!drag) {
      overlay.style.cursor = hit(toScreen(e)) ? 'move' : 'default';
      return;
    }
    const p = toScreen(e);
    if (drag.mode === 'marquee') {
      drag.current = p;
      drawOverlay();
      return;
    }
    let dx = p.x - drag.start.x;
    let dy = p.y - drag.start.y;
    const { snap, size } = store.get().grid;
    if (snap && !e.altKey) {
      // Snap the selection's top-left corner to the grid.
      dx = Math.round((drag.bounds.x + dx) / size) * size - drag.bounds.x;
      dy = Math.round((drag.bounds.y + dy) / size) * size - drag.bounds.y;
    }
    actions.moveTo(drag.origin, dx, dy);
  });

  const endDrag = () => {
    if (drag?.mode === 'marquee') {
      const m = marqueeRect();
      if (m.w > 2 || m.h > 2) {
        const ids = store
          .get()
          .design.elements.filter((el) => {
            const b = boundsOf(el);
            return b.x < m.x + m.w && b.x + b.w > m.x && b.y < m.y + m.h && b.y + b.h > m.y;
          })
          .map((el) => el.id);
        actions.select(ids, { additive: true });
      }
    }
    drag = null;
    drawOverlay();
  };
  overlay.addEventListener('pointerup', endDrag);
  overlay.addEventListener('pointercancel', endDrag);

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const mod = e.metaKey || e.ctrlKey;
    const step = e.shiftKey ? store.get().grid.size : 1;
    const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (arrows[e.key] && store.get().selection.length) {
      e.preventDefault();
      actions.nudge(...arrows[e.key]);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && store.get().selection.length) {
      e.preventDefault();
      actions.remove();
    } else if (mod && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      if (e.shiftKey) actions.ungroup();
      else actions.group();
    } else if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      actions.duplicate();
    } else if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      actions.select(store.get().design.elements.map((el) => el.id));
    } else if (e.key === 'Escape') actions.select([]);
  });

  new ResizeObserver(fit).observe(stage);
  store.subscribe(draw);
  setInterval(drawScreen, 1000); // live clock
  fit();

  return { draw };
};

export { createEditor };
