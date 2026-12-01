// Lists nearby BLE devices, or connects to one and dumps its GATT table and notifications.
// Usage (from a terminal whose app has Bluetooth permission, e.g. VS Code's integrated terminal):
//   npm run ble:inspect                       scan 10 s and list devices
//   npm run ble:inspect -- --find             scan, then connect to each nearby device and look for the NJJ service
//   npm run ble:inspect -- --name <name>      connect, list GATT, print notifications for 20 s
//   npm run ble:inspect -- --id <uuid> [--listen <seconds>]
import { scan, findPeripheral, describeProps, parseCommonArgs } from './lib/ble.js';
import { SERVICE_UUID, describeFrame, toHex } from './lib/protocol.js';

const PROBE_MIN_RSSI = -85;
const PROBE_TIMEOUT_MS = 8000;

const printDevice = (p) => {
  const a = p.advertisement;
  const services = (a.serviceUuids || []).join(',');
  const mfr = a.manufacturerData ? toHex(a.manufacturerData).slice(0, 24) : '';
  console.log(`${p.id}  rssi=${p.rssi}  name=${JSON.stringify(a.localName || '')}  services=${services}  mfr=${mfr}`);
};

const scanSorted = async () => {
  console.log('Scanning 10 s...');
  const devices = await scan(10000);
  return devices.sort((x, y) => y.rssi - x.rssi);
};

const listDevices = async () => (await scanSorted()).forEach(printDevice);

const withTimeout = (promise, ms, label) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timeout`)), ms))]);

// Connects to each nearby connectable device and reports which ones expose the NJJ service.
const findNjj = async () => {
  const candidates = (await scanSorted()).filter((p) => p.connectable !== false && p.rssi >= PROBE_MIN_RSSI);
  console.log(`Probing ${candidates.length} devices with rssi >= ${PROBE_MIN_RSSI}...`);
  for (const p of candidates) {
    try {
      await withTimeout(p.connectAsync(), PROBE_TIMEOUT_MS, 'connect');
      const services = await withTimeout(p.discoverServicesAsync([]), PROBE_TIMEOUT_MS, 'discover');
      const isNjj = services.some((s) => s.uuid === SERVICE_UUID);
      console.log(`${p.id}  rssi=${p.rssi}  services=${services.map((s) => s.uuid).join(',')}${isNjj ? '  <== NJJ WATCH' : ''}`);
    } catch (err) {
      console.log(`${p.id}  rssi=${p.rssi}  ${err.message}`);
    } finally {
      await p.disconnectAsync().catch((err) => console.error(`disconnect ${p.id}: ${err.message}`));
    }
  }
};

const inspect = async (args) => {
  const peripheral = await findPeripheral({ id: args.id, name: args.name });
  console.log(`Connecting to ${peripheral.id} (${peripheral.advertisement.localName || 'no name'})...`);
  await peripheral.connectAsync();
  console.log(`Connected. mtu=${peripheral.mtu ?? 'unknown'}`);

  const { services } = await peripheral.discoverAllServicesAndCharacteristicsAsync();
  for (const s of services) {
    console.log(`service ${s.uuid}${s.uuid === SERVICE_UUID ? '  <== NJJ' : ''}`);
    for (const c of s.characteristics) console.log(`  char ${c.uuid}  [${describeProps(c)}]`);
  }

  const njj = services.find((s) => s.uuid === SERVICE_UUID);
  if (!njj) throw new Error(`NJJ service ${SERVICE_UUID} not found`);
  for (const c of njj.characteristics.filter((ch) => ch.properties.some((p) => p === 'notify' || p === 'indicate'))) {
    c.on('data', (data) => console.log(`${new Date().toISOString().slice(11, 23)} rx ${c.uuid}: ${describeFrame(data)}`));
    await c.subscribeAsync();
    console.log(`Subscribed to ${c.uuid}`);
  }

  const seconds = Number(args.listen || 20);
  console.log(`Listening ${seconds} s...`);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  await peripheral.disconnectAsync();
};

const main = async () => {
  const args = parseCommonArgs(process.argv.slice(2));
  if (args.id || args.name) await inspect(args);
  else if (args.find) await findNjj();
  else await listDevices();
  process.exit(0);
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
