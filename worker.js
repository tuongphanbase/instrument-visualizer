/* Phân tích bài nhạc ở luồng riêng để trang không bị đơ. Làm hai lượt:
 *   1. Nghe nhanh cả bài, gửi kết quả tạm để người dùng xem và nghe được ngay.
 *   2. Tách bài thành trống, bass, giọng hát và phần còn lại, nghe lại từng phần rồi gửi kết quả kỹ hơn.
 *      Trong lúc đó tiếng của từng phần được gửi về trang để bật tắt và tải.
 *      Lượt này cần âm thanh 44,1 kHz. Không có, hoặc tách bị lỗi, thì giữ kết quả lượt 1.
 * Giữa hai lượt là phần tìm hợp âm, tông và nhịp (hop-am/), chỉ mất vài giây.
 *
 * Mô hình nhận diện nằm sau một giao diện nhỏ. Muốn đổi mô hình: viết detectors/<tên>/detector.js
 * gọi registerDetector({...}) như detectors/yamnet/detector.js, rồi đổi dòng DETECTOR bên dưới.
 *
 *   load(onProgress)            tải mô hình, onProgress(0..1)
 *   run(pcm, onProgress)        pcm: Float32Array mono 16 kHz
 *     -> { hop, offset, scores } scores[id] = Float32Array, bước i ứng với giây offset + i * hop
 *   thresholds[id]              điểm từ mức này trở lên thì coi là nhạc cụ đang chơi
 *   splitThresholds[id]         như trên, dùng cho lượt 2
 */
const DETECTOR = 'yamnet';
const RATE = 16000;
let detector = null;
self.registerDetector = (d) => { detector = d; };
importScripts('postprocess.js', `detectors/${DETECTOR}/detector.js`, 'detectors/split/split.js', 'detectors/split/combine.js',
  'hop-am/hop-am-model.js', 'hop-am/hop-am.js');

self.onmessage = async (e) => {
  if (!e.data || e.data.type !== 'analyze') return;
  const { left, right, sampleRate } = e.data, split = sampleRate === 44100;
  const report = (phase) => (value) => self.postMessage({ type: 'progress', phase, value });
  let pcm;
  try {
    pcm = split ? toMono16(left, right) : left;
    await detector.load(report('model'));
    const raw = await detector.run(pcm, report('analyze'));
    self.postMessage({ type: 'result', result: self.buildResult(pcm, RATE, raw, detector.thresholds), more: split });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.stack) || err) });
    return;
  }
  try {
    self.postMessage({ type: 'chords', chords: self.HopAm.analyze(pcm, RATE) });
  } catch (err) {
    self.postMessage({ type: 'chordsFailed', message: String((err && err.stack) || err) });
  }
  if (!split) { self.postMessage({ type: 'done' }); return; }
  try {
    const parts = await self.splitSong({ left, right }, (phase, value) => report(phase === 'model' ? 'splitModel' : 'split')(value),
      (blocks) => self.postMessage({ type: 'sound', blocks }, blocks.map((b) => b.buffer)));
    self.postMessage({ type: 'soundDone' });
    const raw = await self.listenToParts(detector, pcm, parts, report('listen'));
    self.postMessage({ type: 'refined', result: self.buildResult(pcm, RATE, raw, detector.splitThresholds, parts) });
  } catch (err) {
    self.postMessage({ type: 'splitFailed', message: String((err && err.stack) || err) });
  }
};

function toMono16(left, right) {
  const push = self.makeResampler(left.length), size = 1 << 18, block = new Float32Array(size);
  let out;
  for (let at = 0; at < left.length; at += size) {
    const n = Math.min(size, left.length - at);
    for (let i = 0; i < n; i++) block[i] = (left[at + i] + right[at + i]) / 2;
    out = push(block.subarray(0, n), at + n >= left.length);
  }
  return out;
}
