// Sidebar: send/download, add elements, properties of the selection, params, arrange, grid, background, layers.
import { PARAMS } from './params.js';
import { SCREEN, boundsOf } from './layout.js';
import { selected } from './store.js';
import { TEMPLATES } from './templates.js';

const SWATCHES = ['#ffffff', '#8e8e93', '#000000', '#ff453a', '#ff9f0a', '#ffd60a', '#32d74b', '#64d2ff', '#0a84ff', '#bf5af2', '#ff375f'];
const FONTS = [
  ['Helvetica Neue', '"Helvetica Neue", Arial, sans-serif'],
  ['Avenir Next', '"Avenir Next", Avenir, sans-serif'],
  ['Futura', 'Futura, "Trebuchet MS", sans-serif'],
  ['DIN Alternate', '"DIN Alternate", "DIN Condensed", sans-serif'],
  ['Menlo (mono)', 'Menlo, Monaco, monospace'],
  ['Courier New', '"Courier New", monospace'],
  ['Georgia', 'Georgia, serif'],
  ['Impact', 'Impact, "Arial Black", sans-serif'],
];
const WEIGHTS = ['300', '400', '500', '600', '700', '800', '900'];
const ALIGN = [
  ['left', '⇤', 'Align left'],
  ['hcenter', '↔', 'Center horizontally'],
  ['right', '⇥', 'Align right'],
  ['top', '⤒', 'Align top'],
  ['vcenter', '↕', 'Center vertically'],
  ['bottom', '⤓', 'Align bottom'],
];
const TYPE_ICONS = { text: 'T', rect: '▭', circle: '◯', hands: '⏲', image: '▣' };

// Tiny DOM helper: h('div', { class: 'x', onclick }, child, ...)
const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
};

const section = (title, ...children) => h('section', { class: 'panel' }, h('h2', {}, title), ...children);
const row = (...children) => h('div', { class: 'row' }, ...children);
const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);

const numberInput = (value, onChange, { min, max, step = 1 } = {}) =>
  h('input', {
    type: 'number',
    value,
    min,
    max,
    step,
    oninput: (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v)) onChange(v);
    },
  });

const colorInput = (value, onChange) =>
  h(
    'div',
    { class: 'color' },
    h('input', { type: 'color', value, oninput: (e) => onChange(e.target.value) }),
    h(
      'div',
      { class: 'swatches' },
      SWATCHES.map((c) =>
        h('button', { class: `swatch${c === value ? ' active' : ''}`, style: `background:${c}`, title: c, onclick: () => onChange(c, true) }),
      ),
    ),
  );

const selectInput = (value, options, onChange) =>
  h(
    'select',
    { onchange: (e) => onChange(e.target.value) },
    options.map(([label, v]) => h('option', { value: v, selected: v === value }, label)),
  );

