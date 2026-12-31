/* Nhận đàn tranh, đàn bầu và sáo trúc. YAMNet không có ba loại này, nên ở đây có thêm một lớp nhỏ đặt trên
 * 1024 đặc trưng cuối của YAMNet: rút còn 128 số rồi chấm bằng hồi quy logistic, mỗi nhạc cụ một bộ hệ số.
 *
 *   Viet.load()                    nạp phép rút gọn, bộ hệ số có sẵn (cả ba nhạc cụ) và những gì trang đã học trên máy này
 *   Viet.project(x, at, out, to)   1024 đặc trưng -> 128 số
 *   Viet.judge(z, at)              -> { id: điểm 0..1 }, từ Viet.LIMIT trở lên là đang chơi
 *   Viet.learn(id, parts)          học từ bản thu của người dùng, xem bên dưới
 *   Viet.list(), forget(id), pack(), unpack(json)
 *
 * Những gì đã học nằm trong IndexedDB của trình duyệt, chỉ gồm các con số đã rút gọn, không có âm thanh.
 * Cách tạo base.bin và bank.bin: xem README.md trong thư mục này. */
(() => {
  const DIR = 'detectors/viet/', IN = 1024, K = 128, LIMIT = 0.2, IDS = ['tranh', 'bau', 'sao'], MOST = 6000, VERSION = 9;
  let base = null, bank = null, spec = null, heads = {};

  /* ---------- Cất và lấy ---------- */

  const open = () => new Promise((ok, no) => {
    const q = indexedDB.open('nhac-cu-viet', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('hoc');
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  async function store(mode, act) {
    const db = await open();
    try {
      return await new Promise((ok, no) => {
        const t = db.transaction('hoc', mode), q = act(t.objectStore('hoc'));
        t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error);
      });
    } finally { db.close(); }
  }
  // Trình duyệt chặn IndexedDB thì coi như chưa học gì
  const saved = async () => {
    const out = {};
    try { for (const id of IDS) { const v = await store('readonly', (s) => s.get(id)); if (v && v.w && v.w.length === K) out[id] = v; } } catch (e) { return {}; }
    return out;
  };

  async function bytes(name) {
    const res = await fetch(`${DIR}${name}?v=${VERSION}`);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return res;
  }

  async function load() {
    if (!base) {
      spec = await (await bytes('viet.json')).json();
      const b = await (await bytes('base.bin')).arrayBuffer();
      const mean = new Float32Array(b, 0, IN), row = new Float32Array(b, 4 * IN, K), q = new Int8Array(b, 4 * (IN + K), IN * K), P = new Float32Array(IN * K);
      let c = 0; const shift = new Float32Array(K);
      for (let k = 0; k < K; k++) { let s = 0; for (let i = 0; i < IN; i++, c++) { P[c] = q[c] * row[k]; s += P[c] * mean[i]; } shift[k] = s; }
      base = { P, shift };
    }
    heads = {};
    for (const [id, h] of Object.entries(spec.heads)) heads[id] = { w: Float32Array.from(h.w), b: h.b };
    const mine = await saved();
    for (const id of Object.keys(mine)) heads[id] = mine[id];
  }

  function project(x, at, out, to) {
    const { P, shift } = base, live = [];
    for (let i = 0; i < IN; i++) if (x[at + i]) live.push(i); // phần lớn đặc trưng bằng 0
    for (let k = 0, r = 0; k < K; k++, r += IN) {
      let s = -shift[k];
      for (const i of live) s += P[r + i] * x[at + i];
      out[to + k] = Math.max(-8, Math.min(8, s));
    }
  }

  // b đã trừ sẵn ngưỡng: tổng bằng 0 là vừa đủ chắc, ứng với điểm LIMIT
  const BEND = Math.log(1 / LIMIT - 1);
  function judge(z, at) {
    const out = {};
    for (const id of IDS) {
      const h = heads[id];
      if (!h) { out[id] = 0; continue; }
      let s = h.b;
      for (let k = 0; k < K; k++) s += h.w[k] * z[at + k];
      out[id] = 1 / (1 + Math.exp(BEND - s));
    }
    return out;
  }

  /* ---------- Học ---------- */

  const STEP = 16; // các số đã rút gọn được cất dạng int8, mỗi đơn vị là 1/16
  const squeeze = (z) => Int8Array.from(z, (v) => Math.max(-127, Math.min(127, Math.round(v * STEP))));
  const rows = (a) => a.length / K;

  // Hồi quy logistic có phạt bình phương, hai phía nặng bằng nhau, giải bằng phương pháp Newton
  function solve(yes, no, C = 0.01) {
    const D = K + 1, sets = [[yes, 1], [no, 0]].map(([list, y]) => { const n = list.reduce((s, a) => s + rows(a), 0); return { list, y, n }; });
    const all = sets[0].n + sets[1].n, w = new Float64Array(D), x = new Float64Array(D); x[K] = 1;
    for (let round = 0; round < 12; round++) {
      const H = new Float64Array(D * D), g = new Float64Array(D);
      for (const { list, y, n } of sets) for (const a of list) for (let r = 0; r < a.length; r += K) {
        let s = w[K];
        for (let k = 0; k < K; k++) { x[k] = a[r + k] / STEP; s += w[k] * x[k]; }
        const p = 1 / (1 + Math.exp(-s)), c = all / (2 * n), e = c * (p - y), h = c * Math.max(1e-6, p * (1 - p));
        for (let i = 0; i < D; i++) { g[i] += e * x[i]; const t = h * x[i], q = i * D; for (let j = 0; j <= i; j++) H[q + j] += t * x[j]; }
      }
      for (let i = 0; i < K; i++) { H[i * D + i] += 1 / C; g[i] += w[i] / C; }
      for (let i = 0; i < D; i++) for (let j = 0; j <= i; j++) { // Cholesky tại chỗ
        let s = H[i * D + j];
        for (let k = 0; k < j; k++) s -= H[i * D + k] * H[j * D + k];
        H[i * D + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / H[j * D + j];
      }
      for (let i = 0; i < D; i++) { let s = g[i]; for (let k = 0; k < i; k++) s -= H[i * D + k] * g[k]; g[i] = s / H[i * D + i]; }
      for (let i = D - 1; i >= 0; i--) { let s = g[i]; for (let k = i + 1; k < D; k++) s -= H[k * D + i] * g[k]; g[i] = s / H[i * D + i]; }
      let far = 0;
      for (let i = 0; i < D; i++) { w[i] -= g[i]; far = Math.max(far, Math.abs(g[i])); }
      if (far < 1e-4) break;
    }
    return { w: Float32Array.from(w.subarray(0, K)), b: w[K] };
  }
  const marks = (h, a) => { const o = new Float32Array(rows(a)); for (let r = 0; r < o.length; r++) { let s = h.b; for (let k = 0; k < K; k++) s += h.w[k] * a[r * K + k] / STEP; o[r] = s; } return o; };

  // Lấy đều cho đủ số dòng, không lấy dồn một chỗ
  function thin(a, most) {
    const n = rows(a);
    if (n <= most) return a;
    const out = new Int8Array(most * K);
    for (let i = 0; i < most; i++) { const r = Math.floor(i * n / most) * K; out.set(a.subarray(r, r + K), i * K); }
    return out;
  }
  const join = (list) => { const out = new Int8Array(list.reduce((s, a) => s + a.length, 0)); let at = 0; for (const a of list) { out.set(a, at); at += a.length; } return out; };

  // Bỏ những dòng của nhạc cụ quá giống, xếp theo số thứ tự tăng dần trong viet.json
  function without(a, skip) {
    if (!skip || !skip.length) return a;
    const out = new Int8Array(a.length - skip.length * K);
    for (let r = 0, at = 0, s = 0; r < rows(a); r++) { if (skip[s] === r) { s++; continue; } out.set(a.subarray(r * K, r * K + K), at); at += K; }
    return out;
  }

  /* parts: { study, check } là Float32Array gồm các dòng 128 số; check để riêng, chỉ dùng để chấm.
   * keep: học thêm vào những gì đã có. Ngưỡng đặt sao cho chỉ 0,5% tiếng của nhạc cụ khác lọt qua.
   * spec.kin[id]: nhạc cụ gần như cùng loại (sáo Tây, recorder, ocarina với sáo trúc). Không bắt trang phân biệt với chúng,
   * vì làm vậy thì cây sáo khác cây đã dạy hay bị bỏ sót. Đổi lại, sáo Tây có thể bị gọi là sáo trúc. */
  async function learn(id, { study, check, seconds, files }, keep) {
    if (!bank) {
      const b = await (await bytes('bank.bin')).arrayBuffer();
      const cut = (from, n) => new Int8Array(b, from * K, n * K), own = spec.no + spec.guard;
      bank = { no: cut(0, spec.no), guard: cut(spec.no, spec.guard), own: { tranh: cut(own, spec.tranh), bau: cut(own + spec.tranh, spec.bau), sao: cut(own + spec.tranh + spec.bau, spec.sao) } };
    }
    const mine = await saved(), old = keep && mine[id], own = squeeze(study), held = squeeze(check);
    const others = Object.keys(mine).filter((k) => k !== id).map((k) => thin(mine[k].seen, 1000));
    for (const k of Object.keys(bank.own)) if (k !== id) others.push(bank.own[k]);
    const ours = bank.own[id] ? [bank.own[id]] : []; // tiếng có sẵn của chính nhạc cụ này, để dạy thêm chứ không thay
    const kin = (spec.kin && spec.kin[id]) || {}, guard = without(bank.guard, kin.guard);
    const no = [without(bank.no, kin.no), ...others], extra = [...(old ? [old.seen] : []), ...ours];
    const fit = (yes) => { const h = solve(yes, no), g = marks(h, guard).sort(); h.b -= Math.max(0, g[Math.floor(0.995 * (g.length - 1))]); return h; };
    let found = null;
    if (held.length) { const m = marks(fit([own, ...extra]), held); found = m.filter((v) => v >= 0).length / m.length; }
    const seen = thin(join([own, held, ...(old ? [old.seen] : [])]), MOST), h = fit([seen, ...ours]);
    const item = { w: h.w, b: h.b, seen, found, seconds: seconds + (old ? old.seconds : 0), files: files + (old ? old.files : 0), at: Date.now() };
    await store('readwrite', (s) => s.put(item, id));
    heads[id] = item;
    return about(id, item);
  }

  const about = (id, v) => ({ id, found: v.found, seconds: v.seconds, files: v.files, at: v.at });
  const list = async () => Object.entries(await saved()).map(([id, v]) => about(id, v));
  const forget = (id) => store('readwrite', (s) => s.delete(id));

  // Tệp mang đi máy khác: chỉ có số, không có âm thanh
  const text = (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  const back = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
  async function pack() {
    const mine = await saved();
    return JSON.stringify({ kind: 'nhac-cu-viet', version: 1, base: spec.base, items: Object.entries(mine).map(([id, v]) => ({ ...about(id, v), b: v.b, w: text(v.w), seen: text(v.seen) })) });
  }
  async function unpack(json) {
    const d = JSON.parse(json);
    if (d.kind !== 'nhac-cu-viet' || d.version !== 1 || d.base !== spec.base || !Array.isArray(d.items)) throw new Error('khác loại');
    const items = d.items.filter((v) => IDS.includes(v.id)).map((v) => [v.id, { w: new Float32Array(back(v.w)), b: +v.b, seen: new Int8Array(back(v.seen)), found: v.found === null ? null : +v.found, seconds: +v.seconds || 0, files: +v.files || 0, at: +v.at || Date.now() }]);
    if (!items.length || items.some(([, v]) => v.w.length !== K || v.seen.length % K || !Number.isFinite(v.b) || !v.w.every(Number.isFinite))) throw new Error('hỏng');
    for (const [id, v] of items) await store('readwrite', (s) => s.put(v, id));
    return items.map(([id]) => id);
  }

  self.Viet = { IDS, K, LIMIT, load, project, judge, learn, list, forget, pack, unpack };
})();
