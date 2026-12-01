// noble helpers. Must run from a terminal app that declares Bluetooth permission (e.g. the VS Code terminal):
// macOS kills processes whose host app lacks NSBluetoothAlwaysUsageDescription.
import noble from '@abandonware/noble';

const waitPoweredOn = () =>
  new Promise((resolve, reject) => {
    if (noble.state === 'poweredOn') return resolve();
    const timer = setTimeout(() => reject(new Error(`Bluetooth not ready (state=${noble.state})`)), 10000);
    noble.on('stateChange', (state) => {
      if (state === 'poweredOn') {
        clearTimeout(timer);
        resolve();
      }
    });
  });

// Scans for `ms` and returns unique peripherals. Later advertisements (e.g. scan responses carrying the
// local name) update the same peripheral object, so read names after the scan ends.
const scan = async (ms) => {
  await waitPoweredOn();
  const found = new Map();
  const handler = (p) => {
    found.set(p.id, p);
  };
  noble.on('discover', handler);
  await noble.startScanningAsync([], true);
  await new Promise((r) => setTimeout(r, ms));
  await noble.stopScanningAsync();
  noble.removeListener('discover', handler);
  return [...found.values()];
};

// Finds a peripheral by noble id (macOS UUID) or by advertised name (case-insensitive substring).
const findPeripheral = async ({ id, name, timeoutMs = 15000 }) => {
  if (!id && !name) throw new Error('Pass --id or --name (run `npm run ble:inspect` to list devices)');
  await waitPoweredOn();
  const matches = (p) =>
    (id && p.id === id.toLowerCase().replace(/-/g, '')) ||
    (name && (p.advertisement.localName || '').toLowerCase().includes(name.toLowerCase()));

  return new Promise((resolve, reject) => {
    const timer = setTimeout(async () => {
      noble.removeListener('discover', handler);
      await noble.stopScanningAsync();
      reject(new Error(`Device not found in ${timeoutMs} ms. Is the phone app disconnected?`));
    }, timeoutMs);
    const handler = async (p) => {
      if (!matches(p)) return;
      clearTimeout(timer);
      noble.removeListener('discover', handler);
      await noble.stopScanningAsync();
      resolve(p);
    };
    noble.on('discover', handler);
    noble.startScanningAsync([], true).catch(reject);
  });
};

const describeProps = (c) => c.properties.join(',');

const parseCommonArgs = (argv) => {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else args[key] = argv[++i];
    } else args._.push(a);
  }
  return args;
};

export { noble, waitPoweredOn, scan, findPeripheral, describeProps, parseCommonArgs };
