// Ready-made layouts. Each build() returns a design ({ background, elements }) with positions computed
// from the real rendered sizes, so text is centered/aligned exactly. Elements sharing `group` are grouped.
import { SCREEN, boundsOf } from './layout.js';
import { ELEMENT_DEFAULTS } from './store.js';

const FONT = '"Helvetica Neue", Arial, sans-serif';
const MUTED = '#8e8e93';
const CARD = '#1c1c1e';

let probe = 0;
const sizeOf = (el) => {
  const b = boundsOf({ ...el, id: `tpl-size-${probe++}`, x: 0, y: 0 });
  return { w: b.w, h: b.h };
};

const text = (props) => ({ type: 'text', ...ELEMENT_DEFAULTS.text, fontFamily: FONT, ...props });
const rect = (props) => ({ type: 'rect', ...ELEMENT_DEFAULTS.rect, ...props });
const circle = (props) => ({ type: 'circle', ...ELEMENT_DEFAULTS.circle, ...props });

const centerX = (el) => Math.round((SCREEN.w - sizeOf(el).w) / 2);
const rightAt = (el, right) => Math.round(right - sizeOf(el).w);

// ---- Cards: date/battery bar, big time with small seconds, 2x3 metric cards ----

const metricCard = ({ x, y, w, h, icon, value, unit, color, group }) => {
  const iconEl = text({ name: `${unit} icon`, template: icon, fontSize: 28, fontWeight: '400', group });
  const iconSize = sizeOf(iconEl);
  const valueEl = text({ name: `${unit} value`, template: value, fontSize: 32, fontWeight: '700', color, group });
  const valueSize = sizeOf(valueEl);
  const unitEl = text({ name: unit, template: unit, fontSize: 15, fontWeight: '500', color: MUTED, group });
  const valueX = x + 14 + iconSize.w + 10;
  return [
    rect({ name: `${unit} card`, x, y, w, h, radius: 18, color: CARD, group }),
    { ...iconEl, x: x + 14, y: y + Math.round((h - iconSize.h) / 2) },
    { ...valueEl, x: valueX, y: y + 6 },
    { ...unitEl, x: valueX + 1, y: y + 6 + valueSize.h - 6 },
  ];
};

const cards = () => {
  const header = text({ name: 'Date', template: '{weekday} {month_num}/{day}', fontSize: 26, fontWeight: '600', color: '#ff9f0a', group: 'header' });
  const battery = text({ name: 'Battery', template: '🔋{battery_level}', fontSize: 26, fontWeight: '600', group: 'header' });

  const time = text({ name: 'Time', template: '{hour}:{minute}', fontSize: 104, fontWeight: '700', group: 'time' });
  const seconds = text({ name: 'Seconds', template: '{second}', fontSize: 34, fontWeight: '600', color: MUTED, group: 'time' });
  const ts = sizeOf(time);
  const ss = sizeOf(seconds);
  const timeX = Math.round((SCREEN.w - (ts.w + 8 + ss.w)) / 2);
  const timeY = 52;

  const W = 185;
  const H = 78;
  const cols = [14, 211];
  const rows = [200, 290, 380];
  const metrics = [
    { icon: '❤️', value: '{heart_rate}', unit: 'bpm', color: '#ff453a' },
    { icon: '🫁', value: '{spo2}', unit: 'SpO2 %', color: '#64d2ff' },
    { icon: '👟', value: '{steps}', unit: 'steps', color: '#32d74b' },
    { icon: '🔥', value: '{calories}', unit: 'kcal', color: '#ff9f0a' },
    { icon: '📍', value: '{distance}', unit: 'km', color: '#0a84ff' },
    { icon: '🌡️', value: '{temperature}', unit: '°C weather', color: '#ffd60a' },
  ];

  return {
    background: { color: '#000000' },
    elements: [
      { ...header, x: 20, y: 16 },
      { ...battery, x: rightAt(battery, SCREEN.w - 20), y: 16 },
      { ...time, x: timeX, y: timeY },
      { ...seconds, x: timeX + ts.w + 8, y: timeY + ts.h - ss.h - 14 },
      ...metrics.flatMap((m, i) =>
        metricCard({ ...m, x: cols[i % 2], y: rows[Math.floor(i / 2)], w: W, h: H, group: `card${i}` }),
      ),
    ],
  };
};

// ---- Minimal: thin huge time, date below, small battery ----

const minimal = () => {
  const time = text({ name: 'Time', template: '{hour}:{minute}', fontSize: 128, fontWeight: '300' });
  const date = text({ name: 'Date', template: '{weekday}  {day} {month}', fontSize: 28, fontWeight: '500', color: '#ff9f0a' });
  const battery = text({ name: 'Battery', template: '{battery_level}%', fontSize: 20, fontWeight: '500', color: MUTED });
  const ts = sizeOf(time);
  const timeY = Math.round((SCREEN.h - ts.h) / 2) - 30;
  return {
    background: { color: '#000000' },
    elements: [
      { ...battery, x: centerX(battery), y: 24 },
      { ...time, x: centerX(time), y: timeY },
      { ...date, x: centerX(date), y: timeY + ts.h + 4 },
    ],
  };
};

// ---- Analog: hour dots, hands, date window, heart rate ----

const analog = () => {
  const R = 172;
  const dots = Array.from({ length: 12 }, (_, i) => {
    const big = i % 3 === 0;
    const d = big ? 16 : 8;
    const a = (i * 30 * Math.PI) / 180;
    return circle({
      name: `Mark ${i || 12}`,
      w: d,
      color: big ? '#ffffff' : '#636366',
      x: Math.round(SCREEN.cx + R * Math.sin(a) - d / 2),
      y: Math.round(SCREEN.cy - R * Math.cos(a) - d / 2),
      group: 'dial',
    });
  });
  const date = text({ name: 'Date', template: '{weekday} {day}', fontSize: 22, fontWeight: '600', color: '#ff9f0a' });
  const ds = sizeOf(date);
  const box = { w: ds.w + 20, h: ds.h + 8 };
  const boxX = Math.round(SCREEN.cx - box.w / 2);
  const boxY = 318;
  const hr = text({ name: 'Heart rate', template: '❤️ {heart_rate}', fontSize: 22, fontWeight: '600', color: '#ff453a' });
  return {
    background: { color: '#000000' },
    elements: [
      ...dots,
      rect({ name: 'Date window', x: boxX, y: boxY, w: box.w, h: box.h, radius: 10, color: CARD, group: 'date' }),
      { ...date, x: boxX + 10, y: boxY + 4, group: 'date' },
      { ...hr, x: centerX(hr), y: 128 },
      {
        type: 'hands',
        ...structuredClone(ELEMENT_DEFAULTS.hands),
        hour: { length: 105, width: 12, color: '#ffffff' },
        minute: { length: 158, width: 8, color: '#ffffff' },
        second: { length: 175, width: 3, color: '#ff9f0a', show: true },
        cap: { size: 16, color: '#ff9f0a' },
        x: 0,
        y: 0,
      },
    ],
  };
};

const TEMPLATES = [
  { id: 'cards', name: 'Cards', description: 'Time + 6 metrics in cards', build: cards },
  { id: 'minimal', name: 'Minimal', description: 'Large time and date', build: minimal },
  { id: 'analog', name: 'Analog', description: 'Hands, marks and date', build: analog },
];

export { TEMPLATES };
