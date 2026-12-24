/* Nghe từng nốt đàn tranh. Basic Pitch nêu ra các chỗ có thể có nốt, một mạng rất nhỏ (loc-not.json) giữ lại nốt được gảy thật,
 * bỏ bồi âm và tiếng dây còn ngân. Rồi theo cao độ sau khi gảy để thấy tiếng nhấn.
 *   NgheNot.load() -> nghe;  nghe(mono, rate, onProgress) -> { notes, offset }
 *   notes: [{ t, midi, p, loud, bend, bendAt }]  t: giây; midi: nửa cung theo dây của bản thu, cao hơn La 440 một khoảng offset (nửa cung)
 *   Phần tính ở đây không cần trang, nên chạy được trong worker và trong Node. */
(() => {
  const BASE = 'detectors/tranh/', OUT = 22050, HOP = 256, LOW = 43, HIGH = 90, E0 = 36, EN = 88, N = 2048;
  const ON = [-24, -19, -12, -7, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, 12, 19, 24, 28], AFTER = [-12, -2, -1, 0, 1, 2, 12, 19], BEFORE = [-1, 0, 1, 12], PARTIAL = [0, 12, 19, 24, 28, 31];
  const FLOOR = 0.12; // dưới mức này của Basic Pitch thì khỏi xét

  function makeFFT(n) {
    const half = n / 2, cos = Float64Array.from({ length: half }, (_, i) => Math.cos(2 * Math.PI * i / n)), sin = Float64Array.from({ length: half }, (_, i) => -Math.sin(2 * Math.PI * i / n));
    const order = Uint32Array.from({ length: n }, (_, i) => { let r = 0; for (let b = 1, x = i; b < n; b <<= 1, x >>= 1) r = (r << 1) | (x & 1); return r; }), hann = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    const re = new Float64Array(n), im = new Float64Array(n), power = new Float64Array(half);
    return (x, from) => {
      for (let i = 0; i < n; i++) { const k = order[i], at = from + k; re[i] = at >= 0 && at < x.length ? x[at] * hann[k] : 0; im[i] = 0; }
      for (let h = 1; h < n; h <<= 1) for (let k = 0, s = half / h; k < h; k++) { const c = cos[k * s], d = sin[k * s]; for (let a = k; a < n; a += 2 * h) { const b = a + h, u = re[b] * c - im[b] * d, v = re[b] * d + im[b] * c; re[b] = re[a] - u; im[b] = im[a] - v; re[a] += u; im[a] += v; } }
      for (let i = 0; i < half; i++) power[i] = re[i] * re[i] + im[i] * im[i];
      return power;
    };
  }

  // Lấy mẫu lại với bước tùy ý (sinc cửa sổ Hann), step: số mẫu vào cho mỗi mẫu ra
  function resample(x, step) {
    const wide = Math.max(1, step), reach = 12 * wide, fine = 64, table = new Float32Array(Math.ceil(reach * fine) + 2);
    for (let i = 0; i < table.length; i++) { const d = i / fine / wide; table[i] = d >= 12 ? 0 : (d ? Math.sin(Math.PI * d * 0.92) / (Math.PI * d * 0.92) : 1) * (0.5 + 0.5 * Math.cos(Math.PI * d / 12)) * 0.92 / wide; }
    const y = new Float32Array(Math.floor(x.length / step));
    for (let n = 0; n < y.length; n++) {
      const c = n * step, hi = Math.min(x.length - 1, Math.floor(c + reach)); let s = 0;
      for (let k = Math.max(0, Math.ceil(c - reach)); k <= hi; k++) s += x[k] * table[(Math.abs(k - c) * fine + 0.5) | 0];
      y[n] = s;
    }
    return y;
  }

  // Dây của bản thu lệch bao nhiêu so với thang nửa cung La 440: -0,5 tới 0,5 nửa cung
  function findOffset(x, rate) {
    const n = 8192, fft = makeFFT(n), hist = new Float64Array(100), lo = Math.ceil(110 * n / rate), hi = Math.floor(1600 * n / rate), jump = Math.max(4096, Math.floor(x.length / 700));
    for (let at = 0; at + n <= x.length; at += jump) {
      const p = fft(x, at); let top = 0;
      for (let k = lo; k < hi; k++) if (p[k] > top) top = p[k];
      if (top < 1e-3) continue;
      for (let k = lo; k < hi; k++) if (p[k] > top * 1e-3 && p[k] > p[k - 1] && p[k] >= p[k + 1] && p[k] > 4 * p[k - 3] && p[k] > 4 * p[k + 3]) {
        const a = Math.log(p[k - 1] + 1e-12), b = Math.log(p[k]), c = Math.log(p[k + 1] + 1e-12), f = (k + 0.5 * (a - c) / (a - 2 * b + c)) * rate / n, m = 12 * Math.log2(f / 440);
        hist[((Math.round(m * 100) % 100) + 100) % 100] += Math.sqrt(Math.sqrt(p[k] / top));
      }
    }
    let best = 0, at = 0;
    for (let i = 0; i < 100; i++) { let s = 0; for (let d = -12; d <= 12; d++) s += hist[(i + d + 100) % 100] * (13 - Math.abs(d)); if (s > best) { best = s; at = i; } }
    return at > 50 ? at / 100 - 1 : at / 100;
  }

  // Độ mạnh (dB) quanh từng nửa cung 36..123, mỗi khung 256 mẫu
  function levels(x, frames) {
    const fft = makeFFT(N), out = new Float32Array(frames * EN), from = [], to = [];
    for (let q = 0; q < EN; q++) { const f = 440 * 2 ** ((E0 + q - 69) / 12) * N / OUT; from.push(Math.max(1, Math.round(f * 2 ** (-0.45 / 12)))); to.push(Math.min(N / 2 - 1, Math.round(f * 2 ** (0.45 / 12)))); }
    for (let f = 0; f < frames; f++) { const p = fft(x, f * HOP - N / 2); for (let q = 0; q < EN; q++) { let m = 0; for (let k = from[q]; k <= to[q]; k++) if (p[k] > m) m = p[k]; out[f * EN + q] = 10 * Math.log10(m + 1e-7); } }
    return out;
  }

  /* Các chỗ có thể là nốt, kèm số liệu cho mạng lọc */
  function candidates(bp, x) {
    const { frames, onset, note, contour } = bp, lev = levels(x, frames), top = new Float32Array(frames), list = [];
    const on = (f, p) => (f < 0 || f >= frames || p < 21 || p > 108 ? 0 : onset[f * 88 + p - 21]), no = (f, p) => (f < 0 || f >= frames || p < 21 || p > 108 ? 0 : note[f * 88 + p - 21]);
    const lv = (f, p) => lev[Math.min(frames - 1, Math.max(0, f)) * EN + Math.min(EN - 1, Math.max(0, p - E0))];
    // Dây gảy mạnh lúc đầu cao hơn nốt của nó gần một nửa cung rồi mới hạ xuống, nên chỗ bật tiếng ở nửa cung trên cũng tính
    const start = (f, p) => Math.max(on(f, p), on(f, p + 1));
    const peak = (f, p) => { let m = 0; for (let d = -2; d <= 2; d++) { const v = on(f + d, p); if (v > m) m = v; } return m; };
    const mean = (g, a, b, p) => { let s = 0; for (let f = a; f <= b; f++) s += g(f, p); return s / (b - a + 1); };
    for (let f = 0; f < frames; f++) { let m = -70; for (let q = 0; q < EN; q++) if (lev[f * EN + q] > m) m = lev[f * EN + q]; top[f] = m; }
    let loudest = -70; for (const v of top) if (v > loudest) loudest = v;
    const last = new Float32Array(128).fill(-1000);
    for (let f = 1; f < frames - 1; f++) for (let p = LOW; p <= HIGH; p++) {
      const v = start(f, p);
      if (v < FLOOR || v < start(f - 1, p) || v <= start(f + 1, p)) continue;
      const F = [];
      for (const d of ON) F.push(peak(f, p + d));
      for (const d of AFTER) F.push(mean(no, f + 2, f + 10, p + d));
      for (const d of BEFORE) F.push(mean(no, f - 10, f - 3, p + d));
      for (let b = -4; b <= 4; b++) { let s = 0; const k = (p - 21) * 3 + b; if (k >= 0 && k < 264) for (let d = 2; d <= 8; d++) if (f + d < frames) s += contour[(f + d) * 264 + k]; F.push(s / 7); }
      for (let b = -4; b <= 4; b++) { let s = 0; const k = (p - 21) * 3 + b; if (k >= 0 && k < 264) for (let d = 12; d <= 24; d++) if (f + d < frames) s += contour[(f + d) * 264 + k]; F.push(s / 13); }
      for (const d of [-1, 0, 1]) F.push(mean(no, f + 12, f + 24, p + d));
      const ref = Math.max(top[Math.min(frames - 1, f + 3)], loudest - 40);
      for (const h of PARTIAL) { const a = mean(lv, f + 2, f + 5, p + h), b = mean(lv, f - 6, f - 3, p + h); F.push((a - ref) / 20, Math.max(-1, Math.min(2, (a - b) / 15))); }
      for (const h of [-12, -19]) { const a = mean(lv, f + 2, f + 5, p + h), b = mean(lv, f - 6, f - 3, p + h); F.push((a - ref) / 20, Math.max(-1, Math.min(2, (a - b) / 15))); }
      let all = 0, count = 0;
      for (let q = LOW; q <= HIGH + 12; q++) { const o = peak(f, q); if (o > all) all = o; if (o > 0.3) count++; }
      F.push(all, count / 10, Math.log1p((f - last[p]) * HOP / OUT) / 3, (ref - loudest) / 20, (p - 66) / 20, on(f, p), v);
      if (v > 0.4) last[p] = f;
      list.push({ f, p, x: F });
    }
    return { list, lv, top, loudest };
  }

  function keepChance(net, x) {
    let a = x.map((v, i) => (v - net.mean[i]) / net.scale[i]);
    net.w.forEach((w, l) => { const b = net.b[l], y = b.slice(); for (let i = 0; i < a.length; i++) { const v = a[i], row = w[i]; if (v) for (let j = 0; j < y.length; j++) y[j] += v * row[j]; } a = l < net.w.length - 1 ? y.map((v) => (v > 0 ? v : 0)) : y; });
    return 1 / (1 + Math.exp(-a[0]));
  }

  // Cùng một dây gảy lại sát quá thì chỉ giữ chỗ chắc hơn
  function pick(list, chance, least) {
    const order = list.map((_, i) => i).filter((i) => chance[i] >= least).sort((a, b) => chance[b] - chance[a]), taken = {}, keep = [];
    for (const i of order) { const c = list[i], same = taken[c.p] || (taken[c.p] = []); if (same.every((f) => Math.abs(f - c.f) > 5)) { same.push(c.f); keep.push(i); } }
    return keep.sort((a, b) => list[a].f - list[b].f || list[a].p - list[b].p);
  }

  /* Theo cao độ sau khi gảy. Trả về { bend, at }: dây được nhấn lên mấy nửa cung rồi giữ, và sau bao nhiêu khung; không nhấn thì bend = 0. */
  function follow(bp, f0, p, until) {
    const { frames, contour } = bp, mid = (p - 21) * 3 + 1, path = [];
    const val = (f, b) => (b < 0 || b > 263 ? 0 : contour[f * 264 + b]);
    let at = mid, miss = 0;
    for (let f = f0 + 3; f < Math.min(frames, until, f0 + 80); f++) {
      let best = -1, k = at;
      for (let b = at - 2; b <= at + 2; b++) { const v = val(f, b) - 0.02 * Math.abs(b - at); if (v > best) { best = v; k = b; } }
      if (best < 0.1) { if (path.length && ++miss > 3) break; path.push(null); continue; }
      miss = 0;
      const a = val(f, k - 1), b = val(f, k), c = val(f, k + 1), d = a - 2 * b + c;
      at = k; path.push((k + (d ? 0.5 * (a - c) / d : 0) - mid) / 3);
    }
    const need = 10; // giữ chừng 0,12 giây trở lên mới tính là nhấn
    for (let i = 4; i + need <= path.length; i++) {
      const w = path.slice(i, i + need).filter((v) => v !== null);
      if (w.length < need - 2) continue;
      const lo = Math.min(...w), hi = Math.max(...w), m = w.reduce((x, y) => x + y, 0) / w.length;
      if (hi - lo < 0.45 && m > 0.7 && m < 4.4) return { bend: Math.round(m), at: i + 3 };
    }
    return { bend: 0, at: 0 };
  }

  // Bước chung: chỉnh lệch dây rồi chạy Basic Pitch
  async function hear(bpModel, mono, rate, onProgress) {
    let half = resample(mono, rate / OUT);
    const offset = findOffset(half, OUT), step = rate / OUT * 2 ** (-offset / 12);
    if (Math.abs(offset) > 0.02) half = resample(mono, step);
    const bp = await bpModel(half, onProgress);
    return { x: half, bp, offset, frameTime: HOP * step / rate };
  }

  /* Toàn bộ: tiếng một kênh vào, danh sách nốt ra. least: chỉ giữ nốt có khả năng từ mức này. */
  async function load() {
    const res = await fetch(BASE + 'loc-not.json');
    if (!res.ok) throw new Error(`loc-not.json: ${res.status}`);
    const net = await res.json(), model = await self.loadBasicPitch(BASE + 'basic-pitch.bin');
    return async (mono, rate, onProgress) => {
      const { x, bp, offset, frameTime } = await hear(model, mono, rate, onProgress), { list, lv, loudest } = candidates(bp, x);
      const chance = list.map((c) => keepChance(net, c.x)), kept = pick(list, chance, net.least);
      const notes = kept.map((i, k) => {
        const c = list[i]; let until = Infinity;
        for (let n = k + 1; n < kept.length; n++) { const d = list[kept[n]]; if (d.f > c.f + 5 && Math.abs(d.p - c.p) <= 5) { until = d.f; break; } }
        const b = follow(bp, c.f, c.p, until);
        return { t: c.f * frameTime, midi: c.p, p: chance[i], loud: lv(c.f + 3, c.p) - loudest, bend: b.bend, bendAt: b.at * frameTime };
      });
      return { notes, offset };
    };
  }

  self.NgheNot = { load, hear, candidates, keepChance, pick, follow, findOffset, resample, LOW, HIGH };
})();
