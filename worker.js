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
const V = self.location.search || ''; // ?v= của trang, để không trộn tệp cũ còn lưu với tệp mới
importScripts(`postprocess.js${V}`, `detectors/${DETECTOR}/detector.js${V}`, 'detectors/split/split.js', 'detectors/split/combine.js',
  'hop-am/hop-am-model.js', 'hop-am/hop-am.js');

self.onmessage = async (e) => {
  if (!e.data || e.data.type !== 'analyze') return;
  const { left, right, sampleRate } = e.data, split = sampleRate === 44100;
  const report = (phase) => (value) => self.postMessage({ type: 'progress', phase, value });
  let pcm, first;
  try {
    pcm = split ? toMono16(left, right) : left;
    await detector.load(report('model'));
    first = await detector.run(pcm, report('analyze'));
    self.postMessage({ type: 'result', result: self.buildResult(pcm, RATE, first, detector.thresholds), more: split });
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
    keepFirst(raw.scores, first.scores);
    self.postMessage({ type: 'refined', result: self.buildResult(pcm, RATE, raw, detector.splitThresholds, parts) });
  } catch (err) {
    self.postMessage({ type: 'splitFailed', message: String((err && err.stack) || err) });
  }
};

/* Tách bài hay làm mờ tiếng nhạc cụ Việt. Chỗ nào lượt 1 đã nghe ra rõ thì lượt 2 giữ lại. */
function keepFirst(scores, before) {
  for (const id of detector.strict || []) for (let i = 0; i < scores[id].length; i++) {
    if (before[id][i] < detector.thresholds[id]) continue;
    scores[id][i] = Math.max(scores[id][i], before[id][i]);
    for (const other of detector.hides[id]) scores[other][i] = 0;
  }
}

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
