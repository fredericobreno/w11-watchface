// App state + actions. Every change goes through update(); subscribers redraw.
import { SCREEN, boundsOf } from './layout.js';

const STORAGE_KEY = 'watchface-studio.v1';

let nextId = 1;
const newId = () => `el${Date.now().toString(36)}${(nextId++).toString(36)}`;

const ELEMENT_DEFAULTS = {
  text: {
    name: 'Texto',
    template: 'Texto',
    fontFamily: '"Helvetica Neue", Arial, sans-serif',
    fontSize: 40,
    fontWeight: '600',
    color: '#ffffff',
    letterSpacing: 0,
  },
  rect: { name: 'Retângulo', w: 140, h: 70, radius: 16, color: '#1c1c1e', filled: true, strokeWidth: 0, strokeColor: '#ffffff' },
  circle: { name: 'Círculo', w: 90, color: '#0a84ff', filled: true, strokeWidth: 0, strokeColor: '#ffffff' },
  hands: {
    name: 'Ponteiros',
    hour: { length: 100, width: 12, color: '#ffffff' },
    minute: { length: 150, width: 8, color: '#ffffff' },
    second: { length: 180, width: 3, color: '#ff453a', show: true },
    cap: { size: 18, color: '#ff453a' },
  },
  image: { name: 'Imagem', w: 120, h: 120 },
};

const defaultDesign = () => ({
  background: { color: '#000000' },
  elements: [
    {
      id: newId(),
      type: 'text',
      ...ELEMENT_DEFAULTS.text,
      name: 'Hora',
      template: '{hour}:{minute}',
      fontSize: 110,
      fontWeight: '700',
      x: 40,
      y: 150,
    },
    {
      id: newId(),
      type: 'text',
      ...ELEMENT_DEFAULTS.text,
      name: 'Data',
      template: '{weekday} {day}',
      fontSize: 34,
      color: '#ff9f0a',
      x: 130,
      y: 300,
    },
  ],
});

const loadSaved = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('Could not read saved design', err);
    return null;
  }
};

const save = (state) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ design: state.design, grid: state.grid }));
  } catch (err) {
    console.warn('Could not save design', err);
  }
};

const createStore = () => {
  const saved = loadSaved();
  let state = {
    design: saved?.design || defaultDesign(),
    grid: saved?.grid || { size: 10, show: true, snap: true },
    selection: [],
    send: { busy: false, progress: 0, label: '', log: [] },
  };
  const subs = new Set();
  let saveTimer = null;

  const get = () => state;
  // meta.source lets the sidebar skip rebuilding itself while the user types.
  const update = (fn, meta = {}) => {
    const draft = structuredClone(state);
    state = fn(draft) || draft;
    subs.forEach((s) => s(state, meta));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(state), 300);
  };
  const subscribe = (fn) => {
    subs.add(fn);
    return () => subs.delete(fn);
  };
  return { get, update, subscribe };
};

// ---- selection helpers ----

const byId = (state, id) => state.design.elements.find((e) => e.id === id);

// Clicking one member of a group selects the whole group.
const expandGroups = (state, ids) => {
  const groups = new Set(ids.map((id) => byId(state, id)?.groupId).filter(Boolean));
  return state.design.elements.filter((e) => ids.includes(e.id) || (e.groupId && groups.has(e.groupId))).map((e) => e.id);
};

const selected = (state) => state.design.elements.filter((e) => state.selection.includes(e.id));

const unionBounds = (els) => {
  const bs = els.map(boundsOf);
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};

const isMovable = (el) => el.type !== 'hands';

// ---- actions ----

