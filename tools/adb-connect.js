// Wireless adb helper (Android 11+).
// Pair once:   npm run adb:connect -- pair <ip:pairPort> <pairingCode>
// Connect:     npm run adb:connect -- <ip:connectPort>
// Note: the pairing port and the connect port shown on the phone are different.
import { adb, listDevices } from './lib/adb.js';

const usage = () => {
  console.error('Usage:\n  npm run adb:connect -- pair <ip:pairPort> <code>\n  npm run adb:connect -- <ip:connectPort>');
  process.exit(1);
};

const main = async () => {
  const [first, second, third] = process.argv.slice(2);
  if (!first) usage();

  if (first === 'pair') {
    if (!second || !third) usage();
    console.log(await adb(['pair', second, third]));
    console.log('Paired. Now run with the connect address shown under "Wireless debugging".');
    return;
  }

  const out = await adb(['connect', first]);
  console.log(out);
  if (!/connected to/.test(out)) throw new Error(`adb connect did not succeed: ${out}`);
  console.log('Devices:', (await listDevices()).join(', '));
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
