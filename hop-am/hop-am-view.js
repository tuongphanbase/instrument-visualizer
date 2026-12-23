/* Khung hiện hợp âm, tông và nhịp theo lúc phát.
 *
 *   const view = HopAmView.mount(sectionElement, { onSeek: (giây) => ... });
 *   view.show(ketQua);   // kết quả của HopAm.analyze
 *   view.tick(giây);     // gọi trong vòng vẽ, gọi bao nhiêu lần cũng được
 *   view.clear();
 */
(function (root) {
  'use strict';

  const clock = (s) => { s = Math.max(0, Math.floor(s + 1e-6)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const last = (a, t, key) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (key(a[m]) <= t) lo = m + 1; else hi = m; } return lo - 1; };
  const pretty = (s) => s.replace('#', '♯').replace(/^([A-G])b/, '$1♭');

  function piano() {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), keys = [];
    svg.setAttribute('viewBox', '0 0 211 74'); svg.setAttribute('class', 'ha-keys'); svg.setAttribute('role', 'img');
    const add = (x, w, h, cls, note) => { const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', x); r.setAttribute('y', 0.5); r.setAttribute('width', w); r.setAttribute('height', h); r.setAttribute('rx', 2); r.setAttribute('class', cls); keys[note] = r; svg.append(r); };
    const white = [0, 2, 4, 5, 7, 9, 11], black = [[1, 0], [3, 1], [6, 3], [8, 4], [10, 5]];
    for (let o = 0; o < 2; o++) white.forEach((n, i) => add((o * 7 + i) * 15 + 0.5, 15, 73, '', o * 12 + n));
    for (let o = 0; o < 2; o++) black.forEach(([n, i]) => add((o * 7 + i) * 15 + 11, 9, 45, 'k', o * 12 + n));
    let lit = [];
    return { svg, light(chord, tones) {
      lit.forEach((k) => k.classList.remove('on')); lit = [];
      if (chord && chord.root !== null) lit = tones.map((t) => keys[chord.root + t]).filter(Boolean);
      lit.forEach((k) => k.classList.add('on'));
      svg.setAttribute('aria-label', chord && chord.root !== null ? 'Nốt của hợp âm: ' + chord.notes.slice(0, tones.length).map(pretty).join(', ') : 'Phím đàn');
    } };
  }

  const TONES = { maj: [0, 4, 7], min: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], dim: [0, 3, 6], sus4: [0, 5, 7] };

  function mount(host, options) {
    const onSeek = (options && options.onSeek) || (() => {});
    host.classList.add('hopam');
    const head = make('header'), facts = make('p', 'ha-facts'), body = make('div');
    head.append(make('h2', '', 'Hợp âm, tông và nhịp'), facts);
    host.replaceChildren(head, body);
    let S = null;

    const simple = () => S.box.checked;
    const text = (c) => (!c || !c.label ? '–' : pretty(simple() ? c.simple : c.label));
    const tones = (c) => (c && c.label ? (simple() ? TONES[c.type].slice(0, 3) : TONES[c.type]) : []);
    const same = (a, b) => a === b || (!!a && !!b && text(a) === text(b));

    /* Chia bài thành ô nhịp. Bài không có nhịp rõ thì mỗi hợp âm là một ô. */
    function layout(r) {
      const at = (a, b) => { let best = null, most = 0; for (let i = Math.max(0, last(r.chords, a, (c) => c.start)); i < r.chords.length && r.chords[i].start < b; i++) { const o = Math.min(b, r.chords[i].end) - Math.max(a, r.chords[i].start); if (o > most) { most = o; best = r.chords[i]; } } return best; };
      if (!r.meter || r.beats.length < 8) return { columns: 1, bars: r.chords.map((c) => ({ start: c.start, beats: [{ t: c.start, chord: c }] })) };
      const m = r.meter, beats = r.beats.map((t, i) => ({ t, chord: at(t, i + 1 < r.beats.length ? r.beats[i + 1] : r.duration) }));
      const first = r.beats.indexOf(r.downbeats[0]), bars = [];
      if (first > 0) bars.push({ pad: m - first, beats: beats.slice(0, first) });
      for (let i = first; i < beats.length; i += m) bars.push({ pad: 0, beats: beats.slice(i, i + m) });
      bars.forEach((b) => { b.start = b.beats[0].t; });
      return { columns: m, bars };
    }

    function draw() {
      const cells = []; let before = null;
      S.flat = [];
      S.bars.forEach((bar, n) => {
        const cell = make('button', 'ha-bar'); cell.type = 'button';
        cell.style.gridTemplateColumns = 'repeat(' + S.columns + ', minmax(0, 1fr))';
        const names = [];
        for (let i = 0; i < (bar.pad || 0); i++) cell.append(make('span', 'ha-beat'));
        bar.beats.forEach((b, i) => {
          const changed = !same(b.chord, before), span = make('span', 'ha-beat', changed || i === 0 ? text(b.chord) : '');
          if (!changed) span.classList.add('same');
          if (changed || i === 0) names.push(b.chord && b.chord.label ? text(b.chord) : 'không có hợp âm');
          before = b.chord; cell.append(span);
          S.flat.push({ t: b.t, chord: b.chord, bar: n, cell, span, beat: i + (bar.pad || 0) });
        });
        cell.setAttribute('aria-label', (S.columns > 1 ? 'Ô nhịp ' + (n + 1) + ', ' : '') + 'phút ' + clock(bar.start) + ': ' + names.join(', '));
        cell.addEventListener('click', (e) => {
          const spans = bar.beats.map((b, i) => [cell.children[i + (bar.pad || 0)], b.t]);
          const hit = spans.find(([s]) => { const q = s.getBoundingClientRect(); return e.detail && e.clientX >= q.left && e.clientX < q.right; });
          onSeek(hit ? hit[1] : bar.start);
          if (e.detail) cell.blur(); // trả phím cách lại cho nút phát
        });
        cells.push(cell);
      });
      S.grid.replaceChildren(...cells);
      S.at = -2; S.barAt = -1;
    }

    function show(r) {
      facts.replaceChildren(); body.replaceChildren(); S = null;
      const real = r.chords.filter((c) => c.label);
      const fact = (label, value, more) => { const s = make('span', '', label + ' '); s.append(make('b', '', value)); if (more) s.append(' ' + more); facts.append(s); };
      if (!real.length) { body.append(make('p', 'ha-empty', 'Bài này không có hợp âm đủ rõ để nhận ra.')); if (r.bpm && r.beatClear > 0.75) fact('Tốc độ', String(Math.round(r.bpm)), 'phách/phút'); return; }
      const doubt = r.key.other && r.key.margin < 0.06;
      fact('Tông', r.key.vi + ' (' + pretty(r.key.name) + ')', doubt ? 'hoặc ' + r.key.other : '');
      if (r.bpm) { fact('Tốc độ', (r.steady ? '' : 'khoảng ') + Math.round(r.bpm), 'phách/phút'); if (r.meter) fact('Nhịp', r.meter + '/4'); }

      const now = make('div', 'ha-now'), chord = make('div', 'ha-chord'), big = make('b', '', '–'), vi = make('span', '', ' '), next = make('div', 'ha-next'), nextB = make('b', '', '–'), dots = make('div', 'ha-dots'), keys = piano();
      dots.setAttribute('aria-hidden', 'true');
      chord.append(big, vi); next.append('Tiếp theo', nextB, dots); now.append(chord, next, keys.svg);
      const tools = make('div', 'ha-tools'), label = make('label'), box = make('input'); box.type = 'checkbox'; box.checked = true;
      label.append(box, 'Chỉ hiện hợp âm cơ bản'); tools.append(label, make('span', '', 'Bấm vào một ô để nghe từ đó.'));
      const grid = make('div', 'ha-bars');
      body.append(now, tools, grid);
      if (r.keys.length > 1) body.append(make('p', 'ha-note', 'Bài có thể đổi tông: ' + r.keys.map((k) => k.vi + ' từ ' + clock(k.start)).join(', ') + '.'));
      if (r.unsure) body.append(make('p', 'ha-note warn', 'Bài này máy nghe không chắc, bạn chỉ nên xem hợp âm để tham khảo.'));
      body.append(make('p', 'ha-note', 'Hợp âm do máy đoán nên có thể sai, nhất là ở đoạn guitar méo tiếng, đoạn ít nhạc cụ, hoặc hợp âm nhiều màu của nhạc jazz. Tốc độ có thể bị đếm gấp đôi hoặc bằng nửa.'));
      S = { r, big, vi, nextB, keys, box, grid, ...layout(r) };
      if (S.columns > 1) for (let i = 0; i < S.columns; i++) dots.append(make('i'));
      S.dots = [...dots.children];
      box.addEventListener('change', () => { const t = S.time || 0; draw(); tick(t); });
      draw(); tick(0);
    }

    function tick(t) {
      if (!S) return;
      S.time = t;
      const i = last(S.flat, t + 0.02, (b) => b.t);
      if (i === S.at) return;
      const old = S.flat[S.at], cur = S.flat[i];
      if (old) { old.span.classList.remove('on'); old.cell.classList.remove('on'); }
      S.at = i;
      const chord = cur ? cur.chord : (S.r.chords[last(S.r.chords, t, (c) => c.start)] || null);
      S.big.textContent = text(chord);
      S.vi.textContent = chord && chord.label ? (simple() && TONES[chord.type].length > 3 ? chord.vi.replace(/ (trưởng bảy trưởng|thứ bảy|bảy)$/, chord.type === 'min7' ? ' thứ' : ' trưởng') : chord.vi) : 'không có hợp âm';
      S.keys.light(chord, tones(chord));
      let j = i + 1; while (j < S.flat.length && (same(S.flat[j].chord, chord) || !S.flat[j].chord || !S.flat[j].chord.label)) j++;
      S.nextB.textContent = j < S.flat.length ? text(S.flat[j].chord) : 'hết bài';
      S.dots.forEach((d, k) => d.classList.toggle('on', !!cur && k === cur.beat));
      if (!cur) return;
      cur.span.classList.add('on'); cur.cell.classList.add('on');
      if (S.barAt !== cur.bar) { // chỉ cuộn trong khung ô nhịp, không động tới trang
        S.barAt = cur.bar;
        const g = S.grid, top = cur.cell.offsetTop, h = cur.cell.offsetHeight;
        if (top < g.scrollTop || top + 2 * h > g.scrollTop + g.clientHeight) g.scrollTop = Math.max(0, top - h);
      }
    }

    return { show, tick, clear() { S = null; facts.replaceChildren(); body.replaceChildren(); } };
  }

  root.HopAmView = { mount };
})(typeof self !== 'undefined' ? self : globalThis);
