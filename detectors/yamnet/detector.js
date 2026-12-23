/* Mô hình bản đầu: YAMNet của Google (Apache-2.0), nghe từng khúc 0,96 giây và chấm điểm 521 loại âm thanh.
 * Ở đây chỉ lấy các loại là nhạc cụ rồi gộp về 17 nhóm của trang. */
(() => {
  const BASE = 'detectors/yamnet/', FRAME = 400, HOP = 160, FFT = 512, BINS = 257, BANDS = 64, PATCH = 96, STEP = 24, BATCH = 32;
  importScripts('vendor/tf-core.min.js', 'vendor/tf-backend-cpu.min.js', 'vendor/tf-backend-wasm.min.js');

  // Nhóm nhạc cụ -> các loại AudioSet (số thứ tự trong YAMNet). [số, hệ số]
  const GROUPS = {
    vocal: [24, 25, 27, 29, 31, 32, 249, 250],
    drums: [156, 157, 158, 159, 160, 163, 166, 167],
    bass: [137, 189],
    elgtr: [136, 215, 216, 217, [214, 0.5]],   // nhạc rock, metal hầu như luôn có guitar điện
    acgtr: [138, 139, 141],
    piano: [148, 149],
    organ: [150, 151, 152],
    synth: [153],
    strings: [184, 185, 186, 188],
    brass: [180, 181, 182, 183],
    sax: [192],
    reed: [193],
    flute: [191],
    harp: [194],
    mallet: [174, 175, 176, 177],
    accordion: [203, 204],
    pluck: [142, 143, 144, 145],
  };
  // Ngưỡng chọn bằng bản phối thử biết trước đáp án: thà bỏ sót còn hơn báo bừa.
  const thresholds = {
    vocal: 0.04, drums: 0.06, bass: 0.04, elgtr: 0.05, acgtr: 0.04, piano: 0.1, organ: 0.06, synth: 0.15, strings: 0.1,
    brass: 0.2, sax: 0.08, reed: 0.15, flute: 0.1, harp: 0.05, mallet: 0.05, accordion: 0.15, pluck: 0.1,
  };
  // Dùng sau khi đã tách bài. Trống và bass tính theo độ to của phần đã tách: 1 là bằng cả bài, 0 là nhỏ hơn 30 dB.
  const splitThresholds = {
    vocal: 0.1, drums: 0.5, bass: 0.7, elgtr: 0.01, acgtr: 0.01, piano: 0.08, organ: 0.06, synth: 0.06, strings: 0.03,
    brass: 0.4, sax: 0.04, reed: 0.2, flute: 0.13, harp: 0.06, mallet: 0.13, accordion: 0.25, pluck: 0.03,
  };
  // Các tiếng dễ nhầm lẫn nhau: chỉ giữ nhạc cụ có điểm gần bằng điểm cao nhất trong nhà.
  const RIVALS = [['sax', 'brass', 'reed', 'flute'], ['acgtr', 'pluck', 'harp']], NEAR = 0.6;
  let net = null, mel = null;

  async function fetchBytes(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 3900000;
    if (!res.body || !res.body.getReader) return new Uint8Array(await res.arrayBuffer());
    const reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length; onProgress(Math.min(1, got / total));
    }
    const out = new Uint8Array(got); let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  async function load(onProgress) {
    if (net) return onProgress(1);
    tf.wasm.setWasmPaths('vendor/');
    if (!(await tf.setBackend('wasm').catch(() => false))) await tf.setBackend('cpu');
    await tf.ready();
    const spec = await (await fetch(`${BASE}model.json`)).json();
    const buf = (await fetchBytes(`${BASE}weights.bin`, onProgress)).buffer;
    mel = new Float32Array(buf, spec.mel, BANDS * BINS);
    net = spec.layers.map((l) => {
      const size = l.shape.reduce((a, b) => a * b, 1), q = new Int8Array(buf, l.weights, size);
      const scale = new Float32Array(buf, l.scale, l.scales), w = new Float32Array(size);
      // Trọng số lưu dạng int8, mỗi kênh một hệ số; depthwise có kênh ở chiều áp chót.
      const channels = l.scales;
      for (let i = 0; i < size; i++) w[i] = q[i] * scale[channels === 1 ? 0 : i % channels];
      return { ...l, w: tf.tensor(w, l.shape), b: tf.tensor1d(new Float32Array(buf, l.bias, l.biasLength).slice()) };
    });
    onProgress(1);
  }

  function forward(x) {
    for (const l of net) {
      if (l.kind === 'fc') return tf.sigmoid(tf.add(tf.matMul(tf.mean(x, [1, 2]), l.w), l.b));
      const conv = l.kind === 'dw' ? tf.fused.depthwiseConv2d : tf.fused.conv2d;
      x = conv({ x, filter: l.w, strides: l.stride, pad: 'same', bias: l.b, activation: 'relu6' });
    }
  }

  // Phổ mel dạng log, tính như mã gốc của YAMNet: cửa sổ Hann 25 ms, bước 10 ms, FFT 512, 64 dải.
  const hann = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / FRAME));
  const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos(2 * Math.PI * i / FFT));
  const sin = Float64Array.from({ length: FFT / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / FFT));
  const order = Uint16Array.from({ length: FFT }, (_, i) => { let r = 0; for (let b = 1, x = i; b < FFT; b <<= 1, x >>= 1) r = (r << 1) | (x & 1); return r; });
  const re = new Float64Array(FFT), im = new Float64Array(FFT), mag = new Float64Array(BINS);
  let bands = null;

  function melFrame(pcm, start, out, at) {
    for (let i = 0; i < FFT; i++) { const j = order[i]; re[i] = j < FRAME && start + j < pcm.length ? pcm[start + j] * hann[j] : 0; im[i] = 0; }
    for (let half = 1; half < FFT; half <<= 1) {
      const stride = FFT / (2 * half);
      for (let i = 0; i < FFT; i += 2 * half) for (let k = 0; k < half; k++) {
        const c = cos[k * stride], s = sin[k * stride], a = i + k, b = a + half;
        const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    for (let i = 0; i < BINS; i++) mag[i] = Math.hypot(re[i], im[i]);
    if (!bands) bands = Array.from({ length: BANDS }, (_, b) => { // chỉ nhớ phần khác 0 của mỗi dải
      let a = 0, z = BINS; while (a < z && !mel[b * BINS + a]) a++; while (z > a && !mel[b * BINS + z - 1]) z--; return [a, z];
    });
    for (let b = 0; b < BANDS; b++) { let s = 0; for (let i = bands[b][0]; i < bands[b][1]; i++) s += mag[i] * mel[b * BINS + i]; out[at + b] = Math.log(s + 0.001); }
  }

  async function run(pcm, onProgress) {
    const need = FRAME + HOP * (PATCH - 1);
    const patches = 1 + Math.max(0, Math.ceil((pcm.length - need) / (HOP * STEP))), ids = Object.keys(GROUPS);
    const scores = Object.fromEntries(ids.map((id) => [id, new Float32Array(patches)]));
    const frames = (BATCH - 1) * STEP + PATCH, spectrum = new Float32Array(frames * BANDS);
    let ready = 0; // số khung mel đầu bộ đệm còn dùng lại được từ lượt trước
    for (let first = 0; first < patches; first += BATCH) {
      const count = Math.min(BATCH, patches - first), used = (count - 1) * STEP + PATCH;
      if (first) { spectrum.copyWithin(0, BATCH * STEP * BANDS); ready = frames - BATCH * STEP; }
      for (let f = ready; f < used; f++) melFrame(pcm, (first * STEP + f) * HOP, spectrum, f * BANDS);
      const input = new Float32Array(count * PATCH * BANDS);
      for (let i = 0; i < count; i++) input.set(spectrum.subarray(i * STEP * BANDS, (i * STEP + PATCH) * BANDS), i * PATCH * BANDS);
      const y = tf.tidy(() => forward(tf.tensor4d(input, [count, PATCH, BANDS, 1]))), v = await y.data();
      y.dispose();
      for (let i = 0; i < count; i++) for (const id of ids) {
        let best = 0;
        for (const g of GROUPS[id]) { const [c, k] = Array.isArray(g) ? g : [g, 1]; best = Math.max(best, k * v[i * 521 + c]); }
        scores[id][first + i] = best;
      }
      for (let i = first; i < first + count; i++) for (const group of RIVALS) {
        const top = Math.max(...group.map((id) => scores[id][i]));
        for (const id of group) if (scores[id][i] < NEAR * top) scores[id][i] = 0;
      }
      onProgress((first + count) / patches);
    }
    return { hop: STEP * HOP / 16000, offset: need / 32000, scores };
  }

  self.registerDetector({ name: 'YAMNet', load, run, thresholds, splitThresholds });
})();
