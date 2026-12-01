// NJJ watch BLE protocol (W11 Pro, Realtek "old protocol"). Pure Uint8Array so it can be reused in the browser.
// See docs/PROTOCOL.md for how each frame was derived.

const SERVICE_UUID = '000001ff3c17d2938e4814fe2e4da212';
const WRITE_UUID = 'ff02';

const FLAG = { QUERY: 0x01, SET: 0x02, RESPONSE: 0x03 };
const CMD = {
  STATUS: 0x48,
  STEPS: 0x51,
  ERASE_PROGRESS: 0x72,
  DIAL_START: 0xc8,
  DIAL_DATA: 0xc9,
  DIAL_RESULT: 0xca,
  UNKNOWN_D1: 0xd1,
};

const DIAL_MAGIC = 'BCSDIAL';
const DEFAULT_CHUNK = 230;

const sum8 = (bytes) => bytes.reduce((acc, b) => (acc + b) & 0xff, 0);

// Frame: BC <cmd> <flag> <len> <payload> <sum8(payload)>
const buildFrame = (cmd, flag, payload = []) => {
  const body = Uint8Array.from(payload);
  if (body.length > 0xff) throw new Error(`Payload too long: ${body.length}`);
  return Uint8Array.from([0xbc, cmd, flag, body.length, ...body, sum8(body)]);
};

const parseFrame = (bytes) => {
  const b = Uint8Array.from(bytes);
  if (b.length < 5 || b[0] !== 0xbc) return null;
  const len = b[3];
  const payload = b.subarray(4, 4 + len);
  return {
    cmd: b[1],
    flag: b[2],
    payload,
    valid: b.length === len + 5 && b[4 + len] === sum8(payload),
  };
};

const u16le = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32le = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const readU16le = (b, o) => b[o] | (b[o + 1] << 8);

// Start dial push: type 0x01, total size u32 LE, packet count u16 LE.
const buildDialStart = (size, packetCount, type = 0x01) =>
  buildFrame(CMD.DIAL_START, FLAG.SET, [type, ...u32le(size), ...u16le(packetCount)]);

// Dial data packet: packet index u16 LE + up to 230 file bytes. Found by probing framings (docs/PROTOCOL.md):
// the watch then reports DIAL_RESULT [status, last received index u16 LE] (status 01 = waiting,
// 06 = bad packet, 00 = done); raw chunks without this frame are ignored.
const buildDialData = (index, chunk) => buildFrame(CMD.DIAL_DATA, FLAG.SET, [...u16le(index), ...chunk]);

// "发送结束包" (end packet) sent by the app after the watch reports the result.
const buildDialEnd = () => buildFrame(CMD.DIAL_RESULT, FLAG.SET, [0x05]);

const isDialFile = (bytes) => new TextDecoder().decode(Uint8Array.from(bytes).subarray(0, DIAL_MAGIC.length)) === DIAL_MAGIC;

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const describeFrame = (bytes) => {
  const f = parseFrame(bytes);
  if (!f) return `raw ${toHex(bytes)}`;
  const base = `cmd=0x${f.cmd.toString(16)} flag=${f.flag} payload=${toHex(f.payload)}${f.valid ? '' : ' (bad checksum)'}`;
  if (f.cmd === CMD.ERASE_PROGRESS && f.payload.length >= 2) return `${base} erase remaining=${readU16le(f.payload, 0)}`;
  if (f.cmd === CMD.STEPS && f.payload.length >= 4) return `${base} steps=${readU16le(f.payload, 0)}`;
  return base;
};

export {
  SERVICE_UUID,
  WRITE_UUID,
  FLAG,
  CMD,
  DEFAULT_CHUNK,
  sum8,
  buildFrame,
  parseFrame,
  buildDialStart,
  buildDialData,
  buildDialEnd,
  isDialFile,
  toHex,
  describeFrame,
};
