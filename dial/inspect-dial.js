// Prints a BCSDIAL file's tables and exports every image as PNG into <file>.render/.
// Usage: npm run dial:inspect -- <dial.bin>
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDial, decodeImage } from './lib/bcsdial.js';
import { encodePng } from './lib/png.js';

const main = async () => {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: npm run dial:inspect -- <dial.bin>');
  const dial = parseDial(await readFile(file));
  const { header, elements, images } = dial;

  console.log('Header', { ...header, dataStart: `0x${dial.dataStart.toString(16)}` });
  console.table(elements);
  console.table(images);

  const outDir = `${file}.render`;
  await mkdir(outDir, { recursive: true });
  for (const [i, img] of images.entries()) {
    try {
      const rgba = decodeImage(dial, i);
      const name = `img${String(i).padStart(3, '0')}_${img.w}x${img.h}_f${img.format}.png`;
      await writeFile(path.join(outDir, name), encodePng(rgba, img.w, img.h));
    } catch (err) {
      console.warn(`image ${i}: ${err.message}`);
    }
  }
  console.log(`PNGs in ${outDir}/`);
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