const createActions = (store) => {
  const { update, get } = store;

  const add = (type, props = {}) => {
    const el = { id: newId(), type, ...structuredClone(ELEMENT_DEFAULTS[type]), x: 0, y: 0, ...props };
    update((s) => {
      s.design.elements.push(el);
      s.selection = [el.id];
    });
    // Center new elements once their size is known.
    if (isMovable(el) && props.x === undefined) {
      const b = boundsOf(get().design.elements.find((e) => e.id === el.id));
      patch(el.id, { x: Math.round((SCREEN.w - b.w) / 2), y: Math.round((SCREEN.h - b.h) / 2) });
    }
    return el.id;
  };

  const patch = (id, changes, meta) =>
    update((s) => {
      Object.assign(byId(s, id), changes);
    }, meta);

  const patchDeep = (id, key, changes, meta) =>
    update((s) => {
      Object.assign(byId(s, id)[key], changes);
    }, meta);

  const select = (ids, { additive = false } = {}) =>
    update((s) => {
      const expanded = expandGroups(s, ids);
      if (!additive) s.selection = expanded;
      else {
        const allIn = expanded.every((id) => s.selection.includes(id));
        s.selection = allIn ? s.selection.filter((id) => !expanded.includes(id)) : [...new Set([...s.selection, ...expanded])];
      }
    });

  // Moves the selection to absolute positions computed from `origin` (positions at drag start).
  const moveTo = (origin, dx, dy) =>
    update((s) => {
      for (const [id, p] of Object.entries(origin)) {
        const el = byId(s, id);
        if (el && isMovable(el)) Object.assign(el, { x: Math.round(p.x + dx), y: Math.round(p.y + dy) });
      }
    });

  const nudge = (dx, dy) =>
    update((s) => {
      for (const el of selected(s)) if (isMovable(el)) Object.assign(el, { x: el.x + dx, y: el.y + dy });
    });

  const remove = () =>
    update((s) => {
      s.design.elements = s.design.elements.filter((e) => !s.selection.includes(e.id));
      s.selection = [];
    });

  const duplicate = () =>
    update((s) => {
      const groupMap = new Map();
      const copies = selected(s).map((e) => {
        const copy = { ...structuredClone(e), id: newId(), x: e.x + 10, y: e.y + 10 };
        if (e.groupId) {
          if (!groupMap.has(e.groupId)) groupMap.set(e.groupId, newId());
          copy.groupId = groupMap.get(e.groupId);
        }
        return copy;
      });
      s.design.elements.push(...copies);
      s.selection = copies.map((c) => c.id);
    });

  const group = () =>
    update((s) => {
      if (s.selection.length < 2) return;
      const gid = newId();
      for (const el of selected(s)) el.groupId = gid;
    });

  const ungroup = () =>
    update((s) => {
      for (const el of selected(s)) delete el.groupId;
    });

  // Moves the selection as a block to the front or back, keeping its internal order.
  const reorder = (toFront) =>
    update((s) => {
      const sel = s.design.elements.filter((e) => s.selection.includes(e.id));
      const rest = s.design.elements.filter((e) => !s.selection.includes(e.id));
      s.design.elements = toFront ? [...rest, ...sel] : [...sel, ...rest];
    });

  const step = (id, delta) =>
    update((s) => {
      const list = s.design.elements;
      const i = list.findIndex((e) => e.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    });

  // edge: left | hcenter | right | top | vcenter | bottom. One element (or one group) aligns to the screen;
  // several independent items align to their common bounds.
  const align = (edge) =>
    update((s) => {
      const els = selected(s).filter(isMovable);
      if (!els.length) return;
      const groups = new Set(els.map((e) => e.groupId || e.id));
      const units = [...groups].map((g) => els.filter((e) => (e.groupId || e.id) === g));
      const ref = units.length === 1 ? { x: 0, y: 0, w: SCREEN.w, h: SCREEN.h } : unionBounds(els);
      for (const unit of units) {
        const b = unionBounds(unit);
        const target = {
          left: { dx: ref.x - b.x },
          hcenter: { dx: ref.x + (ref.w - b.w) / 2 - b.x },
          right: { dx: ref.x + ref.w - b.w - b.x },
          top: { dy: ref.y - b.y },
          vcenter: { dy: ref.y + (ref.h - b.h) / 2 - b.y },
          bottom: { dy: ref.y + ref.h - b.h - b.y },
        }[edge];
        for (const el of unit) {
          el.x = Math.round(el.x + (target.dx || 0));
          el.y = Math.round(el.y + (target.dy || 0));
        }
      }
    });

  const setGrid = (changes) =>
    update((s) => {
      Object.assign(s.grid, changes);
    });

  const setBackground = (changes, meta) =>
    update((s) => {
      Object.assign(s.design.background, changes);
    }, meta);

  const setSend = (changes) =>
    update(
      (s) => {
        Object.assign(s.send, changes);
      },
      { source: 'send' },
    );

  const log = (line) =>
    update(
      (s) => {
        s.send.log = [...s.send.log.slice(-40), `${new Date().toLocaleTimeString()} ${line}`];
      },
      { source: 'send' },
    );

  // Replaces the design with a template's; elements sharing `group` become one group.
  const loadDesign = (design) =>
    update((s) => {
      const groupIds = new Map();
      s.design = {
        background: { ...design.background },
        elements: design.elements.map(({ group, ...el }) => {
          const out = { ...el, id: newId() };
          if (group) {
            if (!groupIds.has(group)) groupIds.set(group, newId());
            out.groupId = groupIds.get(group);
          }
          return out;
        }),
      };
      s.selection = [];
    });

  const reset = () =>
    update((s) => {
      s.design = defaultDesign();
      s.selection = [];
    });

  return { add, patch, patchDeep, select, moveTo, nudge, remove, duplicate, group, ungroup, reorder, step, align, setGrid, setBackground, setSend, log, loadDesign, reset };
};

export { createStore, createActions, selected, unionBounds, isMovable, byId, ELEMENT_DEFAULTS };
