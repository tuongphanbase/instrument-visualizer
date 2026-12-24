/* Biến điểm thô của mô hình thành lúc bật, lúc tắt và độ sáng của từng nhạc cụ.
 * Không phụ thuộc mô hình nào: chỉ cần scores[id] theo thời gian và ngưỡng của từng nhạc cụ. */
(() => {
  const STEP = 0.05;          // giây mỗi bước của kết quả gửi về trang
  const MIN_ON = 0.9;         // đoạn chơi ngắn hơn thế này bị bỏ, để đèn không nháy
  const MAX_GAP = 1.4;        // khoảng nghỉ ngắn hơn thế này được nối lại
  const MIN_TOTAL = 1.8;      // tổng thời gian chơi tối thiểu để tính là có trong bài
  const MIN_SHARE = 0.02;
  const SILENCE = 0.03;

  const median3 = (a) => a.map((v, i) => {
    const x = a[Math.max(0, i - 1)], y = v, z = a[Math.min(a.length - 1, i + 1)];
    return Math.max(Math.min(x, y), Math.min(Math.max(x, y), z));
  });
  const blur = (a) => a.map((v, i) => 0.25 * a[Math.max(0, i - 1)] + 0.5 * v + 0.25 * a[Math.min(a.length - 1, i + 1)]);

  /* Độ to theo thời gian của cả bài, của dải trầm, và lực gõ (độ to tăng đột ngột). */
  function envelopes(pcm, sr, n) {
    const size = Math.round(sr * STEP), all = new Float32Array(n), low = new Float32Array(n), hit = new Float32Array(n);
    const k = 1 - Math.exp(-2 * Math.PI * 160 / sr);
    let lp = 0, lp2 = 0, prevHigh = 0;
    for (let i = 0; i < n; i++) {
      let e = 0, l = 0, h = 0, m = 0;
      for (let j = i * size, end = Math.min(pcm.length, j + size); j < end; j++) {
        const x = pcm[j]; lp += k * (x - lp); lp2 += k * (lp - lp2);
        const hi = x - lp; e += x * x; l += lp2 * lp2; h += hi * hi; m++;
      }
      m = m || 1; all[i] = Math.sqrt(e / m); low[i] = Math.sqrt(l / m);
      const high = Math.sqrt(h / m); hit[i] = Math.max(0, high - prevHigh * 0.8); prevHigh = high;
    }
    const norm = (a) => {
      const s = Float32Array.from(a).sort(), top = s[Math.floor(0.98 * (s.length - 1))] || 1e-9;
      return a.map((v) => Math.min(1, v / top));
    };
    const pulse = norm(hit);
    for (let i = 1; i < n; i++) pulse[i] = Math.max(pulse[i], pulse[i - 1] * 0.72);
    return { all: norm(all), low: norm(low), pulse };
  }

  /* Bản phối dày làm mọi điểm đều thấp. Nếu chưa ra đủ hai nhạc cụ thì hạ ngưỡng dần,
   * và báo unsure để trang nói rõ kết quả chỉ để tham khảo. */
  self.buildResult = (pcm, sr, raw, thresholds, parts) => {
    const duration = pcm.length / sr, n = Math.max(1, Math.ceil(duration / STEP)), env = envelopes(pcm, sr, n);
    // Đã tách bài thì trống và bass sáng theo đúng phần của mình, không theo tiếng cả bài
    if (parts) { env.pulse = envelopes(parts.drums, sr, n).pulse; env.low = envelopes(parts.bass, sr, n).all; }
    const sure = pick(raw, thresholds, env, duration, n);
    let instruments = sure, unsure = false;
    const fixed = self.Viet ? self.Viet.IDS : []; // nhạc cụ Việt có ngưỡng riêng, không hạ
    for (const k of [0.6, 0.35]) {
      if (instruments.length >= 2 || (sure[0] && (parts || sure[0].confidence > 0.5))) break;
      const more = pick(raw, Object.fromEntries(Object.entries(thresholds).map(([id, v]) => [id, fixed.includes(id) ? v : v * k])), env, duration, n);
      if (more.length > instruments.length) { instruments = more; unsure = true; }
    }
    instruments.sort((a, b) => b.share - a.share);
    return { duration, hop: STEP, n, envelope: env.all, instruments, unsure };
  };

  self.pickInstruments = pick;
  self.soundEnvelopes = envelopes;

  function pick(raw, thresholds, env, duration, n) {
    const instruments = [];
    const sampleAt = (a, t) => {
      const x = Math.max(0, Math.min(a.length - 1, (t - raw.offset) / raw.hop)), i = Math.floor(x), f = x - i;
      return a[i] * (1 - f) + a[Math.min(a.length - 1, i + 1)] * f;
    };
    for (const id of Object.keys(thresholds)) {
      const p = blur(median3(raw.scores[id])), on = thresholds[id], off = on * 0.55;
      const prob = new Float32Array(n); let playing = false; const spans = [];
      for (let i = 0; i < n; i++) {
        const v = prob[i] = env.all[i] < SILENCE ? 0 : sampleAt(p, (i + 0.5) * STEP);
        if (!playing && v >= on) { playing = true; spans.push([i, i + 1]); }
        else if (playing && v < off) playing = false;
        if (playing) spans[spans.length - 1][1] = i + 1;
      }
      const joined = [];
      for (const s of spans) {
        const last = joined[joined.length - 1];
        if (last && (s[0] - last[1]) * STEP < MAX_GAP) last[1] = s[1]; else joined.push(s);
      }
      const kept = joined.filter((s) => (s[1] - s[0]) * STEP >= Math.min(MIN_ON, duration / 3));
      const total = kept.reduce((a, s) => a + (s[1] - s[0]) * STEP, 0);
      if (total < Math.min(MIN_TOTAL, duration / 3) || total / duration < MIN_SHARE) continue;
      const level = new Float32Array(n), beat = id === 'drums' ? env.pulse : id === 'bass' ? env.low : env.all;
      let sum = 0, count = 0;
      for (const [a, b] of kept) for (let i = a; i < b; i++) {
        const sure = Math.sqrt(Math.max(0, Math.min(1, (prob[i] - off) / Math.max(0.05, 5 * on - off))));
        const edge = Math.min(1, (i - a + 1) / 4, (b - i) / 4);
        level[i] = Math.max(0.05, edge * (0.45 + 0.55 * sure) * (0.6 + 0.4 * beat[i]));
        sum += sure; count++;
      }
      instruments.push({ id, share: total / duration, confidence: sum / count, level, segments: kept.map(([a, b]) => [a * STEP, Math.min(duration, b * STEP)]) });
    }
    return instruments;
  }
})();
