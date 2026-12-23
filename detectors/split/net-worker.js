/* Luồng phụ: giữ một vài mạng tách bài và chạy từng đoạn phổ được giao.
 *   vào  { type: 'load', nets, spec }         ra { type: 'bytes', got } nhiều lần, rồi { type: 'ready' }
 *   vào  { type: 'run', seg, input }          ra { type: 'mask', seg, name, mask } cho từng mạng */
importScripts('../../vendor/tf-core.min.js', '../../vendor/tf-backend-cpu.min.js', '../../vendor/tf-backend-wasm.min.js');
importScripts('unet.js');

const nets = {};
let queue = Promise.resolve();

self.onmessage = ({ data }) => {
  queue = queue.then(() => (data.type === 'load' ? load(data) : run(data)))
    .catch((err) => self.postMessage({ type: 'error', message: String((err && err.stack) || err) }));
};

async function load({ names, spec }) {
  tf.wasm.setWasmPaths('../../vendor/');
  // Bản cpu thuần quá chậm cho mạng cỡ này, nên không có wasm thì thôi không tách
  if (!(await tf.setBackend('wasm'))) throw new Error('no wasm');
  await tf.ready();
  for (const name of names) {
    const res = await fetch(`${name}.bin`);
    if (!res.ok) throw new Error(`${name}.bin: ${res.status}`);
    const all = new Uint8Array(spec[name].bytes);
    let at = 0;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        all.set(value, at); at += value.length;
        self.postMessage({ type: 'bytes', got: value.length });
      }
    } else { const b = new Uint8Array(await res.arrayBuffer()); all.set(b); at = b.length; self.postMessage({ type: 'bytes', got: at }); }
    if (at !== all.length) throw new Error(`${name}.bin: thiếu dữ liệu`);
    nets[name] = self.buildUnet(all.buffer, spec[name].layers);
  }
  self.postMessage({ type: 'ready' });
}

async function run({ seg, input }) {
  const x = tf.tensor4d(input, [1, 512, 1024, 2]);
  for (const name of Object.keys(nets)) {
    const y = tf.tidy(() => nets[name](x)), mask = await y.data();
    y.dispose();
    const own = Float32Array.from(mask);
    self.postMessage({ type: 'mask', seg, name, mask: own }, [own.buffer]);
  }
  x.dispose();
}
