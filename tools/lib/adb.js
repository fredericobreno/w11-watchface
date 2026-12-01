import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const run = async (cmd, args, opts = {}) => {
  try {
    const { stdout } = await execFileAsync(cmd, args, { maxBuffer: 64 * 1024 * 1024, ...opts });
    return stdout.trim();
  } catch (err) {
    const detail = (err.stderr || err.stdout || err.message || '').toString().trim();
    throw new Error(`${cmd} ${args.join(' ')} failed: ${detail}`);
  }
};

const adb = (args, serial) => run('adb', serial ? ['-s', serial, ...args] : args);

const listDevices = async () => {
  const out = await adb(['devices']);
  return out
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial);
};

const pickDevice = async (preferred) => {
  const devices = await listDevices();
  if (preferred) {
    if (!devices.includes(preferred)) throw new Error(`Device ${preferred} not connected. Connected: ${devices.join(', ') || 'none'}`);
    return preferred;
  }
  if (devices.length === 0) throw new Error('No adb device connected. Run `npm run adb:connect` first.');
  if (devices.length > 1) throw new Error(`Multiple devices connected (${devices.join(', ')}). Set ADB_SERIAL.`);
  return devices[0];
};

export { run, adb, listDevices, pickDevice };