const createSidebar = ({ root, store, actions, onSend, onDownload, bluetoothSupported }) => {
  const live = { source: 'sidebar' }; // edits from inputs: do not rebuild the sidebar (keeps focus)

  const sendPanel = (state) => {
    const { busy, progress, label, log } = state.send;
    return h(
      'div',
      { class: 'send' },
      h('div', { class: 'brand' }, h('div', { class: 'logo' }), h('div', {}, h('strong', {}, 'Watchface Studio'), h('small', {}, 'W11 Pro · 410×480'))),
      row(
        h(
          'button',
          {
            class: 'primary',
            disabled: busy || !bluetoothSupported,
            title: bluetoothSupported ? 'Connects to the watch over Web Bluetooth and uploads' : 'Web Bluetooth unavailable (use Chrome or Edge)',
            onclick: onSend,
          },
          busy ? 'Sending…' : 'Send to watch',
        ),
        h('button', { disabled: busy, onclick: onDownload, title: 'Downloads the .bin file to use with npm run ble:push' }, 'Download .bin'),
      ),
      busy || progress > 0
        ? h('div', { class: 'progress' }, h('div', { class: 'bar', style: `width:${Math.round(progress * 100)}%` }), h('small', {}, label))
        : null,
      log.length ? h('details', { class: 'log' }, h('summary', {}, `Log (${log.length})`), h('pre', {}, log.slice(-15).join('\n'))) : null,
    );
  };

  const addPanel = () =>
    section(
      'Add',
      h(
        'div',
        { class: 'grid-buttons' },
        h('button', { onclick: () => actions.add('text', { name: 'Time', template: '{hour}:{minute}', fontSize: 96, fontWeight: '700' }) }, '🕐 Time'),
        h('button', { onclick: () => actions.add('text', { name: 'Date', template: '{weekday} {day}', fontSize: 32 }) }, '📅 Date'),
        h('button', { onclick: () => actions.add('text', { name: 'Battery', template: '{battery_level}%', fontSize: 28 }) }, '🔋 Battery'),
        h('button', { onclick: () => actions.add('text', { name: 'Steps', template: '{steps}', fontSize: 28 }) }, '👟 Steps'),
        h('button', { onclick: () => actions.add('text', { name: 'Heart rate', template: '{heart_rate} bpm', fontSize: 28, color: '#ff453a' }) }, '❤️ BPM'),
        h('button', { onclick: () => actions.add('text', { name: 'SpO2', template: 'SpO2 {spo2}%', fontSize: 28, color: '#64d2ff' }) }, '🫁 SpO2'),
        h('button', { onclick: () => actions.add('text', { name: 'Calories', template: '{calories} kcal', fontSize: 28, color: '#ff9f0a' }) }, '🔥 Calories'),
        h('button', { onclick: () => actions.add('text', { name: 'Distance', template: '{distance} {distance_unit}', fontSize: 28 }) }, '📍 Distance'),
        h('button', { onclick: () => actions.add('text', { name: 'Temperature', template: '{temperature}°', fontSize: 32 }) }, '🌡️ Weather'),
        h('button', { onclick: () => actions.add('text', { name: 'AM/PM', template: '{ampm}', fontSize: 24 }) }, '☀️ AM/PM'),
        h('button', { onclick: () => actions.add('text', { name: 'Seconds', template: '{second}', fontSize: 32 }) }, '⏱ Seconds'),
        h('button', { onclick: () => actions.add('text', { name: 'Numeric date', template: '{month_num}/{day}', fontSize: 28 }) }, '🗓 Month/Day'),
        h('button', { onclick: () => actions.add('text') }, 'T Text'),
        h('button', { onclick: () => actions.add('rect') }, '▭ Rectangle'),
        h('button', { onclick: () => actions.add('circle') }, '◯ Circle'),
        h(
          'button',
          {
            onclick: () => {
              if (store.get().design.elements.some((e) => e.type === 'hands')) return alert('There is already a set of hands.');
              actions.add('hands', { x: 0, y: 0 });
            },
          },
          '⏲ Hands',
        ),
        h(
          'label',
          { class: 'button' },
          '▣ Image',
          h('input', {
            type: 'file',
            accept: 'image/*',
            hidden: true,
            onchange: (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                const img = new Image();
                img.onload = () => {
                  const k = Math.min(1, 200 / Math.max(img.width, img.height));
                  actions.add('image', { name: file.name, src: reader.result, w: Math.round(img.width * k), h: Math.round(img.height * k) });
                };
                img.src = reader.result;
              };
              reader.readAsDataURL(file);
            },
          }),
        ),
      ),
    );

  const templatesPanel = (state) =>
    section(
      'Templates',
      h(
        'div',
        { class: 'templates' },
        TEMPLATES.map((t) =>
          h(
            'button',
            {
              title: t.description,
              onclick: () => {
                if (state.design.elements.length && !confirm(`Replace the current design with the "${t.name}" template?`)) return;
                actions.loadDesign(t.build());
              },
            },
            h('strong', {}, t.name),
            h('small', {}, t.description),
          ),
        ),
      ),
    );

  const paramChips = (el, templateInput) =>
    h(
      'div',
      { class: 'chips' },
      Object.entries(PARAMS).map(([key, p]) =>
        h(
          'button',
          {
            class: `chip${p.verified ? '' : ' beta'}`,
            title: `${p.label}${p.verified ? ' (tested on the watch)' : ' (code seen in store dials, not tested yet)'}`,
            onclick: () => {
              const token = `{${key}}`;
              const input = templateInput;
              const start = input.selectionStart ?? input.value.length;
              const end = input.selectionEnd ?? input.value.length;
              const value = input.value.slice(0, start) + token + input.value.slice(end);
              actions.patch(el.id, { template: value });
            },
          },
          `{${key}}`,
        ),
      ),
    );

  const positionFields = (el) =>
    row(
      field('X', numberInput(el.x, (v) => actions.patch(el.id, { x: v }, live))),
      field('Y', numberInput(el.y, (v) => actions.patch(el.id, { y: v }, live))),
    );

  const textProps = (el) => {
    const templateInput = h('input', {
      type: 'text',
      value: el.template,
      spellcheck: 'false',
      oninput: (e) => actions.patch(el.id, { template: e.target.value }, live),
    });
    return [
      field('Text (use {parameters})', templateInput),
      paramChips(el, templateInput),
      row(
        field('Font', selectInput(el.fontFamily, FONTS, (v) => actions.patch(el.id, { fontFamily: v }))),
        field('Weight', selectInput(el.fontWeight, WEIGHTS.map((w) => [w, w]), (v) => actions.patch(el.id, { fontWeight: v }))),
      ),
      row(
        field('Size', numberInput(el.fontSize, (v) => actions.patch(el.id, { fontSize: Math.max(6, v) }, live), { min: 6, max: 300 })),
        field('Spacing', numberInput(el.letterSpacing, (v) => actions.patch(el.id, { letterSpacing: v }, live), { min: -20, max: 60 })),
      ),
      field('Color', colorInput(el.color, (c, rebuild) => actions.patch(el.id, { color: c }, rebuild ? {} : live))),
    ];
  };

  const shapeProps = (el) => [
    el.type === 'rect'
      ? row(
          field('Width', numberInput(el.w, (v) => actions.patch(el.id, { w: Math.max(1, v) }, live), { min: 1 })),
          field('Height', numberInput(el.h, (v) => actions.patch(el.id, { h: Math.max(1, v) }, live), { min: 1 })),
          field('Radius', numberInput(el.radius, (v) => actions.patch(el.id, { radius: Math.max(0, v) }, live), { min: 0 })),
        )
      : field('Diameter', numberInput(el.w, (v) => actions.patch(el.id, { w: Math.max(1, v) }, live), { min: 1 })),
    h(
      'label',
      { class: 'check' },
      h('input', { type: 'checkbox', checked: el.filled !== false, onchange: (e) => actions.patch(el.id, { filled: e.target.checked }) }),
      'Filled',
    ),
    field('Color', colorInput(el.color, (c, rebuild) => actions.patch(el.id, { color: c }, rebuild ? {} : live))),
    field('Border (px)', numberInput(el.strokeWidth, (v) => actions.patch(el.id, { strokeWidth: Math.max(0, v) }, live), { min: 0 })),
    el.strokeWidth > 0 ? field('Border color', colorInput(el.strokeColor, (c, rebuild) => actions.patch(el.id, { strokeColor: c }, rebuild ? {} : live))) : null,
  ];

  const handsProps = (el) => [
    ...['hour', 'minute', 'second'].map((k) =>
      h(
        'fieldset',
        {},
        h('legend', {}, { hour: 'Hour', minute: 'Minute', second: 'Second' }[k]),
        k === 'second'
          ? h(
              'label',
              { class: 'check' },
              h('input', { type: 'checkbox', checked: el.second.show !== false, onchange: (e) => actions.patchDeep(el.id, 'second', { show: e.target.checked }) }),
              'Show',
            )
          : null,
        row(
          field('Length', numberInput(el[k].length, (v) => actions.patchDeep(el.id, k, { length: Math.max(4, Math.min(240, v)) }, live), { min: 4, max: 240 })),
          field('Width', numberInput(el[k].width, (v) => actions.patchDeep(el.id, k, { width: Math.max(1, Math.min(40, v)) }, live), { min: 1, max: 40 })),
        ),
        field('Color', colorInput(el[k].color, (c, rebuild) => actions.patchDeep(el.id, k, { color: c }, rebuild ? {} : live))),
      ),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Center cap'),
      field('Size', numberInput(el.cap.size, (v) => actions.patchDeep(el.id, 'cap', { size: Math.max(0, v) }, live), { min: 0, max: 60 })),
      field('Color', colorInput(el.cap.color, (c, rebuild) => actions.patchDeep(el.id, 'cap', { color: c }, rebuild ? {} : live))),
    ),
    h('p', { class: 'note' }, 'Hands rotate around the screen center (205, 240).'),
  ];

  const imageProps = (el) => [
    row(
      field('Width', numberInput(el.w, (v) => actions.patch(el.id, { w: Math.max(1, v), h: Math.max(1, Math.round((v * el.h) / el.w)) }, live), { min: 1 })),
      field('Height', numberInput(el.h, (v) => actions.patch(el.id, { h: Math.max(1, v), w: Math.max(1, Math.round((v * el.w) / el.h)) }, live), { min: 1 })),
    ),
  ];

  const selectionPanel = (state) => {
    const sel = selected(state);
    if (!sel.length) {
      return section(
        'Background',
        field('Background color', colorInput(state.design.background.color, (c, rebuild) => actions.setBackground({ color: c }, rebuild ? {} : live))),
        h('p', { class: 'note' }, 'Click an element to edit it. Drag on empty space to select several.'),
      );
    }
    if (sel.length > 1) {
      return section(`${sel.length} elements selected`, h('p', { class: 'note' }, 'Use Arrange to align or group them.'));
    }
    const el = sel[0];
    const body = {
      text: textProps,
      rect: shapeProps,
      circle: shapeProps,
      hands: handsProps,
      image: imageProps,
    }[el.type](el);
    return section(
      'Element',
      field(
        'Name',
        h('input', { type: 'text', value: el.name || '', oninput: (e) => actions.patch(el.id, { name: e.target.value }, live) }),
      ),
      el.type !== 'hands' ? positionFields(el) : null,
      ...body,
    );
  };

  const arrangePanel = (state) => {
    const sel = selected(state);
    const n = sel.length;
    const grouped = sel.some((e) => e.groupId);
    return section(
      'Arrange',
      h(
        'div',
        { class: 'align' },
        ALIGN.map(([edge, icon, title]) =>
          h('button', { title: `${title}${n === 1 || (grouped && new Set(sel.map((e) => e.groupId)).size === 1) ? ' (on screen)' : ''}`, disabled: !n, onclick: () => actions.align(edge) }, icon),
        ),
      ),
      row(
        h('button', { disabled: n < 2, onclick: actions.group, title: '⌘G' }, 'Group'),
        h('button', { disabled: !grouped, onclick: actions.ungroup, title: '⇧⌘G' }, 'Ungroup'),
      ),
      row(
        h('button', { disabled: !n, onclick: () => actions.reorder(true) }, 'Bring to front'),
        h('button', { disabled: !n, onclick: () => actions.reorder(false) }, 'Send to back'),
      ),
      row(
        h('button', { disabled: !n, onclick: actions.duplicate, title: '⌘D' }, 'Duplicate'),
        h('button', { class: 'danger', disabled: !n, onclick: actions.remove, title: 'Delete' }, 'Remove'),
      ),
    );
  };

  const gridPanel = (state) =>
    section(
      'Grid',
      row(
        field('Step (px)', numberInput(state.grid.size, (v) => actions.setGrid({ size: Math.max(2, Math.min(100, v)) }), { min: 2, max: 100 })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.grid.show, onchange: (e) => actions.setGrid({ show: e.target.checked }) }), 'Show'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.grid.snap, onchange: (e) => actions.setGrid({ snap: e.target.checked }) }), 'Snap'),
      ),
      h('p', { class: 'note' }, 'Hold Alt while dragging to disable snapping. Shift+arrows move one grid step.'),
    );

  const layersPanel = (state) => {
    const els = [...state.design.elements].reverse();
    const groupColors = new Map();
    const palette = ['#bf5af2', '#64d2ff', '#32d74b', '#ff9f0a', '#ff375f'];
    return section(
      'Layers',
      h(
        'ul',
        { class: 'layers' },
        els.map((el) => {
          if (el.groupId && !groupColors.has(el.groupId)) groupColors.set(el.groupId, palette[groupColors.size % palette.length]);
          const b = boundsOf(el);
          const off = b.x < 0 || b.y < 0 || b.x + b.w > SCREEN.w || b.y + b.h > SCREEN.h;
          return h(
            'li',
            {
              class: state.selection.includes(el.id) ? 'active' : '',
              onclick: (e) => actions.select([el.id], { additive: e.shiftKey }),
            },
            h('span', { class: 'group-mark', style: el.groupId ? `background:${groupColors.get(el.groupId)}` : '' }),
            h('span', { class: 'icon' }, TYPE_ICONS[el.type]),
            h('span', { class: 'name' }, el.name || el.type, el.type === 'text' ? h('small', {}, el.template) : null),
            off ? h('span', { class: 'warn', title: 'Partly off screen' }, '⚠') : null,
            h('button', { class: 'mini', title: 'Move up', onclick: (e) => (e.stopPropagation(), actions.step(el.id, 1)) }, '↑'),
            h('button', { class: 'mini', title: 'Move down', onclick: (e) => (e.stopPropagation(), actions.step(el.id, -1)) }, '↓'),
          );
        }),
      ),
      h(
        'button',
        {
          class: 'link',
          onclick: () => {
            if (confirm('Delete the current design and go back to the example?')) actions.reset();
          },
        },
        'Reset to the example',
      ),
    );
  };

  const render = (state) => {
    const scroll = root.scrollTop;
    root.replaceChildren(sendPanel(state), templatesPanel(state), addPanel(), selectionPanel(state), arrangePanel(state), gridPanel(state), layersPanel(state));
    root.scrollTop = scroll;
  };

  // Progress updates only touch the send panel.
  store.subscribe((state, meta) => {
    if (meta.source === 'sidebar') return;
    if (meta.source === 'send') root.firstChild.replaceWith(sendPanel(state));
    else render(state);
  });
  render(store.get());
};

export { createSidebar };
