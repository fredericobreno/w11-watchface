// Web Bluetooth dial push (Chrome/Edge). Same sequence as sender/push-dial.js.
import {
  CMD,
  FLAG,
  DEFAULT_CHUNK,
  buildDialStart,
  buildDialData,
  buildDialEnd,
  parseFrame,
  toHex,
  describeFrame,
} from '../../sender/lib/protocol.js';

const SERVICE = '000001ff-3c17-d293-8e48-14fe2e4da212';
const WRITE = '0000ff02-0000-1000-8000-00805f9b34fb';
const NOTIFY = '0000ff03-0000-1000-8000-00805f9b34fb';
const ERASE_TIMEOUT_MS = 60000;
const RESULT_TIMEOUT_MS = 30000;
const PACKET_DELAY_MS = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let device = null;
let link = null; // { write, frames: EventTarget }

const isSupported = () => Boolean(navigator.bluetooth);

const openLink = async (log) => {
  if (link && device?.gatt.connected) return link;
  if (!device) {
    device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'Watch' }], optionalServices: [SERVICE] });
    device.addEventListener('gattserverdisconnected', () => {
      link = null;
      log('Relógio desconectado');
    });
  }
  log(`Conectando a ${device.name || device.id}...`);
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(SERVICE);
  const write = await service.getCharacteristic(WRITE);
  const notify = await service.getCharacteristic(NOTIFY);
  const frames = new EventTarget();
  notify.addEventListener('characteristicvaluechanged', (e) => {
    const bytes = new Uint8Array(e.target.value.buffer);
    const frame = parseFrame(bytes);
    if (frame) frames.dispatchEvent(new CustomEvent('frame', { detail: frame }));
    if (frame?.cmd !== CMD.STATUS && frame?.cmd !== CMD.ERASE_PROGRESS) log(`rx ${describeFrame(bytes)}`);
  });
  await notify.startNotifications();
  link = { write, frames };
  log('Conectado');
  return link;
};

const waitForFrame = (frames, predicate, timeoutMs, label) =>
  new Promise((resolve, reject) => {
    const handler = (e) => {
      if (!predicate(e.detail)) return;
      clearTimeout(timer);
      frames.removeEventListener('frame', handler);
      resolve(e.detail);
    };
    const timer = setTimeout(() => {
      frames.removeEventListener('frame', handler);
      reject(new Error(`Tempo esgotado esperando ${label}`));
    }, timeoutMs);
    frames.addEventListener('frame', handler);
  });

// onProgress(fraction, label)
const pushDial = async (bytes, { log, onProgress }) => {
  const { write, frames } = await openLink(log);
  const packetCount = Math.ceil(bytes.length / DEFAULT_CHUNK);
  log(`Enviando ${bytes.length} bytes em ${packetCount} pacotes`);

  const eraseHandler = (e) => {
    const f = e.detail;
    if (f.cmd === CMD.ERASE_PROGRESS) onProgress(0, `Apagando memória (${f.payload[0] | (f.payload[1] << 8)})`);
  };
  frames.addEventListener('frame', eraseHandler);
  const ready = waitForFrame(frames, (f) => f.cmd === CMD.DIAL_START && f.flag === FLAG.RESPONSE, ERASE_TIMEOUT_MS, 'confirmação de início');
  await write.writeValueWithoutResponse(buildDialStart(bytes.length, packetCount));
  try {
    await ready;
  } finally {
    frames.removeEventListener('frame', eraseHandler);
  }

  const done = waitForFrame(
    frames,
    (f) => f.cmd === CMD.DIAL_RESULT && f.flag === FLAG.RESPONSE && f.payload.every((b) => b === 0),
    RESULT_TIMEOUT_MS + packetCount * (PACKET_DELAY_MS + 30),
    'resultado final (0xCA 000000)',
  );
  for (let i = 0; i < packetCount; i++) {
    await write.writeValueWithoutResponse(buildDialData(i, bytes.subarray(i * DEFAULT_CHUNK, (i + 1) * DEFAULT_CHUNK)));
    await sleep(PACKET_DELAY_MS);
    onProgress((i + 1) / packetCount, `Pacote ${i + 1}/${packetCount}`);
  }
  const result = await done;
  log(`Resultado ${toHex(result.payload)} (OK)`);
  await write.writeValueWithoutResponse(buildDialEnd());
  onProgress(1, 'Enviado');
};

export { isSupported, pushDial };
