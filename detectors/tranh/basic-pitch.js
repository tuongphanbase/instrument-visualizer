/* Basic Pitch (Spotify, Apache 2.0) viết lại bằng TensorFlow.js: nghe tiếng 22,05 kHz, trả về khả năng có nốt ở từng nửa cung.
 *   loadBasicPitch(url) -> model;  model(pcm, onProgress) -> { frames, hop, onset, note, contour }
 *   onset, note: Float32Array frames x 88 (nốt 21 tới 108); contour: frames x 264 (ba ô mỗi nửa cung). hop: giây mỗi khung. */
(() => {
  const RATE = 22050, HOP = 256, WINDOW = 43844, FRAMES = 172, SKIP = 15, KEEP = 141, BINS = 309, OUT = 264, BATCH = 4;
  const SHIFTS = [-36, 0, 36, 57, 72, 84, 93, 101]; // các bồi âm 0,5 và 1 tới 7, tính bằng phần ba nửa cung
  const SPEC = { cqRe: [[1, 256, 1, 36], 0], cqIm: [[1, 256, 1, 36], 9216], low: [[256], 18432], len: [[309], 18688], scale: [[1], 18997], shift: [[1], 18998],
    c1: [[3, 39, 8, 8], 18999], c1b: [[8], 26487], cr: [[5, 5, 8, 1], 26495], crb: [[1], 26695], c2: [[7, 7, 1, 32], 26696], c2b: [[32], 28264],
    c3: [[7, 3, 32, 1], 28296], c3b: [[1], 28968], c4: [[5, 5, 8, 32], 28969], c4b: [[32], 35369], c5: [[3, 3, 33, 1], 35401], c5b: [[1], 35698] };

  self.loadBasicPitch = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const all = new Float32Array(await res.arrayBuffer()), raw = {}, w = {};
    for (const [name, [shape, at]] of Object.entries(SPEC)) {
      raw[name] = all.subarray(at, at + shape.reduce((a, b) => a * b, 1));
      if (!['low', 'len', 'scale', 'shift'].includes(name)) w[name] = tf.tensor(raw[name], shape);
    }
    const scale = raw.scale[0], shift = raw.shift[0];

    const reflect = (x) => { const n = x.length, y = new Float32Array(n + 256); y.set(x, 128); for (let i = 1; i <= 128; i++) { y[128 - i] = x[i]; y[127 + n + i] = x[n - 1 - i]; } return y; };
    function halve(x) {
      const n = Math.floor((x.length + 254 - 256) / 2) + 1, y = new Float32Array(n), low = raw.low;
      for (let k = 0; k < n; k++) { const o = 2 * k - 127, a = Math.max(0, -o), b = Math.min(256, x.length - o); let s = 0; for (let i = a; i < b; i++) s += x[o + i] * low[i]; y[k] = s; }
      return y;
    }

    // Phổ theo cung bậc của một cửa sổ, đã đổi sang dB và đưa về 0..1
    function cqt(x) {
      const out = new Float32Array(FRAMES * BINS);
      for (let oct = 0, hop = HOP; oct < 9; oct++, hop /= 2) {
        const p = reflect(x), first = BINS - 36 * (oct + 1);
        const [re, im] = tf.tidy(() => {
          const t = tf.tensor4d(p, [1, 1, p.length, 1]);
          return [w.cqRe, w.cqIm].map((k) => tf.conv2d(t, k, [1, hop], 'valid').dataSync());
        });
        for (let f = 0; f < FRAMES; f++) for (let b = 0; b < 36; b++) { const at = first + b; if (at >= 0) { const o = f * 36 + b; out[f * BINS + at] = 10 * Math.log10((re[o] * re[o] + im[o] * im[o]) * raw.len[at] * raw.len[at] + 1e-10); } }
        if (oct < 8) x = halve(x);
      }
      let lo = Infinity, hi = -Infinity;
      for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
      const span = hi - lo;
      for (let i = 0; i < out.length; i++) out[i] = (span ? (out[i] - lo) / span : 0) * scale + shift;
      return out;
    }

    return async (pcm, onProgress) => {
      const frames = Math.floor(pcm.length / HOP) + 1, step = KEEP * HOP, count = Math.ceil(frames / KEEP);
      const onset = new Float32Array(frames * 88), note = new Float32Array(frames * 88), contour = new Float32Array(frames * OUT);
      for (let at = 0; at < count; at += BATCH) {
        const n = Math.min(BATCH, count - at), input = new Float32Array(n * FRAMES * OUT * 8);
        for (let k = 0; k < n; k++) {
          const x = new Float32Array(WINDOW), from = (at + k) * step - SKIP * HOP;
          for (let i = Math.max(0, -from); i < WINDOW && from + i < pcm.length; i++) x[i] = pcm[from + i];
          const c = cqt(x);
          for (let f = 0; f < FRAMES; f++) for (let b = 0; b < OUT; b++) for (let h = 0; h < 8; h++) { const q = b + SHIFTS[h]; if (q >= 0 && q < BINS) input[((k * FRAMES + f) * OUT + b) * 8 + h] = c[f * BINS + q]; }
        }
        const made = tf.tidy(() => {
          const x = tf.tensor4d(input, [n, FRAMES, OUT, 8]), conv = (y, k, b, s) => tf.add(tf.conv2d(y, w[k], s, 'same'), w[b]);
          const con = tf.sigmoid(conv(tf.relu(conv(x, 'c1', 'c1b', 1)), 'cr', 'crb', 1));
          const no = tf.sigmoid(conv(tf.relu(conv(con, 'c2', 'c2b', [1, 3])), 'c3', 'c3b', 1));
          const on = tf.sigmoid(conv(tf.concat([no, tf.relu(conv(x, 'c4', 'c4b', [1, 3]))], 3), 'c5', 'c5b', 1));
          return [on, no, con];
        });
        const data = await Promise.all(made.map((t) => t.data()));
        made.forEach((t) => t.dispose());
        [[onset, 88], [note, 88], [contour, OUT]].forEach(([to, width], j) => {
          for (let k = 0; k < n; k++) { const f0 = (at + k) * KEEP, m = Math.min(KEEP, frames - f0), s = (k * FRAMES + SKIP) * width; to.set(data[j].subarray(s, s + m * width), f0 * width); }
        });
        if (onProgress) onProgress(Math.min(1, (at + n) / count));
      }
      return { frames, hop: HOP / RATE, onset, note, contour };
    };
  };
})();
