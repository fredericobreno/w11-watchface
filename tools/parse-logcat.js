// Extracts NJJ BLE frames from a Mactive logcat dump.
//   tx: "NJJ_BLE ... writeCharacteristic for <addr>: service = 0x<uuid>, character = 0x<uuid>, value = 0x<hex>"
//   rx: "njjLog ... 有通知数据 value 长度=<n>   value =<hex>"   (notification data)
// Usage: npm run logcat:parse -- <logcat.txt> [--from HH:MM:SS] [--to HH:MM:SS]
// Writes <logcat>.frames.jsonl and prints a per-command summary.
import { readFile, writeFile } from 'node:fs/promises';

const TX_RE = /^(\d\d-\d\d) (\d\d:\d\d:\d\d\.\d+).*NJJ_BLE\s*: writeCharacteristic for ([0-9A-F:]+): service = 0x([0-9a-f-]+), character = 0x([0-9a-f-]+), value = 0x([0-9A-F]*)/i;
const RX_RE = /^(\d\d-\d\d) (\d\d:\d\d:\d\d\.\d+).*有通知数据 value 长度=(\d+)\s+value =([0-9A-F]*)/i;

const sum8 = (buf) => buf.reduce((acc, b) => (acc + b) & 0xff, 0);

// NJJ frame: BC <cmd> <flag> <len> <payload...> <sum8(payload)>
const decodeFrame = (buf) => {
  if (buf.length < 5 || buf[0] !== 0xbc) return { valid: false };
  const len = buf[3];
  const payload = buf.subarray(4, 4 + len);
  const checksum = buf[4 + len];
  return {
    valid: buf.length === len + 5 && checksum === sum8(payload),
    cmd: buf[1],
    flag: buf[2],
    len,
    payload,
  };
};

const parseArgs = (argv) => {
  const args = { file: null, from: null, to: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--from') args.from = argv[++i];
    else if (argv[i] === '--to') args.to = argv[++i];
    else args.file = argv[i];
  }
  if (!args.file) {
    console.error('Usage: npm run logcat:parse -- <logcat.txt> [--from HH:MM:SS] [--to HH:MM:SS]');
    process.exit(1);
  }
  return args;
};

const main = async () => {
  const { file, from, to } = parseArgs(process.argv.slice(2));
  const text = await readFile(file, 'utf8');
  const frames = [];

  for (const line of text.split('\n')) {
    const tx = line.match(TX_RE);
    const rx = !tx && line.match(RX_RE);
    if (!tx && !rx) continue;
    const time = (tx || rx)[2];
    if ((from && time < from) || (to && time > to)) continue;
    const hex = tx ? tx[6] : rx[4];
    const buf = Buffer.from(hex, 'hex');
    const frame = decodeFrame(buf);
    frames.push({
      time,
      dir: tx ? 'tx' : 'rx',
      ...(tx ? { addr: tx[3], service: tx[4], characteristic: tx[5] } : {}),
      size: buf.length,
      hex,
      valid: frame.valid,
      cmd: frame.cmd !== undefined ? `0x${frame.cmd.toString(16).padStart(2, '0')}` : undefined,
      flag: frame.flag,
      payload: frame.payload ? frame.payload.toString('hex') : undefined,
    });
  }

  const out = `${file.replace(/\.txt$/, '')}.frames.jsonl`;
  await writeFile(out, frames.map((f) => JSON.stringify(f)).join('\n') + '\n');

  const summary = new Map();
  for (const f of frames) {
    const key = `${f.dir} ${f.valid ? f.cmd : 'raw'} ${f.characteristic?.slice(4, 8) ?? ''}`.trim();
    const s = summary.get(key) || { count: 0, bytes: 0, first: f.time, last: f.time, sample: f.hex.slice(0, 48) };
    s.count++;
    s.bytes += f.size;
    s.last = f.time;
    summary.set(key, s);
  }
  console.log(`${frames.length} frames (${frames.filter((f) => !f.valid).length} not NJJ-framed) -> ${out}\n`);
  console.log('dir cmd char'.padEnd(22), 'count'.padStart(6), 'bytes'.padStart(9), ' first        last          sample');
  [...summary]
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .forEach(([k, s]) => console.log(k.padEnd(22), String(s.count).padStart(6), String(s.bytes).padStart(9), ` ${s.first} ${s.last} ${s.sample}`));
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
