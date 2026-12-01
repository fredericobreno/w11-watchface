// Pushes a BCSDIAL watchface file to the watch over BLE, replaying the Mactive app's sequence:
//   tx DIAL_START(size, count) -> rx ERASE_PROGRESS n..0 -> rx DIAL_START echo -> tx DIAL_DATA(index, 230 B)...
//   -> rx DIAL_RESULT -> tx DIAL_END
// Usage (from a terminal whose app has Bluetooth permission, e.g. VS Code):
//   npm run ble:push -- <file.bin> --name <name> | --id <uuid> [--chunk 230] [--delay 20] [--force]
// ff02 only supports write-without-response and noble's macOS binding has no flow control for it,
// so chunks are paced with --delay (ms) to avoid CoreBluetooth dropping queued packets.
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { findPeripheral, parseCommonArgs } from './lib/ble.js';
import {
  SERVICE_UUID,
  WRITE_UUID,
  CMD,
  FLAG,
  DEFAULT_CHUNK,
  buildDialStart,
  buildDialData,
  buildDialEnd,
  parseFrame,
  isDialFile,
  toHex,
  describeFrame,
} from './lib/protocol.js';

const ERASE_TIMEOUT_MS = 60000;
const RESULT_TIMEOUT_MS = 30000;
const DEFAULT_DELAY_MS = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const log = (msg) => console.log(`${new Date().toISOString().slice(11, 23)} ${msg}`);

// Resolves with the first notification frame matching predicate, rejects on timeout.
const waitForFrame = (frames, predicate, timeoutMs, label) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      frames.off('frame', handler);
      reject(new Error(`Timeout waiting for ${label}`));
    }, timeoutMs);
    const handler = (f) => {
      if (!predicate(f)) return;
      clearTimeout(timer);
      frames.off('frame', handler);
      resolve(f);
    };
    frames.on('frame', handler);
  });

const main = async () => {
  const args = parseCommonArgs(process.argv.slice(2));
  const file = args._[0];
  if (!file) throw new Error('Usage: npm run ble:push -- <file.bin> --name <name> | --id <uuid> [--chunk 230] [--delay 20]');

  const data = await readFile(file);
  if (!isDialFile(data) && !args.force) throw new Error(`${file} does not start with BCSDIAL (use --force to send anyway)`);
  const chunkSize = Number(args.chunk || DEFAULT_CHUNK);
  const delayMs = Number(args.delay ?? DEFAULT_DELAY_MS);
  const packetCount = Math.ceil(data.length / chunkSize);
  log(`File ${file}: ${data.length} bytes, ${packetCount} packets of ${chunkSize}, ${delayMs} ms between packets`);

  const peripheral = await findPeripheral({ id: args.id, name: args.name });
  log(`Connecting to ${peripheral.id}...`);
  await peripheral.connectAsync();
  log(`Connected. mtu=${peripheral.mtu ?? 'unknown'}`);

  const cleanup = async () => {
    try {
      await peripheral.disconnectAsync();
    } catch (err) {
      console.error(`Disconnect failed: ${err.message}`);
    }
  };

  try {
    const { characteristics } = await peripheral.discoverSomeServicesAndCharacteristicsAsync([SERVICE_UUID], []);
    const writer = characteristics.find((c) => c.uuid === WRITE_UUID);
    if (!writer) throw new Error(`Write characteristic ${WRITE_UUID} not found`);
    const withoutResponse = !writer.properties.includes('write');
    log(`${WRITE_UUID} properties [${writer.properties.join(',')}] -> ${withoutResponse ? 'write without response' : 'write with response'}`);
    if (peripheral.mtu && chunkSize + 7 > peripheral.mtu - 3) { // + BC frame (5) + index (2)
      throw new Error(`Chunk ${chunkSize} > mtu-3 (${peripheral.mtu - 3}). Use --chunk ${peripheral.mtu - 3}`);
    }

    // Notifications as an event stream of parsed frames.
    const frames = new EventEmitter();
    for (const c of characteristics.filter((ch) => ch.properties.includes('notify') || ch.properties.includes('indicate'))) {
      c.on('data', (buf) => {
        log(`rx ${c.uuid} ${describeFrame(buf)}`);
        const f = parseFrame(buf);
        if (f) frames.emit('frame', f);
      });
      await c.subscribeAsync();
      log(`Subscribed ${c.uuid}`);
    }

    const start = buildDialStart(data.length, packetCount);
    const ready = waitForFrame(
      frames,
      (f) => f.cmd === CMD.DIAL_START && f.flag === FLAG.RESPONSE,
      ERASE_TIMEOUT_MS,
      'dial start echo (erase finished)',
    );
    log(`tx ${toHex(start)} (dial start)`);
    await writer.writeAsync(Buffer.from(start), withoutResponse);
    await ready;
    log('Watch ready, sending data...');

    // DIAL_RESULT payload = [status, last received index u16 LE]; non-zero status mid-transfer
    // (01 waiting/timeout, 04, 06 bad packet), so only an all-zero payload counts as the final result.
    const isFinalResult = (f) => f.cmd === CMD.DIAL_RESULT && f.flag === FLAG.RESPONSE && f.payload.every((b) => b === 0);
    const result = waitForFrame(frames, isFinalResult, RESULT_TIMEOUT_MS + packetCount * (delayMs + 30), 'final dial result (0xCA 000000)');
    const t0 = Date.now();
    for (let i = 0; i < packetCount; i++) {
      const chunk = data.subarray(i * chunkSize, (i + 1) * chunkSize);
      await writer.writeAsync(Buffer.from(buildDialData(i, chunk)), withoutResponse);
      if (delayMs > 0) await sleep(delayMs);
      if (i % 50 === 0 || i === packetCount - 1) {
        const pct = (((i + 1) / packetCount) * 100).toFixed(1);
        log(`chunk ${i + 1}/${packetCount} (${pct}%)`);
      }
    }
    log(`Data sent in ${((Date.now() - t0) / 1000).toFixed(1)} s, waiting result...`);

    try {
      const res = await result;
      log(`Final result ${toHex(res.payload)} (OK)`);
    } catch (err) {
      // The 2026-11-30 Mac push never logged a final 000000 (end packet was sent too early) yet the dial applied.
      log(`Warning: ${err.message}. Sending end packet anyway; check the watch.`);
    }
    const end = buildDialEnd();
    log(`tx ${toHex(end)} (end packet)`);
    await writer.writeAsync(Buffer.from(end), withoutResponse);
    await sleep(1000);
  } finally {
    await cleanup();
  }
};

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
