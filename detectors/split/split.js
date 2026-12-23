/* Tách bài thành trống, bass, giọng hát và phần còn lại bằng Spleeter 4 phần (Deezer, MIT), trước khi đưa YAMNet nghe.
 * Bài được cắt theo từng đoạn phổ khoảng 12 giây; bốn mạng chia cho vài luồng phụ để chạy song song.
 *
 *   splitSong({ left, right }, onProgress, onSound) -> { drums, bass, other, vocals }   Float32Array mono 16 kHz
 *   vào: 44,1 kHz. onProgress('model' | 'split', 0..1)
 *   onSound([Int16Array x 4]): tiếng hai kênh 44,1 kHz của từng phần, theo thứ tự drums, bass, other, vocals, từng đoạn nối nhau.
 *   Bốn phần cộng lại đúng bằng bài gốc. */
(() => {
  const BASE = 'detectors/split/', N = 4096, HOP = 1024, FRAMES = 512, BINS = 1024, HALF = N / 2, WIDE = HALF + 1;
  const NETS = ['drums', 'bass', 'other', 'vocals'], AHEAD = 2;

  const hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const cos = Float64Array.from({ length: HALF }, (_, i) => Math.cos(2 * Math.PI * i / N));
  const sin = Float64Array.from({ length: HALF }, (_, i) => Math.sin(2 * Math.PI * i / N));
  const order = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1, x = i; b < N; b <<= 1, x >>= 1) r = (r << 1) | (x & 1); return r; });
  const re = new Float64Array(N), im = new Float64Array(N), tr = new Float64Array(N), ti = new Float64Array(N);

  // FFT tại chỗ trên (re, im); dir = -1 là chiều thuận, +1 là chiều ngược (chưa chia N)
  function fft(dir) {
    for (let i = 0; i < N; i++) { const j = order[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let half = 1; half < N; half <<= 1) {
      const stride = HALF / half;
      for (let k = 0; k < half; k++) {
        const c = cos[k * stride], s = dir * sin[k * stride];
        for (let a = k; a < N; a += 2 * half) {
          const b = a + half, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
        }
      }
    }
  }

  /* Đổi 44,1 kHz sang 16 kHz (160/441) theo từng khối, lọc sinc cửa sổ Kaiser để không bị gập phổ. */
  const UP = 160, DOWN = 441, REACH = 10 * DOWN;
  const taps = (() => {
    const i0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / 2 / k) ** 2; s += t; } return s; };
    const h = new Float64Array(2 * REACH + 1); let sum = 0;
    for (let i = -REACH; i <= REACH; i++) { const x = i / DOWN; sum += h[i + REACH] = (i ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * i0(5 * Math.sqrt(1 - (i / REACH) ** 2)); }
    return Float32Array.from(h, (v) => v / sum * UP);
  })();
  self.makeResampler = (length) => {
    const out = new Float32Array(Math.ceil(length * UP / DOWN));
    let buf = new Float32Array(0), base = 0, next = 0;
    return (block, last) => {
      const joined = new Float32Array(buf.length + block.length); joined.set(buf); joined.set(block, buf.length); buf = joined;
      const end = base + buf.length;
      for (; next < out.length; next++) {
        const c = next * DOWN, lo = Math.max(base, Math.ceil((c - REACH) / UP)); let hi = Math.floor((c + REACH) / UP);
        if (hi >= end) { if (!last) break; hi = end - 1; }
        let s = 0;
        for (let k = lo, at = k * UP - c + REACH; k <= hi; k++, at += UP) s += buf[k - base] * taps[at];
        out[next] = s;
      }
      const keep = Math.max(base, Math.floor((next * DOWN - REACH) / UP) - 1);
      if (keep > base) { buf = buf.slice(keep - base); base = keep; }
      return out;
    };
  };

  let crew = null; // { workers, waiting }

  async function hire(onProgress) {
    if (crew) return onProgress('model', 1);
    const res = await fetch(`${BASE}model.json`);
    if (!res.ok) throw new Error(`model.json: ${res.status}`);
    const spec = (await res.json()).nets, total = NETS.reduce((a, n) => a + spec[n].bytes, 0);
    const count = (self.navigator.hardwareConcurrency || 2) >= 4 ? 4 : 2;
    const made = { workers: [], onMask: null, fail: null };
    let got = 0;
    await Promise.all(Array.from({ length: count }, (_, i) => new Promise((resolve, reject) => {
      const w = new Worker(`${BASE}net-worker.js`);
      made.workers.push(w);
      const broken = (m) => { const e = new Error(m); reject(e); if (made.fail) made.fail(e); };
      w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); broken(e.message || 'worker'); };
      w.onmessage = ({ data }) => {
        if (data.type === 'bytes') { got += data.got; onProgress('model', Math.min(1, got / total)); }
        else if (data.type === 'ready') resolve();
        else if (data.type === 'mask') made.onMask(data);
        else broken(data.message);
      };
      w.postMessage({ type: 'load', names: NETS.filter((_, k) => k % count === i), spec });
    }))).catch((e) => { made.workers.forEach((w) => w.terminate()); throw e; });
    crew = made;
  }

  self.splitSong = async ({ left, right }, onProgress, onSound) => {
    await hire(onProgress);
    const length = left.length, frames = Math.ceil((length + N) / HOP), segments = Math.ceil(frames / FRAMES);
    const push = NETS.map(() => self.makeResampler(length)), outs = [];
    const tail = NETS.map(() => [new Float32Array(N), new Float32Array(N)]); // phần chồng sang đoạn sau, trái và phải
    const pending = new Map();

    // Phổ của một đoạn. Khung f bắt đầu ở mẫu f * HOP - N, như mã gốc chèn một khung trống ở đầu.
    function analyse(seg) {
      const spec = [0, 1, 2, 3].map(() => new Float32Array(FRAMES * WIDE)), input = new Float32Array(FRAMES * BINS * 2);
      for (let f = 0; f < FRAMES && seg * FRAMES + f < frames; f++) {
        const start = (seg * FRAMES + f) * HOP - N;
        for (let i = 0; i < N; i++) { const at = start + i, inside = at >= 0 && at < length; re[i] = inside ? left[at] * hann[i] : 0; im[i] = inside ? right[at] * hann[i] : 0; }
        fft(-1);
        for (let k = 0, o = f * WIDE, q = 2 * f * BINS; k < WIDE; k++, o++) { // hai kênh nằm chung trong phần thực và ảo
          const m = (N - k) & (N - 1), a = (re[k] + re[m]) / 2, b = (im[k] - im[m]) / 2, c = (im[k] + im[m]) / 2, d = (re[m] - re[k]) / 2;
          spec[0][o] = a; spec[1][o] = b; spec[2][o] = c; spec[3][o] = d;
          if (k < BINS) { input[q++] = Math.sqrt(a * a + b * b); input[q++] = Math.sqrt(c * c + d * d); }
        }
      }
      return { spec, input };
    }

    function rebuild(seg, { spec, masks }) {
      const count = Math.min(FRAMES, frames - seg * FRAMES), [lr, li, rr, ri] = spec, M = NETS.map((n) => masks[n]);
      const sound = tail.map((two) => two.map((t) => { const s = new Float32Array(count * HOP + N); s.set(t); return s; }));
      const gain = NETS.map(() => new Float32Array(2 * WIDE)), high = new Float64Array(8);
      for (let f = 0; f < count; f++) {
        // Phần nào chiếm bao nhiêu ở từng dải tần. Mạng chỉ nghe tới 11 kHz; cao hơn thì chia theo trung bình của nửa trên.
        high.fill(0);
        for (let k = 0, o = 2 * f * BINS; k < 2 * BINS; k++, o++) {
          let sum = 4e-10;
          for (let p = 0; p < 4; p++) sum += M[p][o] ** 2;
          for (let p = 0; p < 4; p++) { const g = gain[p][k] = (M[p][o] ** 2 + 1e-10) / sum; if (k >= BINS) high[2 * p + (k & 1)] += g; }
        }
        for (let p = 0; p < 4; p++) for (let k = 2 * BINS; k < 2 * WIDE; k++) gain[p][k] = high[2 * p + (k & 1)] / (BINS / 2);
        for (let p = 0; p < 4; p++) { // trái và phải chung một lượt FFT ngược
          const g = gain[p];
          for (let k = 0, o = f * WIDE; k < WIDE; k++, o++) {
            const a = g[2 * k] * lr[o], b = g[2 * k] * li[o], c = g[2 * k + 1] * rr[o], d = g[2 * k + 1] * ri[o];
            re[k] = a - d; im[k] = b + c;
            if (k && k < HALF) { re[N - k] = a + d; im[N - k] = c - b; }
          }
          fft(1);
          const [l, r] = sound[p], at = f * HOP;
          for (let i = 0; i < N; i++) { const w = hann[i] * 2 / 3 / N; l[at + i] += re[i] * w; r[at + i] += im[i] * w; }
        }
      }
      const last = seg === segments - 1, from = seg === 0 ? N : 0, blocks = [];
      const to = last ? Math.min(count * HOP + N, N + length - seg * FRAMES * HOP) : count * HOP;
      sound.forEach(([l, r], p) => {
        const mono = new Float32Array(to - from), both = new Int16Array(2 * (to - from));
        for (let i = from, o = 0; i < to; i++, o++) {
          mono[o] = (l[i] + r[i]) / 2;
          both[2 * o] = Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767)));
          both[2 * o + 1] = Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767)));
        }
        outs[p] = push[p](mono, last);
        blocks.push(both);
        tail[p] = [l.slice(count * HOP), r.slice(count * HOP)];
      });
      if (onSound) onSound(blocks);
    }

    await new Promise((resolve, reject) => {
      let sent = 0, done = 0;
      crew.fail = reject;
      const feed = () => {
        while (sent < segments && sent - done < AHEAD) {
          const { spec, input } = analyse(sent);
          pending.set(sent, { spec, masks: {}, left: NETS.length });
          for (const w of crew.workers) w.postMessage({ type: 'run', seg: sent, input });
          sent++;
        }
      };
      crew.onMask = ({ seg, name, mask }) => {
        try {
          const p = pending.get(seg);
          p.masks[name] = mask;
          if (--p.left) return;
          // Mỗi luồng làm lần lượt nên các đoạn luôn xong theo thứ tự
          pending.delete(seg); rebuild(seg, p); done++;
          onProgress('split', done / segments);
          if (done === segments) resolve(); else feed();
        } catch (e) { reject(e); }
      };
      try { feed(); } catch (e) { reject(e); }
    });
    return Object.fromEntries(NETS.map((n, i) => [n, outs[i]]));
  };
})();
