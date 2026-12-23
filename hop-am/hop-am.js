/* Tìm nhịp, tốc độ, tông và hợp âm của một bài nhạc.
 * Chạy được trong Worker (importScripts), trong thẻ <script> và trong Node (require).
 * Không dùng thư viện ngoài. Cần hop-am-model.js nạp trước để có trọng số phần nhận hợp âm.
 *
 *   HopAm.analyze(pcm, sampleRate, { onProgress, harmonic, harmonicRate }) -> kết quả, xem README.md
 */
(function (root) {
  'use strict';

  const SR = 16000;            // tần số làm việc
  const LOW = 28, NOTES = 84;  // phổ theo nốt: từ Mi trầm (MIDI 28) lên 84 nửa cung
  const HOP = 0.1;             // giây mỗi khung phổ nốt
  const FPS = 100;             // khung mỗi giây của đường gõ nhịp

  /* ---------- Công cụ ---------- */

  function makeFFT(n) {
    const bits = Math.log2(n), rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    return (re, im) => {
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size *= 2) {
        const half = size / 2, step = n / size;
        for (let s = 0; s < n; s += size) {
          for (let k = 0, a = s, b = s + half; k < half; k++, a++, b++) {
            const c = cos[k * step], d = sin[k * step];
            const x = re[b] * c + im[b] * d, y = im[b] * c - re[b] * d;
            re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
          }
        }
      }
    };
  }

  /* Biên độ phổ của từng khung. Hai khung thực ghép vào một lần FFT phức cho nhanh. */
  function eachSpectrum(x, size, hopOf, count, use) {
    const fft = makeFFT(size), half = size / 2, win = new Float64Array(size);
    for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / size);
    const re = new Float64Array(size), im = new Float64Array(size), A = new Float32Array(half + 1), B = new Float32Array(half + 1);
    const load = (dst, t) => {
      const s = Math.round(hopOf * t) - half;
      for (let i = 0; i < size; i++) { const v = x[s + i]; dst[i] = v === undefined ? 0 : v * win[i]; }
    };
    for (let t = 0; t < count; t += 2) {
      load(re, t);
      if (t + 1 < count) load(im, t + 1); else im.fill(0);
      fft(re, im);
      for (let k = 0; k <= half; k++) {
        const m = (size - k) % size;
        const ar = re[k] + re[m], ai = im[k] - im[m], br = im[k] + im[m], bi = re[m] - re[k];
        A[k] = 0.5 * Math.sqrt(ar * ar + ai * ai); B[k] = 0.5 * Math.sqrt(br * br + bi * bi);
      }
      use(t, A);
      if (t + 1 < count) use(t + 1, B);
    }
  }

  /* Đổi tần số lấy mẫu bằng sinc có cửa sổ. */
  function resample(x, from, to) {
    if (from === to) return x;
    const ratio = from / to, cut = Math.min(1, 1 / ratio) * 0.94, R = Math.ceil(12 / cut), P = 256;
    const table = new Float32Array((2 * R + 1) * (P + 1));
    for (let p = 0; p <= P; p++) for (let j = -R; j <= R; j++) {
      const d = j - p / P, a = Math.PI * d * cut, w = Math.abs(d) < R ? 0.5 + 0.5 * Math.cos(Math.PI * d / R) : 0;
      table[p * (2 * R + 1) + j + R] = (d === 0 ? 1 : Math.sin(a) / a) * w * cut;
    }
    const out = new Float32Array(Math.floor(x.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const pos = i * ratio, n = Math.floor(pos), row = Math.round((pos - n) * P) * (2 * R + 1) + R;
      let s = 0;
      for (let j = Math.max(-R, -n), e = Math.min(R, x.length - 1 - n); j <= e; j++) s += x[n + j] * table[row + j];
      out[i] = s;
    }
    return out;
  }

  const median = (a) => { const b = Float32Array.from(a).sort(), h = b.length >> 1; return b.length ? (b.length & 1 ? b[h] : (b[h] + b[h - 1]) / 2) : 0; };

  /* ---------- Phổ theo nốt ---------- */

  function notes(x16, onProgress) {
    // Hạ xuống 8 kHz vì nốt cao nhất cần nghe dưới 4 kHz
    const x = resample(x16, SR, SR / 2), sr = SR / 2, size = 4096, hz = sr / size;
    const count = Math.max(1, Math.floor(x.length / sr / HOP));

    // Bài có thể lệch chuẩn La 440: đo độ lệch chung của các đỉnh phổ
    let sx = 0, sy = 0;
    const every = Math.max(1, Math.floor(count / 200));
    eachSpectrum(x, size, sr * HOP * every, Math.floor(count / every), (t, A) => {
      let top = 0; for (let k = 100; k < 1000; k++) if (A[k] > top) top = A[k];
      if (top < 1e-3) return;
      for (let k = 100; k < 1000; k++) {
        const v = A[k]; if (v < top * 0.05 || v <= A[k - 1] || v < A[k + 1]) continue;
        const a = Math.log(A[k - 1] + 1e-9), b = Math.log(v), c = Math.log(A[k + 1] + 1e-9);
        const f = (k + 0.5 * (a - c) / (a - 2 * b + c)) * hz, m = 12 * Math.log2(f / 440), ang = 2 * Math.PI * m, w = Math.sqrt(v / top);
        sx += w * Math.cos(ang); sy += w * Math.sin(ang);
      }
    });
    const tuning = Math.atan2(sy, sx) / (2 * Math.PI); // nửa cung, -0.5..0.5

    // Mỗi nốt gom các vạch phổ quanh nó
    const bank = [];
    for (let n = 0; n < NOTES; n++) {
      const c = 440 * Math.pow(2, (LOW + n + tuning - 69) / 12) / hz, wide = Math.max(1, c * 0.0345), bins = [];
      for (let k = Math.max(1, Math.ceil(c - wide)); k <= Math.min(size / 2, Math.floor(c + wide)); k++) bins.push(k, 0.5 + 0.5 * Math.cos(Math.PI * (k - c) / wide));
      bank.push(Float32Array.from(bins));
    }
    const S = new Float32Array(count * NOTES);
    let total = 0;
    eachSpectrum(x, size, sr * HOP, count, (t, A) => {
      for (let n = 0; n < NOTES; n++) {
        const b = bank[n]; let s = 0;
        for (let i = 0; i < b.length; i += 2) s += A[b[i]] * b[i + 1];
        S[t * NOTES + n] = s; total += s;
      }
      if (onProgress && t % 512 === 0) onProgress(t / count);
    });
    const ref = total / (count * NOTES) + 1e-9;
    const loud = new Float32Array(count);
    for (let t = 0; t < count; t++) {
      let e = 0;
      for (let n = 0; n < NOTES; n++) { const i = t * NOTES + n; e += S[i]; S[i] = Math.log1p(8 * S[i] / ref); }
      loud[t] = e / NOTES / ref;
    }
    return { S, count, loud, tuning };
  }

  /* ---------- Nhịp ---------- */

  function onsets(x, onProgress) {
    const size = 1024, B = 36, count = Math.max(1, Math.floor(x.length / SR * FPS));
    const mel = (f) => 2595 * Math.log10(1 + f / 700), lo = mel(30), hi = mel(7600), edges = [];
    for (let i = 0; i < B + 2; i++) edges.push(700 * (Math.pow(10, (lo + (hi - lo) * i / (B + 1)) / 2595) - 1) / (SR / size));
    const bank = [];
    for (let b = 0; b < B; b++) {
      const [l, c, r] = [edges[b], edges[b + 1], edges[b + 2]], bins = [];
      for (let k = Math.floor(l); k <= Math.ceil(r); k++) { const w = k < c ? (k - l) / Math.max(c - l, 1) : (r - k) / Math.max(r - c, 1); if (w > 0) bins.push(k, w); }
      if (!bins.length) bins.push(Math.round(c), 1);
      bank.push(Float32Array.from(bins));
    }
    const M = new Float32Array(count * B);
    let sum = 0;
    eachSpectrum(x, size, SR / FPS, count, (t, A) => {
      for (let b = 0; b < B; b++) { const w = bank[b]; let s = 0; for (let i = 0; i < w.length; i += 2) s += A[w[i]] * w[i + 1]; M[t * B + b] = s; sum += s; }
      if (onProgress && t % 4096 === 0) onProgress(t / count);
    });
    const ref = sum / (count * B) + 1e-9;
    for (let i = 0; i < M.length; i++) M[i] = Math.log1p(10 * M[i] / ref);
    const all = new Float32Array(count), low = new Float32Array(count);
    for (let t = 2; t < count; t++) {
      let s = 0, l = 0;
      for (let b = 0; b < B; b++) {
        const p = (t - 2) * B + b; // so với lân cận để tiếng rung không thành tiếng gõ
        const before = Math.max(M[p], b ? M[p - 1] : 0, b < B - 1 ? M[p + 1] : 0), d = M[t * B + b] - before;
        if (d > 0) { s += d; if (b < 5) l += d; }
      }
      all[t] = s / B; low[t] = l / 5;
    }
    const level = (a) => { // trừ mức nền quanh đó, chia cho độ mạnh chung
      const W = 60, pre = new Float64Array(count + 1), out = new Float32Array(count);
      for (let t = 0; t < count; t++) pre[t + 1] = pre[t] + a[t];
      let e = 0;
      for (let t = 0; t < count; t++) { const i = Math.max(0, t - W), j = Math.min(count, t + W + 1); out[t] = Math.max(0, a[t] - (pre[j] - pre[i]) / (j - i)); e += out[t] * out[t]; }
      const k = 1 / (Math.sqrt(e / count) + 1e-9);
      for (let t = 0; t < count; t++) out[t] *= k;
      return out;
    };
    return { all: level(all), low: level(low), count };
  }

  const PMIN = 28, PMAX = 110; // khoảng cách phách tính bằng khung: 214 xuống 55 phách/phút

  function tempoScores(o) {
    const n = o.count, y = new Float32Array(n);
    for (let t = 1; t < n - 1; t++) y[t] = 0.25 * o.all[t - 1] + 0.5 * o.all[t] + 0.25 * o.all[t + 1] + 0.3 * o.low[t];
    const L = PMAX * 4 + 4, ac = new Float64Array(L + 1);
    const step = n > 60000 ? 2 : 1;
    for (let lag = 0; lag <= L; lag++) { let s = 0; for (let t = lag; t < n; t += step) s += y[t] * y[t - lag]; ac[lag] = s / Math.max(1, (n - lag)); }
    let mean = 0; for (let l = PMIN; l <= L; l++) mean += ac[l]; mean /= L - PMIN + 1;
    const at = (l) => { const i = Math.round(l); return Math.max(ac[i - 1] || 0, ac[i] || 0, ac[i + 1] || 0) - mean; };
    const out = new Float64Array(PMAX + 1);
    for (let p = PMIN; p <= PMAX; p++) {
      const bpm = 60 * FPS / p, prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 112) / 0.55, 2));
      out[p] = Math.max(0, at(p) + 0.7 * at(2 * p) + 0.3 * at(3 * p) + 0.6 * at(4 * p)) * prior;
    }
    return out;
  }

  /* Tìm chuỗi phách hợp nhất: trạng thái là (khoảng cách phách, vị trí trong phách), chỉ đổi tốc độ ở đầu phách. */
  function trackBeats(o) {
    const n = o.count, K = PMAX - PMIN + 1, tempo = tempoScores(o);
    let best = 0; for (let p = PMIN; p <= PMAX; p++) best = Math.max(best, tempo[p]);
    if (!(best > 0)) return { beats: [], strength: 0 };
    const obs = new Float32Array(n), off = new Float32Array(n);
    for (let t = 0; t < n; t++) {
      const a = Math.max(o.all[t], 0.8 * (o.all[t - 1] || 0), 0.8 * (o.all[t + 1] || 0)) + 0.35 * o.low[t];
      obs[t] = 1.6 * Math.log1p(1.5 * Math.min(a, 6)); off[t] = -0.02 * Math.min(a, 6);
    }
    // score[k][t]: điểm tốt nhất khi có một phách ở khung t và phách kế trước cách p khung
    const D = new Float32Array(n * K).fill(-1e9), from = new Uint8Array(n * K), bias = new Float32Array(K);
    for (let k = 0; k < K; k++) bias[k] = 1.3 * Math.log(tempo[k + PMIN] / best + 0.02);
    const J = 5, pen = new Float32Array(J + 1);
    const acc = new Float64Array(n + 1); for (let t = 0; t < n; t++) acc[t + 1] = acc[t] + off[t];
    for (let t = 0; t < n; t++) {
      for (let k = 0; k < K; k++) {
        const p = k + PMIN, q = t - p, cell = t * K + k;
        // Chuẩn hóa theo thời gian: phách dày không được lợi chỉ vì nhiều phách
        const gain = obs[t] + (bias[k] - 1.15) * p / 50;
        if (q < 0) { D[cell] = gain; from[cell] = 255; continue; }
        let top = -1e9, arg = k;
        for (let d = -J; d <= J; d++) {
          const j = k + d; if (j < 0 || j >= K) continue;
          const change = Math.log((j + PMIN) / p), v = D[q * K + j] - 900 * change * change - (d ? 0.4 : 0);
          if (v > top) { top = v; arg = j; }
        }
        D[cell] = top + gain + acc[t] - acc[q + 1]; from[cell] = arg;
      }
    }
    let bt = n - 1, bk = 0, bv = -1e9;
    for (let t = Math.max(0, n - PMAX); t < n; t++) for (let k = 0; k < K; k++) if (t + k + PMIN >= n && D[t * K + k] > bv) { bv = D[t * K + k]; bt = t; bk = k; }
    const beats = [];
    for (;;) { beats.push(bt / FPS); const f = from[bt * K + bk]; const q = bt - bk - PMIN; if (f === 255 || q < 0) break; bt = q; bk = f; }
    beats.reverse();
    // Độ rõ của nhịp: tiếng gõ ở phách so với giữa hai phách
    let on = 0, mid = 0;
    for (let i = 0; i + 1 < beats.length; i++) {
      const a = Math.round(beats[i] * FPS), b = Math.round(beats[i + 1] * FPS), w = (c) => Math.max(o.all[c - 1] || 0, o.all[c] || 0, o.all[c + 1] || 0);
      on += w(a); mid += (w(Math.round(a + (b - a) * 0.33)) + w(Math.round(a + (b - a) * 0.67))) / 2;
    }
    return { beats, strength: on / (on + mid + 1e-9) };
  }

  /* ---------- Chia đoạn theo phách và gom phổ ---------- */

  function segments(N, beats, duration) {
    const cuts = [0];
    const push = (t) => { if (t - cuts[cuts.length - 1] > 0.15 && t < duration - 0.1) cuts.push(t); };
    const fill = (a, b, step) => { const k = Math.max(1, Math.round((b - a) / step)); for (let i = 1; i <= k; i++) push(a + (b - a) * i / k); };
    if (beats.length < 4) fill(0, duration, 0.5);
    else {
      const d = median(beats.slice(1).map((v, i) => v - beats[i])), step = d > 0.75 ? d / 2 : d;
      fill(0, beats[0], step);
      for (let i = 0; i + 1 < beats.length; i++) fill(beats[i], beats[i + 1], step);
      fill(beats[beats.length - 1], duration, step);
    }
    const n = cuts.length; cuts.push(duration);
    const X = new Float32Array(n * NOTES), loud = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let a = Math.round(cuts[i] / HOP + 0.2), b = Math.round(cuts[i + 1] / HOP - 0.2);
      if (b < a) a = b = Math.round((cuts[i] + cuts[i + 1]) / 2 / HOP);
      a = Math.min(N.count - 1, Math.max(0, a)); b = Math.min(N.count - 1, Math.max(a, b));
      for (let t = a; t <= b; t++) { for (let k = 0; k < NOTES; k++) X[i * NOTES + k] += N.S[t * NOTES + k]; loud[i] += N.loud[t]; }
      for (let k = 0; k < NOTES; k++) X[i * NOTES + k] /= b - a + 1;
      loud[i] /= b - a + 1;
    }
    return { cuts, n, X, loud };
  }

  /* ---------- Mạng nhận hợp âm ---------- */

  const Q = 7, STATES = 12 * Q + 1; // 7 loại trên 12 nốt gốc, và "không có hợp âm"
  const TYPES = [
    { id: 'maj', sign: '', base: 'maj', name: 'trưởng', tones: [0, 4, 7] },
    { id: 'min', sign: 'm', base: 'min', name: 'thứ', tones: [0, 3, 7] },
    { id: '7', sign: '7', base: 'maj', name: 'bảy', tones: [0, 4, 7, 10] },
    { id: 'maj7', sign: 'maj7', base: 'maj', name: 'trưởng bảy trưởng', tones: [0, 4, 7, 11] },
    { id: 'min7', sign: 'm7', base: 'min', name: 'thứ bảy', tones: [0, 3, 7, 10] },
    { id: 'dim', sign: 'dim', base: 'dim', name: 'giảm', tones: [0, 3, 6] },
    { id: 'sus4', sign: 'sus4', base: 'sus4', name: 'treo bốn', tones: [0, 5, 7] }
  ];

  let model = null;
  function loadModel() {
    if (model) return model;
    const M = root.HopAm.MODEL;
    if (!M) throw new Error('Chưa nạp hop-am-model.js');
    const out = { h1: M.h1, h2: M.h2, w: M.w };
    for (const key of Object.keys(M.p)) {
      const raw = atob(M.p[key].d), n = raw.length / 2, a = new Float32Array(n);
      for (let i = 0; i < n; i++) { const v = raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8); a[i] = (v > 32767 ? v - 65536 : v) * M.p[key].s; }
      out[key] = a;
    }
    return (model = out);
  }

  /* Điểm log của từng hợp âm ở từng đoạn. Cùng một mạng nghe 12 lần, mỗi lần lấy một nốt làm gốc,
   * nên Đô trưởng và Rê trưởng được nhận ra như nhau. */
  function chordScores(seg) {
    const M = loadModel(), { h1, h2, w } = M, n = seg.n, Z = new Float32Array(n * NOTES), sd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let m = 0, v = 0;
      for (let k = 0; k < NOTES; k++) m += seg.X[i * NOTES + k]; m /= NOTES;
      for (let k = 0; k < NOTES; k++) { const d = seg.X[i * NOTES + k] - m; v += d * d; }
      sd[i] = Math.sqrt(v / NOTES);
      const s = 1 / Math.max(sd[i], 0.25);
      for (let k = 0; k < NOTES; k++) Z[i * NOTES + k] = (seg.X[i * NOTES + k] - m) * s;
    }
    const E = new Float32Array(n * STATES), F = new Float32Array(3 * NOTES), A = new Float32Array(h1), B = new Float32Array(h2);
    const row = (i) => Math.min(n - 1, Math.max(0, i)) * NOTES;
    for (let i = 0; i < n; i++) {
      const c = row(i), p1 = row(i - 1), p2 = row(i - 2), q1 = row(i + 1), q2 = row(i + 2);
      for (let k = 0; k < NOTES; k++) { F[k] = Z[c + k]; F[NOTES + k] = (Z[p1 + k] + Z[p2 + k]) / 2; F[2 * NOTES + k] = (Z[q1 + k] + Z[q2 + k]) / 2; }
      const e = i * STATES;
      for (let r = 0; r < 12; r++) {
        A.set(M.ab);
        for (let ch = 0; ch < 3; ch++) for (let k = 0; k < w; k++) {
          const x = F[ch * NOTES + r + k], at = (ch * w + k) * h1;
          for (let j = 0; j < h1; j++) A[j] += x * M.a[at + j];
        }
        B.set(M.bb);
        for (let j = 0; j < h1; j++) if (A[j] > 0) for (let l = 0; l < h2; l++) B[l] += A[j] * M.b[j * h2 + l];
        const pc = (LOW + r) % 12;
        for (let t = 0; t < Q; t++) { let s = M.cb[t]; for (let l = 0; l < h2; l++) if (B[l] > 0) s += B[l] * M.c[l * Q + t]; E[e + pc * Q + t] = s; }
      }
      E[e + 12 * Q] = Math.log(seg.loud[i] + 1e-3) * M.g[0] + sd[i] * M.g[1] + M.gb[0];
      let top = -1e9, sum = 0;
      for (let s = 0; s < STATES; s++) top = Math.max(top, E[e + s]);
      for (let s = 0; s < STATES; s++) sum += Math.exp(E[e + s] - top);
      const z = top + Math.log(sum);
      for (let s = 0; s < STATES; s++) E[e + s] = Math.max(-9, E[e + s] - z);
    }
    return E;
  }

  /* Chuỗi hợp âm hợp lý nhất. change[i]: log tỉ lệ đổi hợp âm ngay trước đoạn i. prior[i]: điểm thêm theo tông. */
  function decode(E, n, change, prior) {
    const M = loadModel(), W = 0.75, tr = new Float32Array(STATES * STATES);
    for (let a = 0; a < STATES; a++) for (let b = 0; b < STATES; b++) {
      let v;
      if (a === 12 * Q || b === 12 * Q) v = -3.5;
      else { const ra = Math.floor(a / Q), rb = Math.floor(b / Q); v = 0.7 * M.T[(a % Q) * 12 * Q + ((rb - ra + 12) % 12) * Q + b % Q]; }
      tr[a * STATES + b] = v;
    }
    let D = new Float32Array(STATES); const from = new Uint8Array(n * STATES);
    for (let s = 0; s < STATES; s++) D[s] = W * E[s] + (prior ? prior[s] : 0);
    for (let i = 1; i < n; i++) {
      const N = new Float32Array(STATES), c = change[i];
      for (let b = 0; b < STATES; b++) {
        let top = D[b], arg = b;
        for (let a = 0; a < STATES; a++) { if (a === b) continue; const v = D[a] + c + tr[a * STATES + b]; if (v > top) { top = v; arg = a; } }
        N[b] = top + W * E[i * STATES + b] + (prior ? prior[i * STATES + b] : 0); from[i * STATES + b] = arg;
      }
      D = N;
    }
    let s = 0; for (let k = 1; k < STATES; k++) if (D[k] > D[s]) s = k;
    const path = new Uint8Array(n);
    for (let i = n - 1; i >= 0; i--) { path[i] = s; s = from[i * STATES + s]; }
    return path;
  }

  /* ---------- Tông ---------- */

  /* Cho mỗi đoạn một tông trong 24 tông. Chỉ đổi tông khi phần sau bài nghiêng hẳn sang tông mới. */
  function keys(E, path, seg) {
    const M = loadModel(), n = seg.n, D = new Float64Array(24), from = new Uint8Array(n * 24), total = new Float64Array(24);
    const like = new Float32Array(24 * STATES);
    for (let k = 0; k < 24; k++) for (let s = 0; s < 12 * Q; s++) like[k * STATES + s] = M.K[(k < 12 ? 0 : 1) * 12 * Q + ((Math.floor(s / Q) - k % 12 + 12) % 12) * Q + s % Q];
    const SWITCH = 9;
    for (let i = 0; i < n; i++) {
      let top = 0; for (let k = 1; k < 24; k++) if (D[k] > D[top]) top = k;
      const base = D[top], d = Math.min(1, seg.cuts[i + 1] - seg.cuts[i]), s = path[i];
      for (let k = 0; k < 24; k++) {
        const stay = D[k] >= base - SWITCH; from[i * 24 + k] = stay ? k : top;
        const v = s < 12 * Q ? 0.5 * d * like[k * STATES + s] : 0;
        D[k] = (stay ? D[k] : base - SWITCH) + v; total[k] += v;
      }
    }
    let k = 0; for (let j = 1; j < 24; j++) if (D[j] > D[k]) k = j;
    const at = new Uint8Array(n);
    for (let i = n - 1; i >= 0; i--) { at[i] = k; k = from[i * 24 + k]; }
    const prior = new Float32Array(n * STATES);
    for (let i = 0; i < n; i++) for (let s = 0; s < 12 * Q; s++) prior[i * STATES + s] = 0.12 * Math.max(-6, like[at[i] * STATES + s]);
    return { at, prior, like, total };
  }

  /* ---------- Ô nhịp ---------- */

  const salience = (a, t) => { const i = Math.round(t * FPS); return Math.log1p(Math.max(a[i - 1] || 0, a[i] || 0, a[i + 1] || 0)); };

  /* Phách dò được có thể nhanh gấp đôi nhịp thật (đếm cả móc đơn). Trọng số khớp trên 299 bài thử. */
  function shouldHalve(o, beats) {
    const m = (a, f) => { let s = 0, c = 0; beats.forEach((t, i) => { const v = f(t, i); if (v !== null) { s += salience(a, v); c++; } }); return s / Math.max(1, c); };
    const e = (p) => (t, i) => (i % 2 === p ? t : null), h = (t, i) => (i + 1 < beats.length ? (t + beats[i + 1]) / 2 : null);
    const a0 = m(o.all, e(0)), a1 = m(o.all, e(1)), l0 = m(o.low, e(0)), l1 = m(o.low, e(1));
    const bpm = 60 / median(beats.slice(1).map((v, i) => v - beats[i])), x = Math.log2(bpm / 120);
    if (bpm < 90) return false;
    const v = -0.51 + 2.63 * x - 0.27 * x * x + 5.01 * Math.abs(a0 - a1) / (a0 + a1 + 1e-6) + 1.58 * Math.abs(l0 - l1) / (l0 + l1 + 0.01) - 3.7 * m(o.all, h) / (a0 + a1 + 1e-6) - 0.81 * m(o.low, h) / (l0 + l1 + 0.01);
    return v > 0.3;
  }

  /* Phách nào hay là phách mạnh: hợp âm thường đổi ở đó và tiếng trầm rơi vào đó. */
  function phase(o, beats, every, changes) {
    const score = new Float64Array(every), count = new Float64Array(every);
    const near = (t) => { for (const c of changes) if (Math.abs(c - t) < 0.12) return 1; return 0; };
    beats.forEach((t, i) => { score[i % every] += 2.2 * near(t) + 0.45 * salience(o.low, t) + 0.1 * salience(o.all, t); count[i % every]++; });
    let best = 0;
    for (let k = 0; k < every; k++) { score[k] /= Math.max(1, count[k]); if (score[k] > score[best]) best = k; }
    let rest = 0; for (let k = 0; k < every; k++) if (k !== best) rest += score[k] / (every - 1);
    return { first: best, margin: score[best] - rest, score };
  }

  /* ---------- Gộp lại ---------- */

  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const VI = { C: 'Đô', D: 'Rê', E: 'Mi', F: 'Fa', G: 'Son', A: 'La', B: 'Si' };
  const usesFlats = (k) => [5, 10, 3, 8, 1].includes(k < 12 ? k : (k + 3) % 12); // Fa, Si giáng, Mi giáng, La giáng, Rê giáng trưởng và các tông thứ cùng bộ dấu
  const noteName = (pc, flats) => (flats ? FLAT : SHARP)[pc];
  const noteVi = (name) => VI[name[0]] + (name[1] === '#' ? ' thăng' : name[1] === 'b' ? ' giáng' : '');

  function analyze(pcm, sampleRate, options) {
    const report = (options && options.onProgress) || (() => {}), duration = pcm.length / sampleRate;
    const x = resample(pcm, sampleRate, SR); report(0.1);
    let peak = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
    const empty = { duration, bpm: null, steady: false, beatClear: 0, meter: null, beats: [], downbeats: [], key: null, keys: [], chords: [], tuning: 0, unsure: true };
    if (peak < 1e-3 || duration < 2) return empty;
    const h = options && options.harmonic ? resample(options.harmonic, options.harmonicRate || sampleRate, SR) : x;
    const N = notes(h, (v) => report(0.1 + 0.45 * v)), o = onsets(x, (v) => report(0.55 + 0.3 * v)), B = trackBeats(o);
    report(0.9);
    const seg = segments(N, B.beats, duration), E = chordScores(seg), n = seg.n;
    let change = new Float32Array(n).fill(Math.log(0.25));
    let path = decode(E, n, change, null);
    const changesOf = (p) => { const c = []; for (let i = 1; i < n; i++) if (p[i] !== p[i - 1]) c.push(seg.cuts[i]); return c; };

    // Chọn mức phách, rồi tìm phách đầu ô nhịp
    let beats = B.beats;
    if (beats.length >= 8 && shouldHalve(o, beats)) { const p = phase(o, beats, 2, changesOf(path)).first; beats = beats.filter((_, i) => i % 2 === p); }
    let meter = null, first = 0;
    if (beats.length >= 12) {
      const four = phase(o, beats, 4, changesOf(path)), three = phase(o, beats, 3, changesOf(path));
      if (three.margin > four.margin * 1.25 + 0.12) { meter = 3; first = three.first; } else { meter = 4; first = four.first; }
    }
    const downbeats = meter ? beats.filter((_, i) => i % meter === first) : [];

    // Lượt hai: biết đầu ô nhịp và tông rồi thì đoán lại hợp âm
    const where = new Map(); beats.forEach((t, i) => where.set(t.toFixed(3), meter ? (i - first + meter * 4) % meter : -1));
    for (let i = 0; i < n; i++) {
      const p = where.get(seg.cuts[i].toFixed(3));
      change[i] = Math.log(!meter ? 0.25 : p === 0 ? 0.6 : p === 2 && meter === 4 ? 0.33 : p === undefined ? 0.08 : 0.14);
    }
    const K1 = keys(E, path, seg);
    path = decode(E, n, change, K1.prior);
    const K2 = keys(E, path, seg);

    const chords = [], keyList = [];
    const describeKey = (k) => { const flats = usesFlats(k), name = noteName(k % 12, flats), minor = k >= 12; return { root: k % 12, mode: minor ? 'min' : 'maj', name: name + (minor ? 'm' : ''), vi: noteVi(name) + (minor ? ' thứ' : ' trưởng'), flats }; };
    for (let i = 0; i < n; i++) {
      const k = K2.at[i], last = keyList[keyList.length - 1];
      if (last && last.k === k) last.end = seg.cuts[i + 1]; else keyList.push({ k, start: seg.cuts[i], end: seg.cuts[i + 1], ...describeKey(k) });
    }
    for (let i = 0; i < n; i++) {
      const s = path[i], last = chords[chords.length - 1];
      let sure = 0;
      if (s === 12 * Q) sure = Math.exp(E[i * STATES + s]);
      else { const base = TYPES[s % Q].base; for (let t = 0; t < Q; t++) if (TYPES[t].base === base) sure += Math.exp(E[i * STATES + Math.floor(s / Q) * Q + t]); }
      const d = seg.cuts[i + 1] - seg.cuts[i];
      if (last && last.s === s) { last.end = seg.cuts[i + 1]; last.sum += sure * d; continue; }
      const c = { s, start: seg.cuts[i], end: seg.cuts[i + 1], sum: sure * d };
      if (s === 12 * Q) Object.assign(c, { root: null, type: 'N', label: null, simple: null, vi: 'không có hợp âm', notes: [] });
      else {
        const flats = keyList.find((q) => c.start < q.end).flats, name = noteName(Math.floor(s / Q), flats), type = TYPES[s % Q];
        Object.assign(c, { root: Math.floor(s / Q), type: type.id, label: name + type.sign, simple: name + (type.base === 'min' ? 'm' : type.base === 'dim' ? 'dim' : type.base === 'sus4' ? 'sus4' : ''),
          vi: noteVi(name) + ' ' + type.name, notes: type.tones.map((v) => noteName((Math.floor(s / Q) + v) % 12, flats)) });
      }
      chords.push(c);
    }
    let sure = 0, time = 0;
    for (const c of chords) { c.confidence = c.sum / (c.end - c.start); if (c.label) { sure += c.sum; time += c.end - c.start; } delete c.sum; delete c.s; }

    // Tốc độ: trung vị theo cửa sổ 8 phách để không bị làm tròn theo khung 10 ms
    let bpm = null, steady = false;
    if (beats.length >= 5) {
      const w = Math.min(8, beats.length - 1), r = [];
      for (let i = 0; i + w < beats.length; i++) r.push(60 * w / (beats[i + w] - beats[i]));
      r.sort((a, b) => a - b); bpm = r[r.length >> 1];
      steady = r[Math.floor(r.length * 0.9)] / r[Math.floor(r.length * 0.1)] < 1.06;
      if (steady) bpm = 60 * (beats.length - 1) / (beats[beats.length - 1] - beats[0]);
    }
    const span = {}; for (const q of keyList) span[q.k] = (span[q.k] || 0) + q.end - q.start;
    const main = +Object.keys(span).sort((a, b) => span[b] - span[a])[0], key = time > 0 ? describeKey(main) : null;
    if (key) { // tông đứng nhì và mức chênh, để trang biết khi nào nên ghi "có thể"
      const order = [...K2.total.keys()].filter((k) => k !== main).sort((a, b) => K2.total[b] - K2.total[a]);
      key.other = keyList.length > 1 ? null : describeKey(order[0]).vi; key.margin = (K2.total[main] - K2.total[order[0]]) / Math.max(1, time);
    }
    for (const q of keyList) delete q.k;
    report(1);
    const confidence = time ? sure / time : 0;
    return { duration, bpm, steady, beatClear: B.strength, meter, beats, downbeats, key, keys: key ? keyList : [], chords, tuning: N.tuning, confidence, unsure: confidence < 0.6 || time < 0.2 * duration };
  }

  const api = { analyze, chordScores, decode, segments, notes, onsets, trackBeats, tempoScores, resample, median, LOW, NOTES, HOP, FPS, SR };
  root.HopAm = Object.assign(root.HopAm || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HopAm;
})(typeof self !== 'undefined' ? self : globalThis);
