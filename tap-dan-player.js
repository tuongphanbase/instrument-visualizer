/* Trình phát để tập đàn: bật tắt từng phần, đổi tốc độ mà giữ tông, lặp một đoạn.
 *
 *   const p = new PracticePlayer({ sampleRate, frames, full });   full: Blob hai kênh xen kẽ, Int16
 *   p.setParts([Blob x 4]);          khi tách xong, từ đây chỉnh được từng phần
 *   p.setGain(i, 0..1); p.setRate(0.4..1.2); p.setLoop([giây, giây] | null)
 *   play(), pause(), paused, currentTime, duration, volume, close(); sự kiện play, pause, ended, seeked, error
 *
 * Tiếng được làm trong tap-dan-tempo.js, về đây theo từng khúc và xếp lịch sát nhau trên cùng một đồng hồ. */
(function (root) {
  'use strict';

  const AHEAD = 2;          // giây tiếng xếp sẵn
  const SOFT = 0.006;       // giây, hằng số làm êm khi đổi tiếng

  class PracticePlayer extends EventTarget {
    constructor({ sampleRate, frames, full }) {
      super();
      this.sampleRate = sampleRate; this.frames = frames; this.duration = frames / sampleRate;
      this.set = 'full'; this.hasParts = false; this.gains = [1, 1, 1, 1];
      this.rate = 1; this.loop = null;
      this.paused = true; this._volume = 1; this._at = 0;
      this.turn = 0; this.batch = null; this.clock = [];
      this.worker = new Worker('tap-dan-tempo.js');
      this.worker.onmessage = ({ data }) => { if (data.turn === this.turn) (data.type === 'piece' ? this._piece(data) : this._broken(data.message)); };
      this.worker.onerror = (e) => { if (e.preventDefault) e.preventDefault(); this._broken(e.message); };
      this._send('full', [full]);
    }

    _send(set, blobs) { this.worker.postMessage({ type: 'song', set, frames: this.frames, sampleRate: this.sampleRate, blobs }); }
    _tell(name) { this.dispatchEvent(new Event(name)); }
    _broken(message) { console.error('tap-dan-tempo:', message); this.pause(); this._tell('error'); }

    /* ---------- Chỉnh tiếng ---------- */

    setParts(blobs) { this.hasParts = true; this._send('parts', blobs); this._choose(); }

    setGain(i, v) {
      this.gains[i] = v;
      if (this.ctx) this.parts[i].gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
      this._choose();
    }

    // Chưa chỉnh phần nào thì phát bài gốc cho nhẹ máy. Đã chỉnh một lần thì ở lại với bốn phần.
    _choose() {
      if (this.set === 'parts' || !this.hasParts || this.gains.every((g) => g === 1)) return;
      this.set = 'parts';
      this._again();
    }

    setRate(rate) { if (rate === this.rate) return; const t = this.currentTime; this.rate = rate; this._again(t); }

    setLoop(loop) {
      const t = this.currentTime;
      this.loop = loop;
      if (loop && (t < loop[0] - 0.01 || t >= loop[1])) this.currentTime = loop[0]; else this._again(t);
    }

    get volume() { return this._volume; }
    set volume(v) { this._volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015); }

    /* ---------- Vị trí ---------- */

    get currentTime() {
      if (this.paused || !this.clock.length) return this._at;
      const now = this.ctx.currentTime - (this.ctx.outputLatency || 0);
      while (this.clock.length > 1 && this.clock[1].at <= now) this.clock.shift();
      const c = this.clock[0];
      return Math.max(0, Math.min(this.duration, c.song + Math.max(0, now - c.at) * c.rate));
    }

    set currentTime(t) {
      this._at = Math.max(0, Math.min(this.duration, t));
      if (!this.paused) { this._silence(); this._start(); }
      this._tell('seeked');
    }

    /* ---------- Phát ---------- */

    _open() {
      if (this.ctx) return;
      try { if (root.navigator && root.navigator.audioSession) root.navigator.audioSession.type = 'playback'; } catch (e) { /* iOS cũ không có */ }
      const Live = root.AudioContext || root.webkitAudioContext, ctx = this.ctx = new Live({ sampleRate: this.sampleRate });
      this.master = ctx.createGain(); this.master.gain.value = this._volume; this.master.connect(ctx.destination);
      this.parts = this.gains.map((v) => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; });
    }

    // Phải gọi thẳng trong cú bấm thì trình duyệt mới cho phát
    play() {
      if (!this.paused) return Promise.resolve();
      try { this._open(); } catch (e) { return Promise.reject(e); }
      if (this.loop && this._at >= this.loop[1]) this._at = this.loop[0];
      else if (this._at >= this.duration - 0.05) this._at = this.loop ? this.loop[0] : 0;
      this.paused = false;
      const turn = ++this.turn;
      this._tell('play');
      return Promise.resolve(this.ctx.resume()).then(() => { if (!this.paused && turn === this.turn) this._start(); })
        .catch((e) => { this.pause(); throw e; });
    }

    pause() {
      if (this.paused) return;
      this._at = this.currentTime;
      this._silence();
      this.paused = true;
      this._tell('pause');
    }

    close() {
      this._silence(); this.paused = true; this.worker.terminate();
      if (this.ctx) Promise.resolve(this.ctx.close()).catch(() => {});
      this.ctx = null;
    }

    _silence() { this.turn++; clearTimeout(this.timer); this._fade(this.batch); this.batch = null; this.clock = []; }

    _fade(batch) {
      if (!batch || !this.ctx) return;
      const now = this.ctx.currentTime;
      for (const g of batch.buses) g.gain.setTargetAtTime(0, now, SOFT);
      for (const s of batch.sources) { try { s.stop(now + 8 * SOFT); } catch (e) { /* chưa chạy thì thôi */ } }
    }

    // Làm lại tiếng từ chỗ đang nghe; tiếng cũ vẫn chạy tới khi tiếng mới về
    _again(t) {
      if (this.paused) return;
      this._at = t === undefined ? this.currentTime : t;
      this._start();
    }

    _start() {
      const turn = ++this.turn, sr = this.sampleRate;
      clearTimeout(this.timer);
      this.next = null;
      const from = Math.min(this.frames - 1, Math.round(this._at * sr)), loop = this.loop && this.loop.map((t) => Math.min(this.frames, Math.round(t * sr)));
      this.worker.postMessage({ type: 'start', turn, set: this.set, from, rate: this.rate, loop });
    }

    _piece({ turn, data, length, marks, end }) {
      const ctx = this.ctx, sr = this.sampleRate, now = ctx.currentTime;
      if (this.next === null) { // khúc đầu của lượt này: thay tiếng cũ
        this._fade(this.batch);
        this.next = now + 0.04; this.clock = [];
        const outs = data.length === 2 ? [this.master] : this.parts;
        this.batch = { sources: new Set(), buses: outs.map((to) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, now); g.gain.setTargetAtTime(1, this.next, SOFT / 2); g.connect(to); return g; }) };
      }
      if (this.next < now + 0.005) this.next = now + 0.03; // máy làm không kịp thì cả bốn phần cùng lùi như nhau
      const at = this.next, batch = this.batch;
      batch.buses.forEach((bus, p) => {
        const buf = ctx.createBuffer(2, length, sr);
        buf.getChannelData(0).set(data[2 * p]); buf.getChannelData(1).set(data[2 * p + 1]);
        const s = ctx.createBufferSource(); s.buffer = buf; s.connect(bus);
        s.onended = () => { batch.sources.delete(s); s.disconnect(); };
        batch.sources.add(s); s.start(at);
      });
      for (const m of marks) this.clock.push({ at: at + m.at / sr, song: m.song / sr, rate: this.rate });
      this.next = at + length / sr;
      if (end) { this._watch(turn); return; }
      const more = () => { if (turn === this.turn) this.worker.postMessage({ type: 'more', turn }); }, spare = this.next - now - AHEAD;
      if (spare > 0) this.timer = setTimeout(more, spare * 1000); else more();
    }

    _watch(turn) {
      if (turn !== this.turn) return;
      const left = this.next + (this.ctx.outputLatency || 0) - this.ctx.currentTime;
      if (left > 0.01) { this.timer = setTimeout(() => this._watch(turn), Math.min(1000, left * 1000 + 10)); return; }
      this._silence(); this._at = this.duration; this.paused = true; this._tell('ended');
    }
  }

  root.PracticePlayer = PracticePlayer;
})(typeof self !== 'undefined' ? self : globalThis);
