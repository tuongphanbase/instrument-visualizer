/* Nghe nốt đàn tranh ở luồng riêng.
 *   vào { type: 'hear', blob, rate }      blob: Int16 hai kênh xen kẽ
 *   ra  progress { value } nhiều lần, rồi notes { notes, offset } | failed { message } */
importScripts('vendor/tf-core.min.js', 'vendor/tf-backend-cpu.min.js', 'vendor/tf-backend-wasm.min.js', 'detectors/tranh/basic-pitch.js', 'detectors/tranh/nghe-not.js');

self.onmessage = async ({ data }) => {
  if (!data || data.type !== 'hear') return;
  try {
    tf.wasm.setWasmPaths('vendor/');
    if (!(await tf.setBackend('wasm'))) await tf.setBackend('cpu');
    await tf.ready();
    const hear = await self.NgheNot.load(), both = new Int16Array(await data.blob.arrayBuffer()), mono = new Float32Array(both.length >> 1);
    for (let i = 0; i < mono.length; i++) mono[i] = (both[2 * i] + both[2 * i + 1]) / 65536;
    self.postMessage({ type: 'notes', ...(await hear(mono, data.rate, (value) => self.postMessage({ type: 'progress', value }))) });
  } catch (e) { self.postMessage({ type: 'failed', message: String((e && e.stack) || e) }); }
};
