/* Nhận nhạc cụ trong lúc nghe. Dùng lại đúng detectors/<tên>/detector.js của trang, không sửa gì.
 *
 * Tệp này phải nằm cùng thư mục với worker.js, vì detector tải mô hình theo đường dẫn tương đối.
 *
 * Nhận:  { type: 'load' }            tải mô hình trước cho nhanh
 *        { type: 'start', port }     port là đầu nhận tiếng 16 kHz, mỗi tin một Float32Array
 *        { type: 'stop' }
 * Gửi:   progress | ready | frame | silent | sound | result | error (xem README)
 */
const DETECTOR = 'yamnet';
let detector = null;
self.registerDetector = (d) => { detector = d; };
importScripts(`detectors/${DETECTOR}/detector.js`);

const RATE = 16000;
const WINDOW = 15600;        // khúc nghe mỗi lần, vừa đúng một khúc của YAMNet (0,975 giây)
const EVERY = 1920;          // cứ 0,12 giây chấm điểm một lần; máy chậm thì tự thưa ra
const FAST = 2;              // điểm gấp chừng này lần ngưỡng thì sáng ngay, không chờ lần chấm sau
const MIN_ON = 0.9;          // đã sáng thì sáng ít nhất chừng này giây
const RELEASE = 0.5;         // điểm thấp liên tục chừng này giây thì tắt
const BACKDATE = 0.5;        // bảng dòng thời gian lùi lại chừng này để khớp với lúc tiếng vang lên
const MIN_TOTAL = 1.8, MAX_GAP = 1.4;
const SILENT = 1e-4, SILENT_AFTER = 5;
const RECENT = 80;           // số lần chấm điểm gần nhất dùng để chọn độ nhạy (khoảng 10 giây)

const ids = () => Object.keys(detector.thresholds);
let s = null;                // phiên nghe đang chạy
let loading = null;

function load() {
  if (!loading) {
    loading = detector.load((value) => self.postMessage({ type: 'progress', value }))
      .then(() => detector.run(new Float32Array(WINDOW), () => {})) // chạy nháp để lần đầu không bị khựng
      .then(() => self.postMessage({ type: 'ready' }));
    loading.catch(() => { loading = null; });
  }
  return loading;
}

function start(port) {
  s = {
    port, hop: 0, n: 0, ring: new Float32Array(WINDOW), heard: 0, since: 0, busy: false, ready: false,
    peak: 0.02, lowPeak: 0.02, hitPeak: 0.02, lp: 0, lp2: 0, prevHigh: 0, pulse: 0,
    all: 0, low: 0, quiet: 0, silent: false,
    tracks: Object.fromEntries(ids().map((id) => [id, { on: false, sure: 0, hot: 0, cold: 0, at: 0, last: [], recent: [], level: [] }])),
    envelope: [], k: 1, unsure: false, ms: [],
  };
  const mine = s;
  port.onmessage = ({ data }) => { if (s === mine) push(data); };
  load().then(() => { mine.ready = true; }, fail);
}

const fail = (err) => self.postMessage({ type: 'error', message: String((err && err.stack) || err) });

/* Độ to của khúc vừa nghe, so với chỗ to nhất gần đây. Cùng cách tính với postprocess.js. */
function envelope(x) {
  const k = 1 - Math.exp(-2 * Math.PI * 160 / RATE);
  let e = 0, l = 0, h = 0;
  for (let i = 0; i < x.length; i++) {
    s.lp += k * (x[i] - s.lp); s.lp2 += k * (s.lp - s.lp2);
    const hi = x[i] - s.lp; e += x[i] * x[i]; l += s.lp2 * s.lp2; h += hi * hi;
  }
  const rms = Math.sqrt(e / x.length), low = Math.sqrt(l / x.length), high = Math.sqrt(h / x.length);
  const hit = Math.max(0, high - s.prevHigh * 0.8);
  s.prevHigh = high;
  const fade = 0.9985; // chỗ to nhất phai dần, còn một nửa sau khoảng 28 giây
  s.peak = Math.max(rms, s.peak * fade, 1e-3);
  s.lowPeak = Math.max(low, s.lowPeak * fade, 1e-3);
  s.hitPeak = Math.max(hit, s.hitPeak * fade, 1e-3);
  s.all = Math.min(1, rms / s.peak);
  s.low = Math.min(1, low / s.lowPeak);
  s.pulse = Math.max(Math.min(1, hit / s.hitPeak), s.pulse * 0.67);
  return rms;
}

function push(chunk) {
  const rms = envelope(chunk);
  s.hop = chunk.length / RATE;
  s.ring.copyWithin(0, chunk.length);
  s.ring.set(chunk, WINDOW - chunk.length);
  s.heard += chunk.length;
  s.since += chunk.length;

  s.quiet = rms < SILENT ? s.quiet + s.hop : 0;
  if (!s.silent && s.quiet > SILENT_AFTER) { s.silent = true; self.postMessage({ type: 'silent' }); }
  else if (s.silent && !s.quiet) { s.silent = false; self.postMessage({ type: 'sound' }); }

  if (s.ready && !s.busy && s.since >= EVERY) score();
  frame();
}

