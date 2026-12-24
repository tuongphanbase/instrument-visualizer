/* Luồng phụ của phần "Dạy trang": nghe các bản độc tấu, học bộ hệ số cho một nhạc cụ rồi cất vào trình duyệt.
 *   vào  { type: 'learn', id, clips: [{ pcm, check }], back, seconds, files, keep }   pcm: mono 16 kHz
 *        check: đoạn để riêng, chỉ dùng để chấm. back: một bài nhạc bất kỳ, trộn nhỏ bên dưới để quen với nhạc có đệm
 *   ra   { type: 'progress', value }   { type: 'done', item }   { type: 'error', message } */
let detector = null;
self.registerDetector = (d) => { detector = d; };
importScripts(`detectors/yamnet/detector.js${self.location.search || ''}`);

const power = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length) + 1e-9; };

function over(pcm, back) {
  const out = new Float32Array(pcm.length), shift = Math.floor(Math.random() * back.length), g = power(pcm) / power(back), piece = 16000 * 6;
  for (let a = 0; a < pcm.length; a += piece) {
    const k = g * 10 ** (-(2 + 12 * Math.random()) / 20); // nhỏ hơn 2 đến 14 dB, mỗi đoạn một mức
    for (let i = a; i < Math.min(pcm.length, a + piece); i++) out[i] = pcm[i] + k * back[(shift + i) % back.length];
  }
  return out;
}

async function learn({ id, clips, back, seconds, files, keep }) {
  await detector.load((v) => self.postMessage({ type: 'progress', value: 0.05 * v }));
  const total = clips.reduce((s, c) => s + c.pcm.length * (c.check ? 1 : 3), 0), study = [], check = [];
  let done = 0;
  for (const c of clips) {
    const ways = c.check ? [[c.pcm, false]] : [[c.pcm, false], [c.pcm, true], [back ? over(c.pcm, back) : c.pcm, true]];
    for (const [pcm, shaken] of ways) {
      (c.check ? check : study).push(await detector.features(pcm, shaken, (v) => self.postMessage({ type: 'progress', value: 0.05 + 0.85 * (done + v * pcm.length) / total })));
      done += pcm.length;
    }
  }
  const join = (list) => { const out = new Float32Array(list.reduce((s, a) => s + a.length, 0)); let at = 0; for (const a of list) { out.set(a, at); at += a.length; } return out; };
  const all = { study: join(study), check: join(check), seconds, files };
  if (all.study.length < 20 * Viet.K) throw new Error('ít tiếng');
  return Viet.learn(id, all, keep);
}

self.onmessage = async ({ data }) => {
  if (!data || data.type !== 'learn') return;
  try { self.postMessage({ type: 'done', item: await learn(data) }); } catch (err) { self.postMessage({ type: 'error', message: String((err && err.stack) || err) }); }
};
