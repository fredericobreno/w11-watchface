import { createStore, createActions } from './store.js';
import { createEditor } from './editor.js';
import { createSidebar } from './sidebar.js';
import { compileDesign } from './compile.js';
import { isSupported, pushDial } from './bluetooth.js';
import { setImageLoadHandler } from './layout.js';

const store = createStore();
const actions = createActions(store);

const editor = createEditor({
  store,
  actions,
  stage: document.getElementById('stage'),
  inner: document.getElementById('stage-inner'),
  screen: document.getElementById('screen'),
  overlay: document.getElementById('overlay'),
});
setImageLoadHandler(() => editor.draw());

const compile = () => {
  const result = compileDesign(store.get().design);
  result.warnings.forEach((w) => actions.log(`Warning: ${w}`));
  actions.log(`File: ${result.bytes.length} bytes, ${result.elementCount} elements, ${result.imageCount} images`);
  return result.bytes;
};

const onDownload = () => {
  try {
    const bytes = compile();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'watchface.bin';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    actions.log(`Error: ${err.message}`);
    console.error(err);
  }
};

const onSend = async () => {
  actions.setSend({ busy: true, progress: 0, label: 'Preparing' });
  try {
    const bytes = compile();
    await pushDial(bytes, {
      log: actions.log,
      onProgress: (progress, label) => actions.setSend({ progress, label }),
    });
    actions.setSend({ label: 'Sent. Check the watch.' });
  } catch (err) {
    actions.log(`Error: ${err.message}`);
    actions.setSend({ label: `Failed: ${err.message}` });
    console.error(err);
  } finally {
    actions.setSend({ busy: false });
  }
};

createSidebar({
  root: document.getElementById('sidebar'),
  store,
  actions,
  onSend,
  onDownload,
  bluetoothSupported: isSupported(),
});
