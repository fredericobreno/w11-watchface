// Streams the Mactive app's logcat (by app uid, survives app restarts) to re/captures/<timestamp>[-label]/logcat.txt.
// Stop with Ctrl+C (or SIGTERM); then run `npm run logcat:parse -- <file>`.
// Usage: npm run logcat:capture [-- <label>]   (ADB_SERIAL env selects a device)
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { adb, pickDevice } from './lib/adb.js';

const PACKAGE = 'com.njj.mactivepro';
const ROOT = path.resolve(import.meta.dirname, '..');

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

const getUid = async (serial) => {
  const out = await adb(['shell', 'pm', 'list', 'packages', '-U', PACKAGE], serial);
  const uid = out.match(new RegExp(`package:${PACKAGE.replace(/\./g, '\\.')} uid:(\\d+)`))?.[1];
  if (!uid) throw new Error(`Could not find uid for ${PACKAGE}: ${out}`);
  return uid;
};

const main = async () => {
  const label = process.argv[2];
  const serial = await pickDevice(process.env.ADB_SERIAL);
  const uid = await getUid(serial);
  const outDir = path.join(ROOT, 're', 'captures', label ? `${stamp()}-${label}` : stamp());
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, 'logcat.txt');
  const out = createWriteStream(file);

  // -T 1: start at the newest entry instead of dumping the whole ring buffer.
  const child = spawn('adb', ['-s', serial, 'logcat', '-v', 'threadtime', '-T', '1', `--uid=${uid}`]);
  let lines = 0;
  child.stdout.on('data', (chunk) => {
    out.write(chunk);
    lines += chunk.toString().split('\n').length - 1;
  });
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));
  child.on('exit', (code) => {
    out.end();
    console.log(`\nlogcat exited (${code}). ${lines} lines -> ${path.relative(ROOT, file)}`);
  });

  const stop = () => child.kill('SIGINT');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  console.log(`Capturing uid ${uid} -> ${path.relative(ROOT, file)} (Ctrl+C to stop)`);
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
