/* Mô hình bản đầu: YAMNet của Google (Apache-2.0), nghe từng khúc 0,96 giây và chấm điểm 521 loại âm thanh.
 * Ở đây chỉ lấy các loại là nhạc cụ rồi gộp về 17 nhóm của trang. */
(() => {
  const BASE = 'detectors/yamnet/', FRAME = 400, HOP = 160, FFT = 512, BINS = 257, BANDS = 64, PATCH = 96, STEP = 24, BATCH = 32;
  importScripts('vendor/tf-core.min.js', 'vendor/tf-backend-cpu.min.js', 'vendor/tf-backend-wasm.min.js',
    `detectors/viet/viet.js${self.location.search || ''}`);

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
    tranh: Viet.LIMIT, bau: Viet.LIMIT, sao: Viet.LIMIT,
  };
  // Dùng sau khi đã tách bài. Trống và bass tính theo độ to của phần đã tách: 1 là bằng cả bài, 0 là nhỏ hơn 30 dB.
  const splitThresholds = {
    vocal: 0.1, drums: 0.5, bass: 0.7, elgtr: 0.01, acgtr: 0.01, piano: 0.08, organ: 0.06, synth: 0.06, strings: 0.03,
    brass: 0.4, sax: 0.04, reed: 0.2, flute: 0.13, harp: 0.06, mallet: 0.13, accordion: 0.25, pluck: 0.03,
    tranh: Viet.LIMIT, bau: Viet.LIMIT, sao: Viet.LIMIT,
  };
  // Các tiếng dễ nhầm lẫn nhau: chỉ giữ nhạc cụ có điểm gần bằng điểm cao nhất trong nhà.
  const RIVALS = [['sax', 'brass', 'reed', 'flute'], ['acgtr', 'pluck', 'harp']], NEAR = 0.6;
  // YAMNet không biết nhạc cụ Việt nên gọi chúng bằng tên gần giống. Đã nhận ra tên thật thì bỏ tên gần giống.
  // Tiếng đàn bầu hay lọt sang bộ nhận đàn tranh, còn chiều ngược lại gần như không có, nên bau bỏ luôn tranh (tranh đứng trước trong Viet.IDS).
  const ALIAS = { tranh: ['pluck', 'harp', 'acgtr'], bau: ['tranh', 'pluck', 'elgtr', 'acgtr', 'synth', 'strings', 'brass', 'mallet'], sao: ['flute', 'reed'] };
  const OUT = 521 + 1024; // điểm của 521 loại âm thanh, rồi 1024 đặc trưng cho phần nhạc cụ Việt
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
    await Viet.load();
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
      if (l.kind === 'fc') { const m = tf.mean(x, [1, 2]); return tf.concat([tf.sigmoid(tf.add(tf.matMul(m, l.w), l.b)), m], 1); }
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

  // Nghe cả đoạn, mỗi lượt BATCH khúc; each(v, first, count) nhận điểm và đặc trưng của các khúc đó.
  // change(input, count): sửa phổ trước khi nghe, dùng lúc học
  async function hear(pcm, onProgress, each, change) {
    const need = FRAME + HOP * (PATCH - 1);
    const patches = 1 + Math.max(0, Math.ceil((pcm.length - need) / (HOP * STEP)));
    const frames = (BATCH - 1) * STEP + PATCH, spectrum = new Float32Array(frames * BANDS);
    let ready = 0; // số khung mel đầu bộ đệm còn dùng lại được từ lượt trước
    for (let first = 0; first < patches; first += BATCH) {
      const count = Math.min(BATCH, patches - first), used = (count - 1) * STEP + PATCH;
      if (first) { spectrum.copyWithin(0, BATCH * STEP * BANDS); ready = frames - BATCH * STEP; }
      for (let f = ready; f < used; f++) melFrame(pcm, (first * STEP + f) * HOP, spectrum, f * BANDS);
      const input = new Float32Array(count * PATCH * BANDS);
      for (let i = 0; i < count; i++) input.set(spectrum.subarray(i * STEP * BANDS, (i * STEP + PATCH) * BANDS), i * PATCH * BANDS);
      if (change) change(input, count);
      const y = tf.tidy(() => forward(tf.tensor4d(input, [count, PATCH, BANDS, 1]))), v = await y.data();
      y.dispose();
      each(v, first, count, patches);
      onProgress((first + count) / patches);
    }
    return { patches, hop: STEP * HOP / 16000, offset: need / 32000 };
  }

  // part: đang nghe một phần đã tách khỏi bài. Tiếng đàn dây và chuông sau khi tách hay giống sáo trúc, nên lúc đó đòi chắc hơn
  const PART = { sao: 0.4 };
  async function run(pcm, onProgress, part) {
    const ids = Object.keys(GROUPS), scores = {}, z = new Float32Array(Viet.K);
    const { hop, offset } = await hear(pcm, onProgress, (v, first, count, patches) => {
      if (!first) for (const id of [...ids, ...Viet.IDS]) scores[id] = new Float32Array(patches);
      for (let i = 0; i < count; i++) for (const id of ids) {
        let best = 0;
        for (const g of GROUPS[id]) { const [c, k] = Array.isArray(g) ? g : [g, 1]; best = Math.max(best, k * v[i * OUT + c]); }
        scores[id][first + i] = best;
      }
      for (let i = first; i < first + count; i++) for (const group of RIVALS) {
        const top = Math.max(...group.map((id) => scores[id][i]));
        for (const id of group) if (scores[id][i] < NEAR * top) scores[id][i] = 0;
      }
      for (let i = 0; i < count; i++) {
        Viet.project(v, i * OUT + 521, z, 0);
        const found = Viet.judge(z, 0);
        if (part) for (const id of Object.keys(PART)) found[id] *= PART[id];
        for (const id of Viet.IDS) {
          scores[id][first + i] = found[id];
          if (found[id] >= Viet.LIMIT) for (const other of ALIAS[id]) scores[other][first + i] = 0;
        }
      }
    });
    return { hop, offset, scores };
  }

  /* Cho phần học: mỗi khúc ra 128 số. Khúc nhỏ hơn hẳn chỗ to nhất thì bỏ. shaken: đổi ngẫu nhiên âm sắc, độ to
   * và tiếng nền trên phổ, để những gì học được không dính chặt vào một micro hay một căn phòng. */
  async function features(pcm, shaken, onProgress) {
    const loud = [], size = HOP * STEP, need = FRAME + HOP * (PATCH - 1);
    for (let at = 0; ; at += size) { let s = 0; const end = Math.min(pcm.length, at + need); for (let i = at; i < end; i++) s += pcm[i] * pcm[i]; loud.push(Math.sqrt(s / need)); if (at + need >= pcm.length) break; }
    const floor = Math.max(1e-4, Math.max(...loud) * 0.03), kept = [], bend = new Float32Array(BANDS);
    const shake = (input, count) => {
      for (let i = 0; i < count; i++) {
        const knots = Array.from({ length: 6 }, () => (Math.random() * 2 - 1) * 0.8), gain = -1.8 * Math.random(), hiss = Math.random() < 0.5 ? 0.002 * 30 ** Math.random() : 0;
        for (let b = 0; b < BANDS; b++) { const x = b / (BANDS - 1) * 5, k = Math.min(4, Math.floor(x)); bend[b] = Math.exp(gain + knots[k] + (knots[k + 1] - knots[k]) * (x - k)); }
        for (let f = 0, o = i * PATCH * BANDS; f < PATCH; f++) for (let b = 0; b < BANDS; b++, o++) input[o] = Math.log((Math.exp(input[o]) - 0.001) * bend[b] + hiss * (0.5 + Math.random()) + 0.001);
      }
    };
    await hear(pcm, onProgress, (v, first, count) => {
      for (let i = 0; i < count; i++) if (loud[first + i] >= floor) { const z = new Float32Array(Viet.K); Viet.project(v, i * OUT + 521, z, 0); kept.push(z); }
    }, shaken ? shake : null);
    const out = new Float32Array(kept.length * Viet.K);
    kept.forEach((z, i) => out.set(z, i * Viet.K));
    return out;
  }

  self.registerDetector({ name: 'YAMNet', load, run, features, thresholds, splitThresholds, strict: Viet.IDS, hides: ALIAS });
})();
