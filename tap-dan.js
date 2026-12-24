/* Giao diện trang tập đàn: nhận tệp nhạc, cho nghe ngay, rồi tìm hợp âm và tách bài ở luồng riêng (tap-dan-worker.js).
 * Tiếng phát ra do PracticePlayer (tap-dan-player.js) lo. */
(function () {
  'use strict';

  const RATE = 44100;                  // mô hình tách bài cần đúng tần số này
  const MAX_SECONDS = 12 * 60;         // tách bài dài hơn thì dễ hết bộ nhớ
  const MAX_BYTES = 300 * 1024 * 1024;
  const SHORTEST = 0.3;                // giây, đoạn lặp ngắn nhất
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const MSG = {
    notMusic: 'Tệp này không phải tệp nhạc. Bạn chọn một tệp mp3, wav, m4a, ogg hoặc flac nhé.',
    decode: 'Trình duyệt không đọc được âm thanh trong tệp này. Có thể tệp bị hỏng hoặc dùng định dạng lạ. Bạn thử đổi sang mp3 hoặc wav nhé.',
    empty: 'Tệp này trống, không có gì để nghe.',
    silent: 'Tệp này không có tiếng.',
    short: 'Đoạn nhạc này ngắn hơn 1 giây. Bạn chọn đoạn dài hơn nhé.',
    long: 'Bài này dài hơn 12 phút. Trình duyệt dễ hết bộ nhớ khi tách bài dài như vậy, nên bạn cắt ngắn rồi thử lại nhé.',
    big: 'Tệp này nặng hơn 300 MB, trình duyệt dễ hết bộ nhớ. Bạn chọn tệp nhỏ hơn hoặc đổi sang mp3 nhé.',
    crash: 'Trang bị lỗi khi đọc bài này. Bạn thử lại, hoặc thử một tệp khác.',
    sample: 'Không tải được bài mẫu. Bạn kiểm tra mạng rồi thử lại, hoặc chọn tệp của mình.',
    play: 'Trình duyệt không phát được tiếng. Bạn bấm phát lại, hoặc mở lại bài.',
    splitFailed: 'Máy này không tách được bài, nên chưa tắt được từng phần. Phát chậm và lặp đoạn vẫn dùng được.',
    chordsWait: 'Đang tìm hợp âm và nhịp…',
    chordsFailed: 'Không tìm được hợp âm của bài này.'
  };
  class UserError extends Error {}
  const fail = (key) => { throw new UserError(MSG[key]); };

  let run = 0;              // tăng mỗi khi mở, hủy hay đổi bài; việc cũ thấy số khác thì tự dừng
  let worker = null, player = null, song = null;   // song: { duration, peaks, beats, bpm }
  let mark = { a: null, b: null, on: false };      // đoạn lặp, giây
  let mixer = [];           // [{ on, level }] theo thứ tự PARTS

  // Thứ tự theo tiếng tách ra: drums, bass, other, vocals
  const PARTS = [{ name: 'Trống' }, { name: 'Bass' }, { name: 'Phần còn lại', note: 'guitar, piano, dây, kèn' }, { name: 'Giọng hát' }];

  const presets = [50, 60, 70, 85, 100].map((v) => {
    const b = document.createElement('button'), n = Object.assign(document.createElement('span'), { className: 'n' });
    b.type = 'button'; b.className = 'item';
    b.append(Object.assign(document.createElement('span'), { className: 'text', textContent: v + '%' }), n);
    b.addEventListener('click', () => setRate(v));
    $('presets').append(b);
    return [v, b, n];
  });

  /* ---------- Trạng thái ---------- */

  function setState(state) {
    document.body.dataset.state = state;
    const ready = state === 'work';
    $('startPanel').hidden = state !== 'start';
    $('busyPanel').hidden = state !== 'busy';
    $('playline').hidden = $('facts').hidden = $('say').hidden = !ready;
    showSamples();
    $('songItem').hidden = state === 'start'; $('noSong').hidden = state !== 'start' || found.size > 0;
    $('play').disabled = $('seek').disabled = $('setA').disabled = $('setB').disabled = !ready;
    presets.forEach(([, b]) => { b.disabled = !ready; });
    if (state === 'start') document.querySelectorAll('#title').forEach((el) => { el.textContent = 'Chưa có bài nào'; });
    if (ready) return;
    $('hopam').hidden = $('hopamText').hidden = $('snapBox').hidden = $('region').hidden = $('handleA').hidden = $('handleB').hidden = true;
    ['aLess', 'aMore', 'bLess', 'bMore', 'loop', 'clear', 'slower', 'faster'].forEach((id) => { $(id).disabled = true; });
    $('aText').textContent = $('bText').textContent = '–'; $('cur').textContent = $('dur').textContent = '0:00'; $('seek').value = 0;
    $('ticks').replaceChildren(); showSplit(null); showBadge('');
    mixer = PARTS.map(() => ({ on: true, level: 1, ready: false }));
    drawParts();
    document.querySelectorAll('.strip canvas').forEach((c) => { c.width = c.width; }); // xóa hình sóng cũ
  }

  // Đang mở bài mẫu thì thanh bên đã có dòng tên bài, nên ẩn nút Bài mẫu để khỏi hiện hai lần
  const samples = [...document.querySelectorAll('[data-sample]')], SAMPLES = { 'bai-mau': 'Bài mẫu', 'dan-tranh-mau': 'Bài mẫu đàn tranh' }, found = new Set();
  let songName = '';
  function showSamples() { samples.forEach((b) => { b.hidden = !found.has(b.dataset.sample) || (b.classList.contains('item') && document.body.dataset.state !== 'start' && songName === SAMPLES[b.dataset.sample]); }); }

  function stopEverything() {
    run++;
    if (worker) { worker.terminate(); worker = null; }
    if (player) { player.close(); player = null; }
    tranh.close();
    song = null;
    $('play').classList.remove('on');
    return run;
  }

  function goStart(message) {
    stopEverything();
    setState('start');
    $('error').textContent = message || '';
    $('error').hidden = !message;
    $('chooseHere').focus({ preventScroll: true });
  }

  /* ---------- Đọc tệp ---------- */

  // Safari cũ chỉ có kiểu gọi lại, trình duyệt mới trả về Promise
  const decodeWith = (ctx, buffer) => new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(buffer, resolve, reject);
    if (p && p.then) p.then(resolve, reject);
  });

  function toStereo(buf) {
    const n = buf.numberOfChannels, copy = (c) => Float32Array.from(buf.getChannelData(c));
    if (n === 2) return { left: copy(0), right: copy(1) };
    const mix = copy(0);
    for (let c = 1; c < n; c++) { const d = buf.getChannelData(c); for (let i = 0; i < mix.length; i++) mix[i] += d[i]; }
    if (n > 1) for (let i = 0; i < mix.length; i++) mix[i] /= n;
    return { left: mix, right: mix.slice() };
  }

  // Luôn trả về hai kênh 44,1 kHz
  async function decodeFile(file) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let buf;
    try { buf = await decodeWith(new Offline(2, 1, RATE), await file.arrayBuffer()); } catch (e) { fail('decode'); }
    if (buf.sampleRate !== RATE) {
      const off = new Offline(2, Math.ceil(buf.duration * RATE), RATE), src = off.createBufferSource();
      src.buffer = buf; src.connect(off.destination); src.start();
      buf = await off.startRendering();
    }
    return toStereo(buf);
  }

  // Hỏi độ dài trước khi giải mã để không tốn bộ nhớ cho tệp quá dài. Không biết thì trả về null.
  function askDuration(file) {
    const el = $('probe'), url = URL.createObjectURL(file);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        el.removeEventListener('loadedmetadata', done); el.removeEventListener('error', done);
        const d = Number.isFinite(el.duration) ? el.duration : null;
        el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url);
        resolve(d);
      };
      const timer = setTimeout(done, 3000);
      el.addEventListener('loadedmetadata', done); el.addEventListener('error', done);
      el.src = url; el.load();
    });
  }

  // Âm thanh hai kênh xen kẽ 16 bit, cất trong Blob để trình duyệt tự đưa ra đĩa khi cần
  function toBlob(left, right) {
    const size = 1 << 18, list = [];
    for (let at = 0; at < left.length; at += size) {
      const n = Math.min(size, left.length - at), pcm = new Int16Array(2 * n);
      for (let i = 0; i < n; i++) { pcm[2 * i] = clamp(Math.round(left[at + i] * 32767), -32768, 32767); pcm[2 * i + 1] = clamp(Math.round(right[at + i] * 32767), -32768, 32767); }
      list.push(new Blob([pcm]));
    }
    return new Blob(list);
  }

  function findPeaks(left, right) {
    const n = Math.min(3000, Math.floor(left.length / 64)), out = new Float32Array(n), per = left.length / n;
    let top = 0;
    for (let k = 0; k < n; k++) {
      let m = 0;
      for (let i = Math.floor(k * per), end = Math.floor((k + 1) * per); i < end; i += 2) { const v = Math.max(Math.abs(left[i]), Math.abs(right[i])); if (v > m) m = v; }
      out[k] = m; if (m > top) top = m;
    }
    if (top > 0) for (let k = 0; k < n; k++) out[k] /= top;
    return { peaks: out, top };
  }

  async function openFile(file) {
    const id = stopEverything();
    $('error').hidden = true;
    const name = songName = (file.name || 'Bài hát').replace(/\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i, '');
    document.querySelectorAll('[data-filename]').forEach((el) => { el.textContent = name; });
    setState('busy');
    showHelp(false);
    $('cancel').focus({ preventScroll: true });
    try {
      if (!file.size) fail('empty');
      if (/^(image|text)\/|pdf|zip/.test(file.type || '')) fail('notMusic');
      if (file.size > MAX_BYTES) fail('big');
      const guess = await askDuration(file);
      if (id !== run) return;
      if (guess && guess > MAX_SECONDS + 1) fail('long');
      const { left, right } = await decodeFile(file);
      if (id !== run) return;
      if (!left.length) fail('empty');
      if (left.length < RATE) fail('short');
      if (left.length > (MAX_SECONDS + 1) * RATE) fail('long');
      const { peaks, top } = findPeaks(left, right);
      if (top < 1e-3) fail('silent');
      const full = toBlob(left, right);
      song = { duration: left.length / RATE, peaks, top, parts: null, beats: [], bpm: null, sound: { blob: full, rate: RATE, split: false } };
      player = new PracticePlayer({ sampleRate: RATE, frames: left.length, full });
      showSong();
      analyze(left, right, id);
    } catch (e) {
      if (id !== run) return;
      if (!(e instanceof UserError)) console.error(e);
      goStart(e instanceof UserError ? e.message : MSG.crash);
    }
  }

  /* ---------- Tìm hợp âm và tách bài ---------- */

  function analyze(left, right, id) {
    const w = worker = new Worker('tap-dan-worker.js'), chunks = PARTS.map(() => []);
    const sketch = makeSketch(left.length);
    let chordsDone = false, over = false;
    const finish = () => { over = true; w.terminate(); if (worker === w) worker = null; };
    const crash = (detail) => {
      if (over || id !== run) return;
      console.error('tap-dan-worker:', detail);
      finish();
      if (!chordsDone) noChords();
      showSplit('failed'); showBadge(''); tranh.ready();
    };
    w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); crash(e.message); };
    w.onmessageerror = () => crash('messageerror');
    w.onmessage = ({ data }) => {
      if (id !== run || over) return;
      if (data.type === 'chords') { chordsDone = true; showChords(data.chords); }
      else if (data.type === 'chordsFailed') { chordsDone = true; console.error('hop-am:', data.message); noChords(); }
      else if (data.type === 'progress') showSplit(data.phase, clamp(data.value || 0, 0, 1));
      else if (data.type === 'sound') { sketch(data.blocks); data.blocks.forEach((b, i) => chunks[i].push(new Blob([b]))); drawWave(); }
      else if (data.type === 'soundDone') {
        finish();
        const blobs = chunks.map((c) => new Blob(c));
        player.setParts(blobs);
        song.sound = { blob: blobs[2], rate: RATE, split: true };
        tranh.ready();
        mixer.forEach((m) => { m.ready = true; });
        drawParts();
        showSplit(null); showBadge('good');
      } else if (data.type === 'splitFailed') crash(data.message);
    };
    w.postMessage({ type: 'analyze', left, right }, [left.buffer, right.buffer]);
  }

  // Hình sóng của từng phần, vẽ dần khi các đoạn được tách xong. Chung một thước với cả bài nên nhìn là biết phần nào to.
  function makeSketch(frames) {
    const n = song.peaks.length, per = frames / n, top = song.top;
    const own = song.parts = PARTS.map(() => new Float32Array(n));
    let at = 0;
    return (blocks) => {
      const len = blocks[0].length / 2;
      blocks.forEach((pcm, p) => {
        for (let i = 0; i < len; i += 3) { const v = Math.max(Math.abs(pcm[2 * i]), Math.abs(pcm[2 * i + 1])) / 32768 / top, k = Math.min(n - 1, Math.floor((at + i) / per)); if (v > own[p][k]) own[p][k] = v; }
      });
      at += len;
    };
  }

  const BADGE = { warn: 'Đang tách bài', good: 'Đã tách xong' };
  function showBadge(kind) { $('badge').className = 'badge ' + kind; $('badge').textContent = BADGE[kind] || ''; $('badge').hidden = !kind; }

  const SPLIT = { wait: ['Sắp tách bài…', 0, 0], model: ['Đang tải mô hình tách bài (39 MB)…', 0, 0.2], split: ['Đang tách bài. Bạn cứ nghe và lặp đoạn trước nhé.', 0.2, 0.8] };
  function showSplit(phase, value) {
    $('split').hidden = !phase;
    if (!phase) return;
    const busy = SPLIT[phase], text = busy ? busy[0] : MSG.splitFailed;
    if ($('splitText').textContent !== text) $('splitText').textContent = text;
    $('splitBar').hidden = !busy;
    $('splitPct').textContent = '';
    if (!busy) return;
    const at = busy[1] + busy[2] * (value || 0), pct = Math.round(at * 100);
    $('splitPct').textContent = pct + '%';
    $('splitBar').setAttribute('aria-valuenow', pct);
    $('splitBar').firstElementChild.style.transform = 'scaleX(' + at.toFixed(3) + ')';
  }

  const chordView = HopAmView.mount($('hopam'), { onSeek: (t) => pressTo(t, 'Hợp âm') });
  const tranh = TapDanTranh.mount($('tranh'), { onSeek: (t) => pressTo(t, 'Nốt'), getSound: () => song && song.sound });

  function noChords() { $('hopamText').textContent = MSG.chordsFailed; }
  const pretty = (s) => s.replace('#', '♯').replace(/^([A-G])b/, '$1♭');
  function showChords(c) {
    song.beats = c.beats || []; song.bpm = c.bpm || null;
    chordView.show(c);
    $('hopam').hidden = false; $('hopamText').hidden = true;
    $('keyFact').hidden = !c.key; if (c.key) $('factKey').textContent = c.key.vi + ' (' + pretty(c.key.name) + ')';
    $('bpmFact').hidden = !song.bpm; if (song.bpm) { $('factBpm').textContent = Math.round(song.bpm); $('factMeter').textContent = c.meter ? ', nhịp ' + c.meter + '/4' : ''; }
    $('snapBox').hidden = song.beats.length < 8;
    $('snap').checked = c.beatClear > 0.5;
    drawRate(); drawMark(); paint();
  }

  /* ---------- Hiện bài ---------- */

  const time = (s) => { s = Math.max(0, Math.floor(s + 1e-6)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fine = (s) => { const t = Math.max(0, Math.round(s * 10)); return Math.floor(t / 600) + ':' + String(Math.floor(t / 10) % 60).padStart(2, '0') + ',' + t % 10; };

  function showSong() {
    const p = player;
    mark = { a: null, b: null, on: false };
    mixer = PARTS.map(() => ({ on: true, level: 1, ready: false }));
    p.volume = +$('volume').value;
    $('length').textContent = $('dur').textContent = time(song.duration);
    $('seek').max = song.duration;
    $('playError').hidden = true;
    $('hopam').hidden = $('keyFact').hidden = $('bpmFact').hidden = true; $('hopamText').hidden = false; $('hopamText').textContent = MSG.chordsWait;
    chordView.clear();
    $('snapBox').hidden = true;
    tranh.open(song.duration);
    setState('work');
    showSplit('wait'); showBadge('warn');
    setRate(100); drawParts(); drawMark(); drawWave(); paint();

    const stopped = () => { if (player !== p) return; $('play').classList.remove('on'); $('play').setAttribute('aria-label', 'Phát'); paint(); };
    p.addEventListener('play', () => { if (player !== p) return; $('playError').hidden = true; $('play').classList.add('on'); $('play').setAttribute('aria-label', 'Tạm dừng'); requestAnimationFrame(frame); });
    p.addEventListener('pause', stopped);
    p.addEventListener('ended', stopped);
    p.addEventListener('seeked', () => { if (player === p) paint(); });
    p.addEventListener('error', () => { if (player === p) showPlayError(); });
    $('play').focus({ preventScroll: true });
    $('main').scrollTop = 0;
  }

  function frame() { if (!player || player.paused) return; paint(); requestAnimationFrame(frame); }

  function paint() {
    if (!song) return;
    const t = clamp(player.currentTime, 0, song.duration), label = time(t);
    chordView.tick(t); tranh.tick(t);
    $('head').style.transform = 'translateX(' + (t / song.duration * 100).toFixed(3) + '%)';
    $('seek').value = t;
    if ($('cur').textContent !== label) { $('cur').textContent = label; $('seek').setAttribute('aria-valuetext', label + ' trên ' + time(song.duration)); }
  }

  function showPlayError() { $('playError').textContent = MSG.play; $('playError').hidden = false; }

  function togglePlay() {
    if (!player) return;
    if (!player.paused) { player.pause(); return; }
    const p = player;
    p.play().catch((e) => { console.error(e); if (player === p) showPlayError(); });
  }

  const outside = (t) => mark.on && (t < mark.a - 0.05 || t >= mark.b);
  // Tự tua ra ngoài đoạn lặp thì lặp tắt, đoạn vẫn còn đó để bật lại
  function seekTo(t) {
    if (!player) return;
    t = clamp(t, 0, song.duration);
    if (outside(t)) setMark({ on: false });
    player.currentTime = t;
  }
  // Bấm hợp âm hoặc nốt nằm ngoài đoạn đang lặp thì ở lại trong đoạn, chỉ nhắc một câu
  let sayTimer = 0;
  function pressTo(t, what) {
    if (!outside(t)) { seekTo(t); return; }
    $('say').textContent = what + ' này nằm ngoài đoạn đang lặp. Bấm Lặp để tắt lặp, rồi bấm lại.';
    clearTimeout(sayTimer); sayTimer = setTimeout(() => { if (song) drawMark(); }, 5000);
  }
  // Phím mũi tên: đang lặp thì không vượt ra khỏi đoạn
  function skip(by) {
    const t = player.currentTime + by;
    seekTo(mark.on && !outside(player.currentTime) ? clamp(t, mark.a, mark.b - 0.01) : t);
  }

  /* ---------- Hình sóng ---------- */

  function drawStrip(c, peaks, color, pad) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    c.width = W; c.height = H;
    if (!peaks) return;
    const g = c.getContext('2d'), n = peaks.length, step = 3 * dpr;
    g.fillStyle = color;
    for (let x = 0; x < W; x += step) {
      let m = 0;
      for (let i = Math.floor(x / W * n), end = Math.max(i + 1, Math.floor((x + step) / W * n)); i < end && i < n; i++) if (peaks[i] > m) m = peaks[i];
      if (m < 0.004) continue;
      const h = Math.max(dpr, Math.min(1, m) * (H - pad * dpr));
      g.fillRect(x, (H - h) / 2, 2 * dpr, h);
    }
  }

  function drawWave() {
    if (!song) return;
    tranh.redraw();
    const css = getComputedStyle(document.documentElement), color = (v) => css.getPropertyValue(v).trim() || '#596273';
    drawStrip($('wave').firstElementChild, song.peaks, color('--soft'), 12);
    partRows.forEach((r, i) => drawStrip(r.canvas, song.parts && song.parts[i], color('--p' + i), 8));
    const width = $('ticks').clientWidth || 320, marks = [];
    const gap = [1, 2, 5, 10, 15, 30, 60, 120].find((x) => x / song.duration * width >= 58) || 120;
    for (let t = 0; t <= song.duration; t += gap) {
      if (t && (1 - t / song.duration) * width < 20) continue;
      const m = document.createElement('span'); m.textContent = time(t); m.style.left = (t / song.duration * 100).toFixed(3) + '%';
      marks.push(m);
    }
    $('ticks').replaceChildren(...marks);
    $('tracks').style.setProperty('--step', (gap / song.duration * 100).toFixed(3) + '%');
  }

  /* ---------- Đoạn lặp ---------- */

  const snapping = () => !$('snapBox').hidden && $('snap').checked;

  // Kéo mốc về phách gần nhất, nếu bài có phách và người dùng muốn vậy
  function snap(t) {
    t = clamp(t, 0, song.duration);
    if (!snapping()) return t;
    let best = t, far = Infinity;
    for (const b of song.beats) { const d = Math.abs(b - t); if (d < far) { far = d; best = b; } }
    return far < 0.6 ? best : t;
  }

  // Đổi đoạn lặp; quiet = true khi đang kéo dở, chưa đưa cho bộ phát
  function setMark(next, quiet) {
    mark = { ...mark, ...next };
    if (mark.a !== null && mark.b !== null) {
      if (mark.b < mark.a) [mark.a, mark.b] = [mark.b, mark.a];
      if (mark.b - mark.a < SHORTEST) { mark.b = Math.min(song.duration, mark.a + SHORTEST); mark.a = Math.max(0, mark.b - SHORTEST); }
    } else mark.on = false;
    drawMark();
    if (!quiet) player.setLoop(mark.on ? [mark.a, mark.b] : null);
  }

  function drawMark() {
    const { a, b, on } = mark, whole = a !== null && b !== null, at = (t) => (t / song.duration * 100).toFixed(3) + '%';
    $('region').hidden = !whole;
    if (whole) { $('region').style.left = at(a); $('region').style.width = at(b - a); }
    $('region').classList.toggle('off', !on);
    [['handleA', a], ['handleB', b]].forEach(([id, t]) => {
      const h = $(id);
      h.hidden = t === null;
      if (t === null) return;
      h.style.left = at(t); h.setAttribute('aria-valuemax', song.duration.toFixed(1)); h.setAttribute('aria-valuenow', t.toFixed(1)); h.setAttribute('aria-valuetext', fine(t));
    });
    $('aText').textContent = a === null ? '–' : fine(a);
    $('bText').textContent = b === null ? '–' : fine(b);
    $('aLess').disabled = $('aMore').disabled = a === null;
    $('bLess').disabled = $('bMore').disabled = b === null;
    $('loop').disabled = !whole;
    $('loop').textContent = on ? 'Lặp: bật' : 'Lặp: tắt';
    $('loop').setAttribute('aria-pressed', on);
    $('clear').disabled = a === null && b === null;
    const text = whole ? (on ? 'Đang lặp ' : 'Đoạn đã chọn dài ') + (b - a).toFixed(1).replace('.', ',') + ' giây' + (on ? ', từ ' + fine(a) + ' tới ' + fine(b) + '.' : '. Bấm Lặp để lặp lại đoạn này.')
      : a !== null ? 'Đầu đoạn ở ' + fine(a) + '. Nghe tới hết đoạn rồi bấm Đặt cuối đoạn.'
        : 'Kéo ngang trên hình sóng để chọn đoạn cần tập, hoặc bấm Đặt đầu đoạn và Đặt cuối đoạn trong lúc nghe.';
    if ($('say').textContent !== text) $('say').textContent = text;
  }

  // Dịch một mốc: theo từng phách khi đang bắt theo phách, không thì 0,1 giây
  function nudge(key, dir) {
    if (mark[key] === null) return;
    let t = mark[key] + dir * 0.1;
    if (snapping()) {
      const near = dir > 0 ? song.beats.find((b) => b > mark[key] + 0.02) : [...song.beats].reverse().find((b) => b < mark[key] - 0.02);
      if (near !== undefined) t = near;
    }
    t = key === 'a' ? clamp(t, 0, mark.b === null ? song.duration : mark.b - SHORTEST) : clamp(t, mark.a === null ? 0 : mark.a + SHORTEST, song.duration);
    setMark({ [key]: t });
  }

  function setA() { if (!song) return; const t = snap(player.currentTime); setMark(mark.b !== null && mark.b > t + SHORTEST ? { a: t } : { a: t, b: null }); }
  function setB() {
    if (!song) return;
    const t = snap(player.currentTime), a = mark.a !== null && mark.a < t - SHORTEST ? mark.a : 0;
    if (t < SHORTEST) return;
    setMark({ a, b: t, on: true });
  }
  function toggleLoop() { if (mark.a !== null && mark.b !== null) setMark({ on: !mark.on }); }

  $('setA').addEventListener('click', setA);
  $('setB').addEventListener('click', setB);
  $('loop').addEventListener('click', toggleLoop);
  $('clear').addEventListener('click', () => setMark({ a: null, b: null }));
  [['aLess', 'a', -1], ['aMore', 'a', 1], ['bLess', 'b', -1], ['bMore', 'b', 1]].forEach(([id, key, dir]) => $(id).addEventListener('click', () => nudge(key, dir)));

  /* Bấm trên hình sóng để tua, kéo ngang để chọn đoạn, kéo hai mốc để chỉnh. Ngón tay kéo dọc thì trang vẫn cuộn. */
  let drag = null;
  const wave = $('tracks');
  const timeAt = (e) => { const box = $('wave').getBoundingClientRect(); return clamp((e.clientX - box.left) / box.width, 0, 1) * song.duration; };
  wave.addEventListener('pointerdown', (e) => {
    if (!song || !player || !e.target.closest('.strip, .ticks') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const key = e.target === $('handleA') ? 'a' : e.target === $('handleB') ? 'b' : null;
    drag = { id: e.pointerId, key, x: e.clientX, from: timeAt(e), moved: false, before: { ...mark } };
    if (wave.setPointerCapture) wave.setPointerCapture(e.pointerId);
  });
  wave.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId || !song) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 6) return;
    drag.moved = true;
    const t = snap(timeAt(e));
    if (drag.key === 'a') setMark({ a: drag.before.b === null ? t : Math.min(t, drag.before.b - SHORTEST) }, true);
    else if (drag.key === 'b') setMark({ b: drag.before.a === null ? t : Math.max(t, drag.before.a + SHORTEST) }, true);
    else setMark({ a: snap(drag.from), b: t, on: true }, true);
  });
  wave.addEventListener('pointerup', (e) => {
    if (!drag || drag.id !== e.pointerId || !song) return;
    const d = drag; drag = null;
    if (d.moved) setMark({}); else if (!d.key) seekTo(d.from);
  });
  wave.addEventListener('pointercancel', () => { if (drag && song) { const d = drag; drag = null; mark = d.before; drawMark(); } });
  ['a', 'b'].forEach((key) => $(key === 'a' ? 'handleA' : 'handleB').addEventListener('keydown', (e) => {
    const dir = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!dir) return;
    e.preventDefault(); e.stopPropagation(); nudge(key, dir);
  }));

  /* ---------- Tốc độ ---------- */

  let percent = 100, rateTimer = 0;
  function setRate(p) {
    percent = clamp(Math.round(p / 5) * 5, 40, 120);
    drawRate();
    clearTimeout(rateTimer);
    rateTimer = setTimeout(() => { if (player) player.setRate(percent / 100); }, 120); // đợi kéo xong mới làm lại tiếng
  }
  function drawRate() {
    $('rateText').textContent = percent + '%';
    $('slower').disabled = percent <= 40; $('faster').disabled = percent >= 120;
    presets.forEach(([v, b, n]) => { b.setAttribute('aria-pressed', v === percent); n.textContent = song && song.bpm ? Math.round(song.bpm * v / 100) + ' phách/phút' : ''; });
  }
  $('slower').addEventListener('click', () => setRate(percent - 5));
  $('faster').addEventListener('click', () => setRate(percent + 5));

  /* ---------- Từng phần ---------- */

  const isSolo = (i) => mixer.every((m, k) => m.on === (k === i));
  const icon = (paths) => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';
  const SPEAKER = icon('<path d="M4 9.5H7.5L12 5.5V18.5L7.5 14.5H4Z"/><path class="yes" d="M15.5 9Q17.5 12 15.5 15M18.5 6.5Q22 12 18.5 17.5"/><path class="no" d="M16 9.5L21 14.5M21 9.5L16 14.5"/>');
  const PHONES = icon('<path d="M4 16V12.5A8 8 0 0 1 20 12.5V16"/><rect x="3.5" y="14" width="4" height="6" rx="1.5"/><rect x="16.5" y="14" width="4" height="6" rx="1.5"/>');

  const partRows = PARTS.map((part, i) => {
    const row = document.createElement('div');
    row.className = 'row part';
    // Chuỗi HTML này chỉ gồm nội dung viết sẵn ở trên
    row.innerHTML = '<div class="name"><span class="dot p' + i + '"></span><span class="text">' + part.name + '</span></div>' +
      '<div class="controls"><button type="button" class="icon toggle">' + SPEAKER + '</button><button type="button" class="icon solo">' + PHONES + '</button></div>' +
      '<div class="level"><input type="range" min="0" max="1" step="0.05" value="1" aria-label="Độ to của ' + part.name + '"></div><div class="share"></div><div class="strip"><canvas aria-hidden="true"></canvas></div>';
    if (part.note) row.title = part.name + ': ' + part.note;
    const [toggle, solo] = row.querySelectorAll('button'), level = row.querySelector('input');
    level.addEventListener('input', () => { mixer[i].level = +level.value; mixer[i].on = +level.value > 0; mix(); });
    toggle.addEventListener('click', () => { mixer[i].on = !mixer[i].on; if (mixer[i].on && !mixer[i].level) mixer[i].level = 1; mix(); });
    solo.addEventListener('click', () => { const back = isSolo(i); mixer.forEach((m, k) => { m.on = back || k === i; }); mix(); });
    return { row, level, toggle, solo, share: row.querySelector('.share'), canvas: row.querySelector('canvas') };
  });
  $('partRows').replaceChildren(...partRows.map((x) => x.row));

  function mix() { mixer.forEach((m, i) => player.setGain(i, m.on ? m.level : 0)); drawParts(); }

  function drawParts() {
    const say = (el, text) => { el.title = text; el.setAttribute('aria-label', text); };
    partRows.forEach(({ row, level, toggle, solo, share }, i) => {
      const m = mixer[i], name = PARTS[i].name.toLowerCase();
      row.classList.toggle('off', !m.on);
      level.value = m.on ? m.level : 0;
      share.textContent = m.ready ? Math.round((m.on ? m.level : 0) * 100) + '%' : '';
      toggle.setAttribute('aria-pressed', m.on); say(toggle, (m.on ? 'Tắt ' : 'Bật ') + name);
      solo.setAttribute('aria-pressed', isSolo(i)); say(solo, isSolo(i) ? 'Nghe lại tất cả' : 'Chỉ nghe ' + name);
      level.disabled = toggle.disabled = solo.disabled = !m.ready;
    });
  }

  /* ---------- Thanh phát và phím tắt ---------- */

  $('play').addEventListener('click', togglePlay);
  $('seek').addEventListener('input', () => seekTo(+$('seek').value));
  $('volume').addEventListener('input', () => { if (player) player.volume = +$('volume').value; });

  document.addEventListener('keydown', (e) => {
    if (!song || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target, range = el.matches && el.matches('input[type=range]'), button = el.closest && el.closest('button, summary, input[type=checkbox]');
    if (e.key === ' ' || e.key === 'Spacebar') { if (button) return; e.preventDefault(); togglePlay(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (range) return; e.preventDefault(); skip(e.key === 'ArrowLeft' ? -2 : 2); return; }
    const act = { a: setA, b: setB, l: toggleLoop, ',': () => tranh.step(-1), '.': () => tranh.step(1), '-': () => setRate(percent - 5), '=': () => setRate(percent + 5), '+': () => setRate(percent + 5) }[e.key.toLowerCase()];
    if (act && !e.repeat) { e.preventDefault(); act(); }
  });
  // Bấm nút bằng chuột thì trả phím cách lại cho nút phát
  document.addEventListener('click', (e) => { const b = e.detail && e.target.closest('.app button'); if (b && song && b.id !== 'play') b.blur(); });

  /* ---------- Chọn tệp, kéo thả, bài mẫu ---------- */

  const pick = () => $('file').click();
  $('choose').addEventListener('click', pick);
  $('chooseHere').addEventListener('click', pick);
  $('cancel').addEventListener('click', () => goStart());
  $('file').addEventListener('change', () => {
    const file = $('file').files[0];
    if (file) openFile(file);
    try { $('file').value = ''; } catch (e) { /* để chọn lại đúng tệp cũ được */ }
  });

  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let hideBanner = 0;
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    $('dropBanner').hidden = false;
    clearTimeout(hideBanner);
    hideBanner = setTimeout(() => { $('dropBanner').hidden = true; }, 250);
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    $('dropBanner').hidden = true;
    const file = e.dataTransfer.files[0];
    if (file) openFile(file);
  });

  // Hai bài mẫu: một bài ban nhạc, một bài đàn tranh. Tệp nào không có thì nút của nó vẫn ẩn.
  const isPage = (res) => /text\/html/.test(res.headers.get('content-type') || '');
  samples.forEach((b) => {
    const url = 'sample/' + b.dataset.sample + '.mp3', name = SAMPLES[b.dataset.sample];
    fetch(url, { method: 'HEAD' }).then((res) => { if (!res.ok || isPage(res)) return; found.add(b.dataset.sample); $('noSong').hidden = true; showSamples(); }).catch(() => { /* không có mạng thì thôi */ });
    b.addEventListener('click', async () => {
      const id = stopEverything();
      samples.forEach((x) => { x.disabled = true; });
      try {
        const res = await fetch(url);
        if (!res.ok || isPage(res)) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        if (id === run) openFile(new File([blob], name, { type: 'audio/mpeg' }));
      } catch (e) {
        if (id === run) goStart(MSG.sample);
      } finally { samples.forEach((x) => { x.disabled = false; }); }
    });
  });

  /* ---------- Trang phím tắt, liên kết ---------- */

  function showHelp(yes) { $('help').hidden = !yes; $('work').hidden = yes; $('helpButton').setAttribute('aria-pressed', yes); $('main').scrollTop = 0; if (!yes) drawWave(); }
  $('helpButton').addEventListener('click', () => showHelp($('help').hidden));
  // Trang nhạc cụ chỉ nằm cạnh trang này trên GitHub, không có ở bản xem trên claude.ai
  $('musicLink').hidden = !/tap-dan\.html$/.test(location.pathname);

  /* ---------- Vẽ lại khi đổi cỡ hoặc đổi sáng tối ---------- */

  if (window.ResizeObserver) {
    let queued = false;
    new ResizeObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; drawWave(); }); }).observe($('main'));
  } else window.addEventListener('resize', drawWave);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', drawWave);
  new MutationObserver(drawWave).observe(document.documentElement, { attributeFilter: ['data-theme'] });

  setState('start');
})();
