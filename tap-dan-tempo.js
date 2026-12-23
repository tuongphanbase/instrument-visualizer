/* Luồng riêng tạo ra tiếng để phát: đọc âm thanh đã tách, lặp đoạn, và phát chậm hay nhanh mà không đổi tông.
 *
 * Mọi phần (trống, bass, còn lại, giọng) đi qua cùng một lượt kéo giãn, nên luôn khớp nhau ở mọi tốc độ.
 *
 *   vào { type: 'song', set, frames, sampleRate, blobs }   mỗi blob: hai kênh xen kẽ, Int16. set là 'full' (1 blob) hoặc 'parts' (4 blob)
 *   vào { type: 'start', turn, set, from, rate, loop }     from: mẫu bắt đầu; loop: [đầu, cuối] tính bằng mẫu, hoặc null
 *   vào { type: 'more', turn }                             xin thêm một khúc
 *   ra  { type: 'piece', turn, data, length, marks, end }  data: Float32Array từng kênh; marks: [{ at, song }], mẫu ra thứ at ứng với mẫu song trong bài
 *   ra  { type: 'error', turn, message } */
(function (root) {
  'use strict';

  const PIECE = 0.5;       // giây tiếng ra mỗi khúc
  const FIRST = 0.12;      // khúc đầu ngắn để bấm là nghe được ngay
  const WINDOW = 1.5;      // giây đọc từ Blob mỗi lần
  const FADE = 0.006;      // giây hòa tiếng ở chỗ nối vòng lặp

  const songs = {};
  let engine = null;       // { module, channels, rate, size, inputs, outputs }

  async function getEngine(channels, sampleRate) {
    if (engine && engine.channels === channels && engine.sampleRate === sampleRate) { engine.module._reset(); return engine; }
    const module = engine ? engine.module : await root.SignalsmithStretch();
    if (!engine) module._main();
    module._presetDefault(channels, sampleRate);
    const before = module._inputLatency(), after = module._outputLatency(), size = Math.max(before + after, 4096);
    const at = module._setBuffers(channels, size), list = (from) => Array.from({ length: channels }, (_, c) => at + 4 * size * (from + c));
    engine = { module, channels, sampleRate, size, before, after, inputs: list(0), outputs: list(channels) };
    return engine;
  }

  /* Đọc bài như một dải liền, tự quay về đầu đoạn lặp khi tới cuối đoạn. */
  class Reader {
    constructor(song, from, loop) {
      this.song = song; this.channels = song.blobs.length * 2; this.at = from;
      this.loop = loop && from < loop[1] ? loop : null;
      this.read = 0;                               // số mẫu đã đọc
      this.jumps = [{ read: 0, song: from }];      // từ mẫu đọc thứ read, bài ở mẫu song
      this.cache = null; this.lead = null;
      this.fade = Math.round(FADE * song.sampleRate);
    }

    async load(from, count) {
      const a = Math.max(0, from), b = Math.min(this.song.frames, from + count);
      if (b <= a) return { from: a, to: a, data: null };
      const raw = await Promise.all(this.song.blobs.map((x) => x.slice(a * 4, b * 4).arrayBuffer()));
      return { from: a, to: b, data: raw.map((x) => new Int16Array(x)) };
    }

    // Chép count mẫu của bài, bắt đầu ở from, vào out từ vị trí to. Ngoài bài thì là im lặng.
    copy(box, from, count, out, to) {
      const a = Math.max(from, box.from), b = Math.min(from + count, box.to);
      if (!box.data) return;
      box.data.forEach((pcm, p) => {
        const l = out[2 * p], r = out[2 * p + 1];
        for (let i = a, o = to + a - from, k = 2 * (a - box.from); i < b; i++, o++, k += 2) { l[o] = pcm[k] / 32768; r[o] = pcm[k + 1] / 32768; }
      });
    }

    async pull(count) {
      const out = Array.from({ length: this.channels }, () => new Float32Array(count));
      let done = 0;
      while (done < count) {
        const stop = this.loop ? this.loop[1] : Infinity, n = Math.min(count - done, stop - this.at);
        if (this.at < this.song.frames && !(this.cache && this.at >= this.cache.from && Math.min(this.at + n, this.song.frames) <= this.cache.to)) {
          this.cache = await this.load(this.at, Math.max(n, Math.round(WINDOW * this.song.sampleRate)));
        }
        if (this.at < this.song.frames) this.copy(this.cache, this.at, n, out, done);
        if (this.loop && this.at + n > stop - this.fade) await this.blend(out, done, n);
        this.at += n; done += n; this.read += n;
        if (this.loop && this.at >= stop) { this.at = this.loop[0]; this.jumps.push({ read: this.read, song: this.at }); }
      }
      return out;
    }

    // Vài mili giây cuối đoạn lặp hòa dần sang tiếng ngay trước đầu đoạn, để chỗ nối không bị lụp bụp
    async blend(out, to, count) {
      const [a, b] = this.loop, fade = this.fade;
      if (!this.lead) {
        const box = await this.load(a - fade, fade);
        this.lead = Array.from({ length: this.channels }, () => new Float32Array(fade));
        this.copy(box, a - fade, fade, this.lead, 0);
      }
      for (let i = Math.max(0, b - fade - this.at); i < count; i++) {
        const k = this.at + i - (b - fade), w = (k + 0.5) / fade;
        for (let c = 0; c < this.channels; c++) out[c][to + i] = out[c][to + i] * (1 - w) + this.lead[c][k] * w;
      }
    }

    songAt(read) {
      while (this.jumps.length > 1 && this.jumps[1].read <= read) this.jumps.shift();
      return this.jumps[0].song + read - this.jumps[0].read;
    }
  }

  /* Tạo từng khúc tiếng ra. Tốc độ 1 thì chép thẳng, không qua kéo giãn, nên giữ nguyên chất tiếng. */
  class Maker {
    constructor(song, { from, rate, loop }) {
      this.song = song; this.rate = rate; this.from = from; this.loop = loop;
      this.out = 0; this.straight = Math.abs(rate - 1) < 1e-6;
      this.reader = new Reader(song, from, loop);
    }

    async open() {
      if (this.straight) return;
      const e = this.engine = await getEngine(this.reader.channels, this.song.sampleRate), M = e.module, r = this.reader;
      // Nạp trước phần tiếng quanh điểm bắt đầu, rồi bỏ phần ra bị trễ, để mẫu ra đầu tiên đúng là mẫu from
      const early = e.size - e.before, box = await r.load(this.from - early, early);
      const past = Array.from({ length: r.channels }, () => new Float32Array(early));
      r.copy(box, this.from - early, early, past, 0);
      const ahead = await r.pull(e.before);
      e.inputs.forEach((p, c) => { const h = new Float32Array(M.HEAP8.buffer, p, e.size); h.set(past[c]); h.set(ahead[c], early); });
      M._seek(e.size, this.rate);
      this.fed = 0; this.made = 0;
      await this.stretch(e.after, null);
    }

    // Kéo giãn thêm count mẫu ra, ghi vào sink nếu có
    async stretch(count, sink) {
      const e = this.engine, M = e.module;
      for (let done = 0; done < count;) {
        const n = Math.min(count - done, e.size, Math.floor((e.size - 2) / this.rate)), want = Math.round((this.made + n) * this.rate) - this.fed;
        const input = await this.reader.pull(want);
        e.inputs.forEach((p, c) => new Float32Array(M.HEAP8.buffer, p, want).set(input[c]));
        M._process(want, n);
        if (sink) e.outputs.forEach((p, c) => sink[c].set(new Float32Array(M.HEAP8.buffer, p, n), done));
        this.fed += want; this.made += n; done += n;
      }
    }

    async piece() {
      const rate = this.rate, per = this.song.sampleRate, r = this.reader;
      let n = Math.round((this.out ? PIECE : FIRST) * per), end = false;
      if (!r.loop) {
        const left = Math.max(1, Math.ceil((this.song.frames - this.from) / rate) - this.out);
        if (n >= left) { n = left; end = true; }
      }
      let data;
      if (this.straight) data = await r.pull(n);
      else { data = Array.from({ length: r.channels }, () => new Float32Array(n)); await this.stretch(n, data); }
      // Chỗ nào trong khúc này nhảy về đầu đoạn lặp
      const a = this.out * rate, b = (this.out + n) * rate, marks = [{ at: 0, song: r.songAt(a) }];
      for (const j of r.jumps) if (j.read > a && j.read < b) marks.push({ at: (j.read - a) / rate, song: j.song });
      this.out += n;
      return { data, length: n, marks, end };
    }
  }

  let turn = 0, maker = null, queue = Promise.resolve();

  function onMessage(msg, send) {
    if (msg.type === 'song') { songs[msg.set] = msg; return queue; }
    if (msg.type === 'start') turn = msg.turn;
    const mine = msg.turn;
    queue = queue.then(async () => {
      if (mine !== turn) return;
      if (msg.type === 'start') { maker = new Maker(songs[msg.set], msg); await maker.open(); }
      if (!maker || mine !== turn) return;
      const p = await maker.piece();
      if (p.end) maker = null;
      if (mine === turn) send({ type: 'piece', turn: mine, ...p }, p.data.map((x) => x.buffer));
    }).catch((e) => { maker = null; engine = null; send({ type: 'error', turn: mine, message: String((e && e.stack) || e) }); });
    return queue;
  }

  root.TapDanTempo = { Maker, onMessage };
  if (typeof importScripts === 'function') {
    importScripts('vendor/signalsmith-stretch.js');
    root.onmessage = ({ data }) => onMessage(data, (m, t) => root.postMessage(m, t));
  }
})(typeof self !== 'undefined' ? self : globalThis);
