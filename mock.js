/* Kết quả giả để thử giao diện (#demo): 90 giây, 7 nhạc cụ, kèm một tệp WAV tự tạo khớp với kết quả. */
(function () {
  'use strict';
  const DURATION = 90, HOP = 0.05, N = DURATION / HOP;

  // [id, nốt Hz, số nhịp giữa hai lần ngân, các đoạn chơi]
  const PARTS = [
    ['drums', 90, 1, [[8, 44], [50, 86]]],
    ['bass', 65, 1, [[12, 44], [50, 84]]],
    ['piano', 262, 2, [[0, 30], [44, 52], [66, 90]]],
    ['vocal', 440, 4, [[16, 28], [34, 44], [56, 68], [72, 82]]],
    ['elgtr', 196, 2, [[28, 44], [60, 80]]],
    ['strings', 330, 8, [[40, 62], [80, 90]]],
    ['sax', 294, 4, [[46, 54]]]
  ];
  const BEAT = 0.5;

  const instruments = PARTS.map(([id, , every, segments], k) => {
    const level = new Float32Array(N);
    for (const [a, b] of segments) {
      for (let i = Math.round(a / HOP); i < Math.min(N, Math.round(b / HOP)); i++) {
        const t = i * HOP;
        const pulse = Math.exp(-((t - a) % (BEAT * every)) / (BEAT * every) * 2.2);
        const edge = Math.min(1, (t - a + HOP) / 0.3, (b - t) / 0.3);
        level[i] = Math.max(0.05, edge * (0.35 + 0.6 * pulse) * (0.85 + 0.15 * Math.sin(t * 0.7 + k)));
      }
    }
    const played = segments.reduce((s, [a, b]) => s + b - a, 0);
    return { id, share: played / DURATION, confidence: 0.9 - k * 0.07, level, segments };
  }).sort((a, b) => b.share - a.share);

  const envelope = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    envelope[i] = Math.min(1, instruments.reduce((s, x) => s + x.level[i], 0) / 3.2);
  }

  // WAV 8 kHz, 8 bit: mỗi nhạc cụ một nốt đơn giản
  const RATE = 8000, total = DURATION * RATE;
  const bytes = new Uint8Array(44 + total), v = new DataView(bytes.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + total, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  text(36, 'data'); v.setUint32(40, total, true);
  const tones = instruments.map((x) => [x.level, 2 * Math.PI * PARTS.find((p) => p[0] === x.id)[1] / RATE]);
  for (let i = 0; i < total; i++) {
    const step = Math.min(N - 1, Math.floor(i / RATE / HOP));
    let s = 0;
    for (const [level, w] of tones) if (level[step]) s += level[step] * Math.sin(w * i);
    bytes[44 + i] = 128 + s * 22;
  }

  window.MOCK = {
    result: { duration: DURATION, hop: HOP, n: N, envelope, instruments },
    file: new File([bytes], 'Bài thử giao diện.wav', { type: 'audio/wav' })
  };
})();
