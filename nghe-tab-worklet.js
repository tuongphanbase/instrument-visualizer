/* Gom tiếng của tab thành từng khúc nhỏ rồi gửi thẳng cho nghe-tab-worker.js, không đi qua luồng chính. */
const CHUNK = 960; // 0,06 giây ở 16 kHz
registerProcessor('nghe-tab', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(CHUNK);
    this.at = 0;
    this.out = null;
    this.port.onmessage = ({ data }) => { this.out = data; };
  }
  process(inputs) {
    const channels = inputs[0] || [], size = channels.length ? channels[0].length : 128;
    for (let i = 0; i < size; i++) {
      let x = 0;
      for (const c of channels) x += c[i] / channels.length;
      this.buf[this.at++] = x;
      if (this.at === CHUNK) {
        if (this.out) this.out.postMessage(this.buf, [this.buf.buffer]);
        this.buf = new Float32Array(CHUNK);
        this.at = 0;
      }
    }
    return true;
  }
});
