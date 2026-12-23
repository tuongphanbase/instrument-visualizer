/* Phân tích bài ở luồng riêng: tìm hợp âm và nhịp trước (vài giây), rồi tách bài thành bốn phần.
 *   vào { type: 'analyze', left, right }     44,1 kHz
 *   ra  chords { chords } | chordsFailed; progress { phase: 'model' | 'split', value }; sound { blocks }; soundDone | splitFailed */
importScripts('detectors/split/split.js', 'hop-am/hop-am-model.js', 'hop-am/hop-am.js');

self.onmessage = async ({ data }) => {
  if (!data || data.type !== 'analyze') return;
  const { left, right } = data, text = (e) => String((e && e.stack) || e);
  try {
    self.postMessage({ type: 'chords', chords: self.HopAm.analyze(toMono16(left, right), 16000) });
  } catch (e) { self.postMessage({ type: 'chordsFailed', message: text(e) }); }
  try {
    await self.splitSong({ left, right }, (phase, value) => self.postMessage({ type: 'progress', phase, value }),
      (blocks) => self.postMessage({ type: 'sound', blocks }, blocks.map((b) => b.buffer)));
    self.postMessage({ type: 'soundDone' });
  } catch (e) { self.postMessage({ type: 'splitFailed', message: text(e) }); }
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
