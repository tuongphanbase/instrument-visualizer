/* Phân tích bài nhạc ở luồng riêng để trang không bị đơ.
 *
 * Mô hình nhận diện nằm sau một giao diện nhỏ. Muốn đổi mô hình: viết detectors/<tên>/detector.js
 * gọi registerDetector({...}) như detectors/yamnet/detector.js, rồi đổi dòng DETECTOR bên dưới.
 *
 *   load(onProgress)            tải mô hình, onProgress(0..1)
 *   run(pcm, onProgress)        pcm: Float32Array mono 16 kHz
 *     -> { hop, offset, scores } scores[id] = Float32Array, bước i ứng với giây offset + i * hop
 *   thresholds[id]              điểm từ mức này trở lên thì coi là nhạc cụ đang chơi
 */
const DETECTOR = 'yamnet';
let detector = null;
self.registerDetector = (d) => { detector = d; };
importScripts('postprocess.js', `detectors/${DETECTOR}/detector.js`);

self.onmessage = async (e) => {
  if (!e.data || e.data.type !== 'analyze') return;
  try {
    const pcm = e.data.pcm;
    const report = (phase) => (value) => self.postMessage({ type: 'progress', phase, value });
    await detector.load(report('model'));
    const raw = await detector.run(pcm, report('analyze'));
    const result = self.buildResult(pcm, 16000, raw, detector.thresholds);
    self.postMessage({ type: 'result', result });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.stack) || err) });
  }
};