async function score() {
  const mine = s, step = Math.min(1, s.since / RATE), t0 = performance.now();
  s.busy = true;
  s.since = 0;
  try {
    // Người nghe có thể vặn nhỏ trình phát, nên nâng tiếng lên gần mức của một bài đã phối xong.
    const gain = Math.min(20, Math.max(1, 0.2 / mine.peak));
    const pcm = Float32Array.from(mine.ring, (v) => v * gain);
    const { scores } = await detector.run(pcm, () => {});
    if (s !== mine) return;
    for (const id of ids()) judge(id, scores[id][scores[id].length - 1], step);
    pickSensitivity();
    mine.ms.push(performance.now() - t0);
    if (mine.ms.length > 50) mine.ms.shift();
  } catch (err) { if (s === mine) { s = null; fail(err); } } finally { mine.busy = false; }
}

// Nhạc cụ Việt có ngưỡng riêng, không hạ
const ease = (id, k) => (detector.strict && detector.strict.includes(id) ? 1 : k);

function judge(id, value, step) {
  const t = s.tracks[id], on = detector.thresholds[id] * ease(id, s.k), off = on * 0.55, now = s.heard / RATE;
  if (s.all < 0.03) value = 0;
  t.last = [...t.last, value].slice(-2);
  t.recent.push(value);
  if (t.recent.length > RECENT) t.recent.shift();
  const mean = t.last.reduce((a, b) => a + b, 0) / t.last.length;
  if (!t.on) {
    // Rất rõ thì sáng ngay, còn không thì chờ hai lần chấm liền nhau cùng đồng ý.
    if (value >= FAST * on || (t.last.length > 1 && Math.min(...t.last) >= on)) { t.on = true; t.at = now; t.cold = 0; }
  } else {
    t.cold = mean < off ? t.cold + step : 0;
    if (t.cold >= RELEASE && now - t.at >= MIN_ON) t.on = false;
  }
  t.sure = Math.sqrt(Math.max(0, Math.min(1, (mean - off) / Math.max(0.05, 5 * on - off))));
}

/* Bản phối dày làm mọi điểm đều thấp. Như khi nghe tệp: chưa đủ hai nhạc cụ thì hạ ngưỡng, và báo là chưa chắc. */
function pickSensitivity() {
  const first = Object.values(s.tracks)[0].recent.length;
  if (first < RECENT * 0.4) return;
  const count = (k) => ids().filter((id) => s.tracks[id].recent.filter((v) => v >= detector.thresholds[id] * ease(id, k)).length >= RECENT / 10).length;
  const sure = ids().some((id) => s.tracks[id].on && s.k === 1 && s.tracks[id].sure > 0.7);
  s.k = count(1) >= 2 || sure ? 1 : count(0.6) >= 2 ? 0.6 : count(0.35) > count(0.6) ? 0.35 : 0.6;
  s.unsure = s.k < 1;
}

function frame() {
  const levels = {}, gone = s.all < 0.03;
  for (const id of ids()) {
    const t = s.tracks[id];
    let level = 0;
    if (t.on && !gone) {
      const beat = id === 'drums' ? s.pulse : id === 'bass' ? s.low : s.all;
      level = levels[id] = Math.max(0.05, (0.45 + 0.55 * t.sure) * (0.6 + 0.4 * beat));
    }
    if (level || t.level.length) { while (t.level.length < s.n) t.level.push(0); t.level.push(level); }
  }
  s.envelope.push(s.all);
  s.n++;
  const sorted = s.ms.slice().sort((a, b) => a - b);
  self.postMessage({ type: 'frame', t: s.heard / RATE, envelope: s.all, levels, unsure: s.unsure, listening: s.ready, modelMs: sorted[sorted.length >> 1] || null });
}

/* Cả buổi nghe, đúng dạng kết quả của buildResult trong postprocess.js nên trang vẽ được ngay dòng thời gian. */
function finish() {
  const { n, hop } = s, duration = n * hop, back = Math.round(BACKDATE / (hop || 1)), instruments = [];
  for (const id of ids()) {
    const src = s.tracks[id].level;
    if (!src.length) continue;
    const level = new Float32Array(n), spans = [];
    for (let i = back; i < src.length; i++) level[i - back] = src[i];
    for (let i = 0; i < n; i++) {
      if (!level[i]) continue;
      const last = spans[spans.length - 1];
      if (last && (i - last[1]) * hop < MAX_GAP) last[1] = i + 1; else spans.push([i, i + 1]);
    }
    const total = spans.reduce((a, [x, y]) => a + (y - x) * hop, 0);
    if (total < Math.min(MIN_TOTAL, duration / 3)) continue;
    let sum = 0, count = 0;
    for (const v of level) if (v) { sum += v; count++; }
    instruments.push({ id, share: total / duration, confidence: sum / count, level, segments: spans.map(([a, b]) => [a * hop, b * hop]) });
  }
  instruments.sort((a, b) => b.share - a.share);
  return { duration, hop, n, envelope: Float32Array.from(s.envelope), instruments, unsure: s.unsure };
}

self.onmessage = ({ data }) => {
  if (data.type === 'load') load().catch(fail);
  else if (data.type === 'start') start(data.port);
  else if (data.type === 'stop' && s) {
    const result = finish();
    s.port.onmessage = null;
    s = null;
    self.postMessage({ type: 'result', result });
  }
};
