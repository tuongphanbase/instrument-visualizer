/* Phát bốn phần đã tách của một bài, bật tắt từng phần ngay lúc nghe, và tải từng phần về.
 *
 *   const s = new StemPlayer(rate, frames);     âm thanh hai kênh, 16 bit
 *   s.add([Int16Array x 4]);                    một đoạn xen kẽ trái phải của drums, bass, other, vocals, theo thứ tự
 *   s.finish();                                 đủ dữ liệu, từ đây mới phát được
 *   s.setGain(i, 0 | 1); s.wav(i) -> Blob
 * Phần phát dùng như thẻ <audio>: play(), pause(), paused, currentTime, volume, các sự kiện play, pause, ended, seeked, error.
 *
 * Dữ liệu nằm trong Blob để trình duyệt tự cất ra đĩa khi cần. Khi phát, mỗi lần đọc một giây rồi xếp lịch sát nhau
 * trên cùng một đồng hồ, nên bốn phần luôn khớp nhau. */
(function (root) {
  'use strict';

  const PARTS = 4, FRAME = 4;       // byte mỗi mẫu hai kênh
  const PIECE = 1, AHEAD = 2.5;     // giây

  function wavHeader(rate, bytes) {
    const v = new DataView(new ArrayBuffer(44)), text = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * FRAME, true); v.setUint16(32, FRAME, true); v.setUint16(34, 16, true);
    text(36, 'data'); v.setUint32(40, bytes, true);
    return v.buffer;
  }

  class StemPlayer extends EventTarget {
    constructor(rate, frames) {
      super();
      this.rate = rate; this.frames = frames; this.duration = frames / rate;
      this.chunks = Array.from({ length: PARTS }, () => []);
      this.data = null; this.gains = [1, 1, 1, 1];
      this.paused = true; this._volume = 1; this._at = 0;
      this.turn = 0;          // tăng mỗi lần phát, dừng hay tua; lượt cũ thấy số khác thì tự thôi
      this.sources = new Set();
    }

    add(blocks) { blocks.forEach((b, i) => this.chunks[i].push(new Blob([b]))); }

    finish() { this.data = this.chunks.map((c) => new Blob(c)); this.chunks = null; }

    wav(i) { return new Blob([wavHeader(this.rate, this.data[i].size), this.data[i]], { type: 'audio/wav' }); }

    setGain(i, v) {
      this.gains[i] = v;
      if (this.ctx) this.nodes[i].gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
    }

    get volume() { return this._volume; }
    set volume(v) { this._volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015); }

    get currentTime() {
      if (this.paused || this.anchor === undefined) return this._at;
      return Math.max(this.from, Math.min(this.duration, this.from + this.ctx.currentTime - this.anchor));
    }

    set currentTime(t) {
      this._at = Math.max(0, Math.min(this.duration, t));
      if (!this.paused) this._start();
      this._tell('seeked');
    }

    _tell(name) { this.dispatchEvent(new Event(name)); }

    _open() {
      if (this.ctx) return;
      const Live = root.AudioContext || root.webkitAudioContext;
      this.ctx = new Live({ sampleRate: this.rate });
      this.master = this.ctx.createGain(); this.master.gain.value = this._volume; this.master.connect(this.ctx.destination);
      this.nodes = this.gains.map((v) => { const g = this.ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; });
    }

    // Gọi thẳng trong cú bấm của người dùng thì trình duyệt mới cho phát
    play() {
      if (!this.paused) return Promise.resolve();
      try { this._open(); } catch (e) { return Promise.reject(e); }
      if (this._at >= this.duration - 0.05) this._at = 0;
      this.paused = false;
      const turn = this.turn;
      this._tell('play');
      return Promise.resolve(this.ctx.resume()).then(() => { if (!this.paused && turn === this.turn) this._start(); })
        .catch((e) => { this.pause(); throw e; });
    }

    pause() {
      if (this.paused) return;
      this._at = this.currentTime;
      this._halt();
      this.paused = true;
      this._tell('pause');
    }

    close() { this._halt(); this.paused = true; if (this.ctx) Promise.resolve(this.ctx.close()).catch(() => {}); this.ctx = null; this.data = null; }

    _halt() {
      this.turn++; clearTimeout(this.timer); clearTimeout(this.waiting); this.anchor = undefined;
      for (const s of this.sources) { try { s.stop(); } catch (e) { /* chưa chạy thì thôi */ } s.disconnect(); }
      this.sources.clear();
    }

    _start() {
      this._halt();
      const turn = this.turn;
      this.next = Math.round(this._at * this.rate);
      this.from = this.next / this.rate;
      this._pump(turn).catch((e) => { if (turn !== this.turn) return; console.error(e); this.pause(); this._tell('error'); });
    }

    async _pump(turn) {
      while (this.next < this.frames) {
        const a = this.next, n = Math.min(Math.round(PIECE * this.rate), this.frames - a);
        const raw = await Promise.all(this.data.map((d) => d.slice(a * FRAME, (a + n) * FRAME).arrayBuffer()));
        if (turn !== this.turn) return;
        const now = this.ctx.currentTime;
        if (this.anchor === undefined) { this._at = this.from; this.anchor = now + 0.05; }
        let at = this.anchor + a / this.rate - this.from;
        if (at < now + 0.005) { this.anchor += now + 0.03 - at; at = now + 0.03; } // đọc chậm thì lùi cả bốn phần như nhau
        raw.forEach((bytes, i) => {
          const pcm = new Int16Array(bytes), buf = this.ctx.createBuffer(2, n, this.rate), l = buf.getChannelData(0), r = buf.getChannelData(1);
          for (let k = 0; k < n; k++) { l[k] = pcm[2 * k] / 32768; r[k] = pcm[2 * k + 1] / 32768; }
          const s = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.nodes[i]);
          s.onended = () => { this.sources.delete(s); s.disconnect(); };
          this.sources.add(s); s.start(at);
        });
        this.next = a + n;
        const lead = this.anchor + this.next / this.rate - this.from - this.ctx.currentTime - AHEAD;
        if (lead > 0) await new Promise((ok) => { this.waiting = setTimeout(ok, lead * 1000); });
        if (turn !== this.turn) return;
      }
      const watch = () => { // hết bài khi đồng hồ âm thanh chạy hết, kể cả lúc hệ thống tạm ngưng tiếng
        if (turn !== this.turn) return;
        const left = this.duration - this.currentTime;
        if (left > 0.01) { this.timer = setTimeout(watch, Math.min(1000, left * 1000 + 10)); return; }
        this._halt(); this._at = this.duration; this.paused = true; this._tell('ended');
      };
      watch();
    }
  }

  root.StemPlayer = StemPlayer;
})(typeof self !== 'undefined' ? self : globalThis);
