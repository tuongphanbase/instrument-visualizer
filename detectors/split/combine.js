/* Ghép điểm sau khi tách bài. Trống và bass đo bằng độ to của phần đã tách; các nhạc cụ khác do mô hình nhận diện
 * nghe riêng phần giọng hát và phần còn lại. Phần nào nhỏ hơn hẳn cả bài thì chỉ là tiếng rò, nên bị giảm điểm. */
(() => {
  const WINDOW = 0.975; // giây, bằng một lần nghe của mô hình
  const clamp = (v) => Math.max(0, Math.min(1, v));

  self.combineScores = (raws, pcm, parts, rate) => {
    const { hop, offset } = raws[0], ids = Object.keys(raws[0].scores), n = raws[0].scores[ids[0]].length;
    const power = (x) => {
      const sum = new Float64Array(x.length + 1);
      for (let i = 0; i < x.length; i++) sum[i + 1] = sum[i] + x[i] * x[i];
      return (i) => { const a = Math.round(i * hop * rate), b = Math.min(x.length, a + Math.round(WINDOW * rate)); return Math.sqrt((sum[b] - sum[Math.min(a, x.length)]) / (WINDOW * rate)); };
    };
    const whole = power(pcm), level = [parts.drums, parts.bass, parts.other, parts.vocals].map(power);
    const scores = Object.fromEntries(ids.map((id) => [id, new Float32Array(n)]));
    for (let i = 0; i < n; i++) {
      const total = whole(i) + 1e-6, db = level.map((f) => 20 * Math.log10(f(i) / total + 1e-9));
      const other = clamp((db[2] + 35) / 15), voice = clamp((db[3] + 35) / 15);
      for (const id of ids) scores[id][i] = Math.max(raws[0].scores[id][i] * other, raws[1].scores[id][i] * voice);
      // Guitar điện và guitar thùng hay bị nghe lẫn: chỉ giữ cả hai khi điểm gần nhau
      const e = scores.elgtr[i], g = scores.acgtr[i];
      if (e < g / 2) scores.elgtr[i] = 0; else if (g < e / 2) scores.acgtr[i] = 0;
      scores.drums[i] = clamp((db[0] + 30) / 30);
      scores.bass[i] = clamp((db[1] + 30) / 30);
    }
    return { hop, offset, scores };
  };

  self.listenToParts = async (detector, pcm, parts, onProgress) => {
    const loud = (x) => { let top = 1e-9; for (let i = 0; i < x.length; i++) top = Math.max(top, Math.abs(x[i])); return x.map((v) => v / top * 0.8); };
    const a = await detector.run(loud(parts.other), (v) => onProgress(v / 2), true);
    const b = await detector.run(loud(parts.vocals), (v) => onProgress(0.5 + v / 2), true);
    return self.combineScores([a, b], pcm, parts, 16000);
  };
})();
