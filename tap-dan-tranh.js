/* Khung "Nốt đàn tranh" của trang tập đàn: tìm nốt khi người dùng bấm, rồi cho nốt chạy theo nhạc kèm tên hò, xự, xang, xê, cống.
 *
 *   const v = TapDanTranh.mount(section, { onSeek: (giây) => ..., getSound: () => ({ blob, rate, split }) | null });
 *   v.open(giây)       có bài mới, độ dài tính bằng giây
 *   v.ready()          đã có tiếng để nghe (tách bài xong, hoặc không tách được)
 *   v.tick(giây)       gọi trong vòng vẽ
 *   v.step(-1 | 1)     tới nốt trước hoặc nốt sau
 *   v.close() */
(function (root) {
  'use strict';

  const DEGREES = ['hò', 'xự', 'xang', 'xê', 'cống'];
  const TUNINGS = { bac: { name: 'Hơi Bắc', steps: [0, 2, 5, 7, 9] }, nam: { name: 'Hơi Nam', steps: [0, 3, 5, 7, 10] } };
  const PITCH = ['Đô', 'Đô♯', 'Rê', 'Rê♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const SPEED = 120, ROW = 24, LABEL = 92, SURE = 0.8;   // điểm ảnh mỗi giây, cao mỗi dây, cột tên dây; dưới SURE thì vẽ nét đứt
  const mod = (a, n) => ((a % n) + n) % n;
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (text, act) => { const b = make('button', 'btn quiet small', text); b.type = 'button'; b.addEventListener('click', act); return b; };

  /* Đoán nốt hò: chọn năm dây khớp với nhiều nốt nhất, rồi xem bài tựa vào hò của hơi Bắc hay hơi Nam. */
  function guess(notes) {
    const w = new Float64Array(12);
    notes.forEach((n) => { w[mod(n.midi, 12)] += n.p; });
    let best = 0, most = -1;
    for (let r = 0; r < 12; r++) { const s = TUNINGS.bac.steps.reduce((a, d) => a + w[(r + d) % 12], 0); if (s > most) { most = s; best = r; } }
    const end = notes.length ? mod(notes[notes.length - 1].midi, 12) : -1, all = most || 1;
    const lean = (r) => w[r % 12] / all + (end === r % 12 ? 0.25 : 0);
    return lean(best + 2) > lean(best) + 0.05 ? { ho: (best + 2) % 12, mode: 'nam' } : { ho: best, mode: 'bac' };
  }

  /* Tên của một nốt: nằm trên dây nào, và có phải nhấn dây lên không (press: số nửa cung). */
  function nameOf(midi, ho, mode) {
    const d = mod(midi - ho, 12), steps = TUNINGS[mode].steps;
    let i = 4; while (steps[i] > d) i--;
    return { degree: i, name: DEGREES[i], press: d - steps[i], string: midi - (d - steps[i]) };
  }

  function mount(host, { onSeek, getSound }) {
    host.classList.add('tranh');
    const head = make('header'), tools = make('div', 'dt-tools'), now = make('div', 'dt-now'), box = make('div', 'dt-box'), canvas = make('canvas'), note = make('p', 'dt-note');
    const find = button('Tìm nốt đàn tranh', start); find.classList.remove('quiet');
    const say = make('p', 'soft'); say.setAttribute('role', 'status');
    head.append(make('h2', '', 'Nốt đàn tranh'), say, find);

    const picker = (label, items) => { const l = make('label', '', label + ' '), s = make('select'); items.forEach(([v, t]) => { const o = make('option', '', t); o.value = v; s.append(o); }); l.append(s); return [l, s]; };
    const [hoLabel, hoPick] = picker('Hò là nốt', PITCH.map((n, i) => [i, n])), [modeLabel, modePick] = picker('Dây lên theo', Object.entries(TUNINGS).map(([k, t]) => [k, t.name]));
    const again = button('Đoán lại', () => { Object.assign(S, guess(S.notes)); setup(); });
    tools.append(hoLabel, modeLabel, again, button('◂ Nốt trước', () => step(-1)), button('Nốt sau ▸', () => step(1)));
    const big = make('b'), next = make('span', 'soft'); now.append(big, next);
    canvas.setAttribute('role', 'img'); box.append(canvas);
    host.replaceChildren(head, tools, now, box, note);

    let S = null, worker = null, at = 0, length = 0, shown = -2, can = false;

    function phase(name, text) {
      host.dataset.phase = name;
      find.hidden = name !== 'idle' && name !== 'failed'; find.disabled = !can;
      tools.hidden = now.hidden = box.hidden = note.hidden = name !== 'notes';
      say.textContent = text;
    }
    const IDLE = 'Trang nghe từng nốt rồi ghi tên hò, xự, xang, xê, cống. Hợp nhất với bài độc tấu, hoặc bài chỉ có thêm trống và bass.';

    function stop() { if (worker) { worker.terminate(); worker = null; } }
    function close() { stop(); S = null; can = false; host.hidden = true; }
    function open(seconds) { stop(); S = null; at = 0; length = seconds; can = false; host.hidden = false; phase('idle', IDLE + ' Đợi tách bài xong là bấm được.'); }
    function ready() { can = true; if (!S && !worker) phase('idle', IDLE); }

    function start() {
      const sound = getSound(); if (!sound || worker) return;
      const w = worker = new Worker('tap-dan-tranh-worker.js');
      phase('busy', 'Đang nghe nốt…');
      const fail = (detail) => { if (worker !== w) return; console.error('tap-dan-tranh:', detail); stop(); phase('failed', 'Không nghe được nốt của bài này. Bạn bấm thử lại nhé.'); };
      w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); fail(e.message); };
      w.onmessage = ({ data }) => {
        if (worker !== w) return;
        if (data.type === 'progress') say.textContent = 'Đang nghe nốt… ' + Math.round(data.value * 100) + '%';
        else if (data.type === 'failed') fail(data.message);
        else if (data.type === 'notes') { stop(); show(data.notes, sound.split); }
      };
      w.postMessage({ type: 'hear', blob: sound.blob, rate: sound.rate });
    }

    function show(notes, split) {
      if (notes.length < 5) { phase('failed', 'Trang gần như không nghe thấy nốt gảy nào trong bài này.'); return; }
      S = { notes, ...guess(notes) };
      phase('notes', notes.length + ' nốt, nghe từ ' + (split ? 'phần còn lại của bài sau khi tách' : 'cả bài'));
      note.textContent = 'Máy nghe nên có nốt sai hoặc sót: bài độc tấu thì cứ 10 nốt nghe được khoảng 9, chỗ vuốt nhanh hay sót hơn. Nốt viền đứt là nốt máy chưa chắc. Mũi tên lên là nốt phải nhấn dây.' + (split ? ' Nếu bài có guitar, sáo hay đàn khác chơi cùng thì tên nốt sai nhiều, chỉ nên xem cho biết.' : '') + ' Tên nốt tính theo nốt hò ở trên, máy chỉ đoán nên bạn chỉnh lại nếu bài lấy hò khác.';
      setup();
    }

    // Tính lại tên và dây của mọi nốt khi đổi hò hoặc đổi hơi
    function setup() {
      hoPick.value = S.ho; modePick.value = S.mode;
      S.marks = S.notes.map((n) => ({ ...n, ...nameOf(n.midi, S.ho, S.mode) }));
      const lo = Math.min(...S.marks.map((m) => m.string)), hi = Math.max(...S.marks.map((m) => m.string));
      S.strings = [];
      for (let m = hi; m >= lo; m--) { const q = nameOf(m, S.ho, S.mode); if (!q.press) S.strings.push({ midi: m, name: q.name, degree: q.degree }); }
      const row = new Map(S.strings.map((s, i) => [s.midi, i]));
      S.marks.forEach((m) => { m.row = row.get(m.string); });
      S.marks.forEach((m, i) => { let k = i + 1; while (k < S.marks.length && (S.marks[k].row !== m.row || S.marks[k].t < m.t + 0.01)) k++; m.room = (k < S.marks.length ? S.marks[k].t : length) - m.t; });
      canvas.style.height = S.strings.length * ROW + 8 + 'px';
      canvas.setAttribute('aria-label', 'Nốt chạy theo nhạc trên ' + S.strings.length + ' dây, dây cao ở trên');
      shown = -2; draw(); words();
    }
    hoPick.addEventListener('change', () => { S.ho = +hoPick.value; setup(); });
    modePick.addEventListener('change', () => { S.mode = modePick.value; setup(); });

    const label = (m) => m.name + (m.press || m.bend ? '↑' : '');
    function current(t) { let lo = 0, hi = S.marks.length; while (lo < hi) { const k = (lo + hi) >> 1; if (S.marks[k].t <= t + 0.02) lo = k + 1; else hi = k; } return lo - 1; }

    function words() {
      const i = current(at);
      if (i === shown) return;
      shown = i;
      const m = S.marks[i], lift = m && (m.press ? 'nhấn dây lên ' + half(m.press) : m.bend ? 'gảy rồi nhấn lên ' + half(m.bend) : '');
      big.textContent = m ? m.name : '–';
      next.textContent = (m ? PITCH[mod(m.midi, 12)] + (lift ? ', ' + lift : '') + '. ' : '') + (i + 1 < S.marks.length ? 'Tiếp theo: ' + S.marks.slice(i + 1, i + 6).map(label).join(', ') : 'Hết nốt');
    }
    const half = (n) => (n === 1 ? 'nửa cung' : n === 2 ? 'một cung' : n === 3 ? 'cung rưỡi' : n / 2 + ' cung').replace('.', ',');

    function draw() {
      if (!S || host.hidden) return;
      const dpr = Math.min(2, root.devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W || !H) return;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      const g = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), c = (v) => css.getPropertyValue(v).trim();
      const ink = c('--ink'), soft = c('--soft'), line = c('--line'), field = c('--field'), accent = c('--accent'), on = c('--on-accent'), tint = c('--tint'), tintInk = c('--tint-ink'), panel = c('--panel');
      const font = getComputedStyle(document.body).fontFamily, headX = LABEL + Math.min(180, (W - LABEL) * 0.25), y = (r) => 4 + r * ROW + ROW / 2;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.textBaseline = 'middle';
      S.strings.forEach((s, r) => { g.fillStyle = s.degree ? line : field; g.fillRect(LABEL, y(r) - 0.5, W, s.degree ? 1 : 2); });
      const i0 = current(at);
      for (const m of S.marks) {
        const x = headX + (m.t - at) * SPEED;
        if (x > W || x < LABEL - 90) continue;
        const live = m.t <= at + 0.02 && at < m.t + Math.min(m.room, 0.35) && S.marks.indexOf(m) > i0 - 6, wide = Math.max(12, Math.min(m.room * SPEED - 3, 52)), text = label(m), sure = m.p >= SURE;
        g.beginPath(); if (g.roundRect) g.roundRect(x, y(m.row) - 9, wide, 18, 5); else g.rect(x, y(m.row) - 9, wide, 18);
        g.fillStyle = live ? accent : sure ? tint : panel; g.fill();
        g.strokeStyle = live ? accent : sure ? c('--tint-line') : soft; g.lineWidth = 1; g.setLineDash(sure ? [] : [3, 2]); g.stroke(); g.setLineDash([]);
        g.font = '500 12px ' + font; g.fillStyle = live ? on : tintInk;
        if (g.measureText(text).width <= wide - 6) g.fillText(text, x + 5, y(m.row) + 0.5); else if (m.press || m.bend) g.fillText('↑', x + 2, y(m.row) + 0.5);
      }
      g.fillStyle = panel; g.fillRect(0, 0, LABEL, H);
      S.strings.forEach((s, r) => {
        g.font = (s.degree ? '400' : '600') + ' 12px ' + font; g.fillStyle = ink; g.fillText(s.name, 16, y(r) + 0.5);
        g.font = '400 11px ' + font; g.fillStyle = soft; g.fillText(PITCH[mod(s.midi, 12)], 54, y(r) + 0.5);
      });
      g.fillStyle = accent; g.fillRect(headX - 0.5, 0, 1, H);
    }

    canvas.addEventListener('click', (e) => {
      const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, r = Math.floor((e.clientY - b.top - 4) / ROW), headX = LABEL + Math.min(180, (b.width - LABEL) * 0.25), t = at + (x - headX) / SPEED;
      if (x < LABEL) return;
      const hit = S.marks.filter((m) => m.row === r && t >= m.t - 0.03 && t <= m.t + Math.max(12, Math.min(m.room * SPEED, 52)) / SPEED).pop();
      onSeek(hit ? hit.t : Math.max(0, Math.min(length, t)));
    });

    // Nốt gảy cùng lúc (song thanh) tính là một bước
    function step(dir) {
      if (!S) return;
      const list = S.marks.filter((m, i) => !i || m.t - S.marks[i - 1].t > 0.045);
      const to = dir > 0 ? list.find((m) => m.t > at + 0.03) : [...list].reverse().find((m) => m.t < at - 0.06);
      if (to) onSeek(to.t);
    }

    function tick(t) { at = t; if (S) { draw(); words(); } }

    close();
    return { open, ready, tick, step, close, redraw: draw, get notes() { return S && S.marks; } };
  }

  root.TapDanTranh = { mount, guess, nameOf };
})(typeof self !== 'undefined' ? self : globalThis);
