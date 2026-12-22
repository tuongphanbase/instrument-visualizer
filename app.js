/* Giao diện: nhận tệp nhạc, giao cho worker.js phân tích, rồi thắp đèn sân khấu theo tiếng nhạc. */
(function () {
  'use strict';

  const RATE = 16000;
  const MAX_BYTES = 300 * 1024 * 1024;
  const MAX_SECONDS = 30 * 60;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const audio = $('audio');

  const MSG = {
    notMusic: 'Tệp này không phải tệp nhạc. Bạn chọn một tệp mp3, wav, m4a, ogg hoặc flac nhé.',
    decode: 'Trình duyệt không đọc được âm thanh trong tệp này. Có thể tệp bị hỏng hoặc dùng định dạng lạ. Bạn thử đổi sang mp3 hoặc wav nhé.',
    empty: 'Tệp này trống, không có gì để nghe.',
    silent: 'Tệp này không có tiếng, nên không có nhạc cụ nào để nhận ra.',
    short: 'Đoạn nhạc này ngắn hơn 1 giây, chưa đủ để nhận ra nhạc cụ. Bạn chọn đoạn dài hơn nhé.',
    long: 'Bài này dài hơn 30 phút. Trình duyệt dễ hết bộ nhớ với tệp dài như vậy, nên bạn cắt ngắn rồi thử lại nhé.',
    big: 'Tệp này nặng hơn 300 MB. Trình duyệt dễ hết bộ nhớ với tệp lớn như vậy, nên bạn chọn tệp nhỏ hơn hoặc đổi sang mp3 nhé.',
    crash: 'Phần nghe nhạc bị lỗi giữa chừng. Bạn thử lại một lần nữa, hoặc thử một tệp ngắn hơn.',
    sample: 'Không tải được bài mẫu. Bạn kiểm tra mạng rồi thử lại, hoặc chọn tệp của mình.',
    play: 'Trình duyệt không phát được tệp này, nhưng bạn vẫn xem được kết quả bên trên.'
  };

  class UserError extends Error {}
  const fail = (key) => { throw new UserError(MSG[key]); };

  /* ---------- Trạng thái chung ---------- */

  let run = 0;            // tăng mỗi khi bắt đầu, hủy hoặc đổi bài; việc cũ thấy số khác thì tự dừng
  let worker = null;
  let fileUrl = null;
  let song = null;        // { result, list: [{ id, info, data, spot, strip, shown, on }] }

  function setState(state) {
    document.body.dataset.state = state;
    $('startPanel').hidden = state !== 'start';
    $('busyPanel').hidden = state !== 'busy';
    $('resultPanel').hidden = state !== 'result';
    $('opening').hidden = state === 'result';
    $('stage').hidden = state !== 'result';
    $('score').hidden = state !== 'result';
    $('player').hidden = state !== 'result';
  }

  function stopEverything() {
    run++;
    if (worker) { worker.terminate(); worker = null; }
    audio.pause();
    if (fileUrl) {
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(fileUrl);
      fileUrl = null;
    }
    song = null;
    $('play').classList.remove('on');
    return run;
  }

  function goStart(message) {
    stopEverything();
    setState('start');
    $('error').textContent = message || '';
    $('error').hidden = !message;
    lightOpening(null);
    layoutAll();
    $('choose').focus();
    if (message) window.scrollTo(0, 0);
  }

  /* ---------- Đọc tệp ---------- */

  function decodeWith(ctx, buffer) {
    // Safari cũ chỉ có kiểu gọi lại, trình duyệt mới trả về Promise
    return new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(buffer, resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
  }

  function mixToMono(buf) {
    const n = buf.length, channels = buf.numberOfChannels;
    const out = new Float32Array(n);
    for (let c = 0; c < channels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < n; i++) out[i] += data[i] / channels;
    }
    return out;
  }

  // Phương án cuối khi trình duyệt không tự đổi được sang 16 kHz: lấy trung bình từng đoạn mẫu
  function resampleByHand(pcm, from) {
    const ratio = from / RATE;
    const out = new Float32Array(Math.floor(pcm.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const a = Math.floor(i * ratio);
      const b = Math.max(a + 1, Math.min(pcm.length, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = a; j < b; j++) sum += pcm[j];
      out[i] = sum / (b - a);
    }
    return out;
  }

  async function decodeFile(file) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    try {
      const buf = await decodeWith(new Offline(1, 1, RATE), await file.arrayBuffer());
      const pcm = mixToMono(buf);
      return buf.sampleRate === RATE ? pcm : resampleByHand(pcm, buf.sampleRate);
    } catch (e) { /* thử cách thứ hai bên dưới */ }

    const Live = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    try {
      ctx = new Live();
      const buf = await decodeWith(ctx, await file.arrayBuffer());
      try {
        const off = new Offline(1, Math.ceil(buf.duration * RATE), RATE);
        const src = off.createBufferSource();
        src.buffer = buf;
        src.connect(off.destination);
        src.start();
        return mixToMono(await off.startRendering());
      } catch (e) {
        return resampleByHand(mixToMono(buf), buf.sampleRate);
      }
    } catch (e) {
      fail('decode');
    } finally {
      if (ctx && ctx.close) Promise.resolve(ctx.close()).catch(() => {});
    }
  }

  // Hỏi độ dài trước khi giải mã để không tốn bộ nhớ cho tệp quá dài. Không biết thì trả về null.
  function askDuration() {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        audio.removeEventListener('loadedmetadata', done);
        audio.removeEventListener('error', done);
        resolve(Number.isFinite(audio.duration) ? audio.duration : null);
      };
      const timer = setTimeout(done, 3000);
      audio.addEventListener('loadedmetadata', done);
      audio.addEventListener('error', done);
      audio.src = fileUrl;
      audio.load();
    });
  }

  const isSilent = (pcm) => {
    for (let i = 0; i < pcm.length; i++) if (Math.abs(pcm[i]) > 1e-3) return false;
    return true;
  };

  /* ---------- Phân tích ---------- */

  function showProgress(text, value, percentText) {
    if ($('stepText').textContent !== text) {
      $('stepText').textContent = text;
      $('status').textContent = text;
    }
    $('stepPct').textContent = percentText || '';
    $('bar').setAttribute('aria-valuenow', Math.round(value * 100));
    $('bar').firstElementChild.style.transform = 'scaleX(' + value.toFixed(3) + ')';
    lightOpening(value);
  }

  function analyze(pcm, id) {
    return new Promise((resolve, reject) => {
      const w = worker = new Worker('worker.js');
      const crash = (detail) => { console.error('worker:', detail); reject(new UserError(MSG.crash)); };
      w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); crash(e.message); };
      w.onmessageerror = () => crash('messageerror');
      w.onmessage = ({ data }) => {
        if (id !== run) return;
        if (data.type === 'progress') {
          const v = clamp(data.value || 0, 0, 1);
          if (data.phase === 'model') showProgress('Đang tải mô hình…', 0.1 + v * 0.15);
          else showProgress('Đang nghe bài nhạc…', 0.25 + v * 0.75, Math.round(v * 100) + '%');
        } else if (data.type === 'result') resolve(data.result);
        else if (data.type === 'error') crash(data.message);
      };
      w.postMessage({ type: 'analyze', pcm, sampleRate: RATE }, [pcm.buffer]);
    });
  }

  async function openFile(file) {
    const id = stopEverything();
    $('error').hidden = true;
    document.querySelectorAll('[data-filename]').forEach((el) => { el.textContent = file.name || 'Bài nhạc'; });
    setState('busy');
    layoutAll();
    showProgress('Đang đọc tệp…', 0.02);
    $('cancel').focus();
    window.scrollTo(0, 0);

    try {
      if (!file.size) fail('empty');
      if (/^(image|text)\/|pdf|zip/.test(file.type || '')) fail('notMusic');
      if (file.size > MAX_BYTES) fail('big');
      fileUrl = URL.createObjectURL(file);
      const guess = await askDuration();
      if (id !== run) return;
      if (guess && guess > MAX_SECONDS + 1) fail('long');

      const pcm = await decodeFile(file);
      if (id !== run) return;
      if (!pcm.length) fail('empty');
      if (pcm.length < RATE) fail('short');
      if (pcm.length > (MAX_SECONDS + 1) * RATE) fail('long');
      if (isSilent(pcm)) fail('silent');

      showProgress('Đang tải mô hình…', 0.1);
      const result = await analyze(pcm, id);
      if (id !== run) return;
      worker.terminate();
      worker = null;
      showResult(result);
    } catch (e) {
      if (id !== run) return;
      if (!(e instanceof UserError)) console.error(e);
      goStart(e instanceof UserError ? e.message : MSG.crash);
    }
  }

  /* ---------- Vẽ sân khấu ---------- */

  function makeSpot(id, tag, withLabel) {
    const info = INSTRUMENTS[id];
    const el = document.createElement(tag);
    el.className = 'spot';
    el.dataset.id = id;
    // Chuỗi HTML này chỉ gồm nội dung viết sẵn trong instruments.js
    el.innerHTML = '<span class="scene"><span class="cone"></span><span class="lamp"></span><span class="pool"></span>' +
      '<span class="art">' + info.svg + '</span></span>' +
      (withLabel ? '<span class="label">' + info.name + (info.note ? '<small>' + info.note + '</small>' : '') +
        '<span class="sr">. Nhảy tới đoạn kế tiếp</span></span>' : '');
    return el;
  }

  // Chia đều nhạc cụ vào các bậc sân khấu, hàng đầu đông hơn nếu lẻ
  function layoutStage(stage, spots, oneRow) {
    const total = document.documentElement.clientWidth || 360;
    const drape = document.querySelector('.drape').offsetWidth || 10;
    const width = (stage.clientWidth || total) - (total > 700 ? drape * 1.5 : drape * 2);
    const n = spots.length;
    if (!n) { stage.replaceChildren(); return; }
    const perRow = oneRow ? n : clamp(Math.floor(width / 112), 2, 7);
    const rows = Math.ceil(n / perRow);
    const most = Math.ceil(n / rows);
    const cw = Math.min(Math.floor(width / most), n <= 2 ? 300 : 230);
    const largest = oneRow ? 190 : rows === 1 ? 230 : total > 700 ? 150 : 104;
    const size = Math.min(cw - 6, largest);
    stage.style.setProperty('--cw', cw + 'px');
    stage.style.setProperty('--size', size + 'px');
    stage.style.setProperty('--scene', Math.round(size * 1.12 + 24) + 'px');

    if (stage.children.length === rows && stage.children[0].children.length === most) return;
    const focused = document.activeElement;
    const extra = n % rows, base = Math.floor(n / rows);
    const list = [];
    for (let r = 0, i = 0; r < rows; r++) {
      const riser = document.createElement('div');
      riser.className = 'riser';
      const count = base + (r < extra ? 1 : 0);
      riser.append(...spots.slice(i, i + count));
      i += count;
      list.push(riser);
    }
    stage.replaceChildren(...list);
    if (stage.contains(focused)) focused.focus({ preventScroll: true });
  }

  /* Sân khấu ở màn hình đầu: vài nhạc cụ, vài ngọn đèn */
  const OPENING = [['strings', 0], ['sax', 0.9, 'extra'], ['piano', 0], ['vocal', 1], ['drums', 0, 'extra'], ['acgtr', 0.9], ['brass', 0, 'extra']];
  const openingSpots = OPENING.map(([id, level, cls]) => {
    const el = makeSpot(id, 'div', false);
    if (cls) el.classList.add(cls);
    el.style.setProperty('--l', level);
    return el;
  });

  // value null: đèn như lúc đầu; 0..1: đèn sáng dần từ trái sang theo tiến độ
  function lightOpening(value) {
    openingSpots.forEach((el, i) => {
      const l = value === null ? OPENING[i][1] : clamp(value * openingSpots.length - i, 0, 1);
      el.style.setProperty('--l', l.toFixed(2));
    });
  }

  function layoutAll() {
    if (!$('opening').hidden) {
      const small = (document.documentElement.clientWidth || 360) <= 700;
      const visible = openingSpots.filter((el) => !small || !el.classList.contains('extra'));
      layoutStage($('opening'), visible, true);
    }
    if (song) {
      layoutStage($('stage'), song.list.map((x) => x.spot), false);
      drawTimeline();
    }
  }

  /* ---------- Kết quả ---------- */

  const time = (s) => {
    s = Math.max(0, Math.floor(s + 1e-6));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const percent = (share) => (share > 0 && share < 0.01 ? 'dưới 1%' : Math.round(share * 100) + '%');

  function showResult(result) {
    const list = result.instruments.filter((x) => INSTRUMENTS[x.id]).map((data) => {
      const info = INSTRUMENTS[data.id];
      const spot = makeSpot(data.id, 'button', true);
      spot.type = 'button';
      const row = document.createElement('li');
      row.className = 'row';
      row.innerHTML = '<div class="name"><b></b> <span></span></div><div class="strip"><canvas aria-hidden="true"></canvas></div>';
      row.querySelector('b').textContent = info.name;
      row.querySelector('span').textContent = percent(data.share) + ' bài';
      const item = { id: data.id, info, data, spot, row, canvas: row.querySelector('canvas'), shown: 0, set: -1 };
      spot.addEventListener('click', (e) => {
        jumpToNext(item);
        if (e.detail) spot.blur(); // bấm bằng chuột: trả phím cách lại cho nút phát
      });
      return item;
    });
    song = { result, list, nowText: null, nowAt: -1e9 };

    $('rows').replaceChildren(...list.map((x) => x.row));
    $('stage').replaceChildren();
    $('empty').hidden = list.length > 0;
    $('unsure').hidden = !(result.unsure && list.length);
    $('now').hidden = list.length === 0;
    $('scoreHint').hidden = list.length === 0;
    $('playError').hidden = true;
    $('seek').max = result.duration;
    $('dur').textContent = time(result.duration);
    setState('result');
    layoutAll();
    paint(true);
    $('status').textContent = list.length ? 'Đã nghe xong, nhận ra ' + list.length + ' nhạc cụ.' : 'Đã nghe xong, không nhận ra nhạc cụ nào đủ rõ.';
    $('play').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function levelAt(data, t) {
    const r = song.result;
    if (t >= r.duration - 0.02) return 0;
    const x = t / r.hop, i = Math.floor(x);
    const a = data.level[i] || 0;
    const b = i + 1 < r.n ? data.level[i + 1] : a;
    return a + (b - a) * (x - i);
  }

  let lastFrame = 0;

  // Vẽ một khung hình. snap = true: nhảy thẳng tới mức sáng mới (khi dừng hoặc tua)
  function paint(snap) {
    if (!song) return;
    const now = performance.now();
    const ease = snap ? 1 : 1 - Math.exp(-Math.min(200, now - lastFrame) / 60);
    lastFrame = now;
    const duration = song.result.duration;
    const t = clamp(audio.currentTime || 0, 0, duration);

    for (const item of song.list) {
      const level = levelAt(item.data, t);
      item.on = level > 0.02;
      // Đã chơi thì phải thấy rõ là sáng, phần còn lại theo độ mạnh của tiếng
      const target = item.on ? 0.45 + 0.55 * Math.min(1, level) : 0;
      item.shown += (target - item.shown) * ease;
      const value = Math.round(item.shown * 100) / 100;
      if (value !== item.set) {
        item.set = value;
        item.spot.style.setProperty('--l', value);
      }
    }

    $('playhead').style.transform = 'translateX(' + (t / duration * 100).toFixed(3) + '%)';
    const label = time(t);
    if ($('cur').textContent !== label) {
      $('cur').textContent = label;
      $('seek').setAttribute('aria-valuetext', label + ' trên ' + time(duration));
    }
    $('seek').value = t;
    if (snap || now - song.nowAt > 500) {
      song.nowAt = now;
      writeNow(t);
    }
  }

  function writeNow(t) {
    const names = song.list.filter((x) => x.on).map((x) => x.info.name).join(' · ');
    const label = audio.paused ? 'Tại ' + time(t) + ':' : 'Đang chơi:';
    const text = label + names;
    if (text === song.nowText) return;
    song.nowText = text;
    $('nowLabel').textContent = label;
    $('nowNames').textContent = names || 'chưa có nhạc cụ nào';
  }

  function loop() {
    if (!song || audio.paused) return;
    paint(false);
    requestAnimationFrame(loop);
  }

  /* ---------- Phát và tua ---------- */

  function togglePlay() {
    if (!song) return;
    if (!audio.paused) { audio.pause(); return; }
    $('playError').hidden = true;
    const p = audio.play();
    if (p && p.catch) p.catch((e) => {
      if (e && e.name === 'AbortError') return;
      showPlayError();
    });
  }

  function showPlayError() {
    if (!song) return;
    $('playError').textContent = MSG.play;
    $('playError').hidden = false;
  }

  function seekTo(t) {
    if (!song) return;
    audio.currentTime = clamp(t, 0, song.result.duration);
    paint(true);
  }

  function jumpToNext(item) {
    const starts = item.data.segments.map((s) => s[0]);
    if (!starts.length) return;
    const t = audio.currentTime || 0;
    const next = starts.find((s) => s > t + 0.3);
    seekTo(next === undefined ? starts[0] : next);
  }

  audio.addEventListener('play', () => {
    $('play').classList.add('on');
    $('play').setAttribute('aria-label', 'Tạm dừng');
    lastFrame = performance.now();
    requestAnimationFrame(loop);
  });
  const stopped = () => {
    $('play').classList.remove('on');
    $('play').setAttribute('aria-label', 'Phát');
    paint(true);
  };
  audio.addEventListener('pause', stopped);
  audio.addEventListener('ended', stopped);
  audio.addEventListener('seeked', () => paint(true));
  audio.addEventListener('error', () => { if (song && fileUrl) showPlayError(); });

  $('play').addEventListener('click', togglePlay);
  $('seek').addEventListener('input', () => seekTo(+$('seek').value));
  $('volume').addEventListener('input', () => { audio.volume = +$('volume').value; });

  document.addEventListener('keydown', (e) => {
    if (!song || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target;
    const tag = el.tagName;
    if (e.key === ' ') {
      if (tag === 'BUTTON' || tag === 'SUMMARY') return; // phím cách bấm chính nút đó
      e.preventDefault();
      if (!e.repeat) togglePlay();
      return;
    }
    if (el === $('volume')) return;
    let step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
    if (!step && el === $('seek')) step = { ArrowDown: -5, ArrowUp: 5 }[e.key];
    if (!step) return;
    e.preventDefault();
    seekTo((audio.currentTime || 0) + step);
  });

  /* ---------- Dòng thời gian ---------- */

  function drawStrip(canvas, values, color) {
    const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
    const g = canvas.getContext && canvas.getContext('2d');
    if (!g || !w || !h) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = canvas.width = Math.round(w * dpr), H = canvas.height = Math.round(h * dpr);
    g.clearRect(0, 0, W, H);
    g.fillStyle = color;
    const n = values.length;
    for (let x = 0; x < W; x++) {
      const a = Math.floor(x / W * n), b = Math.max(a + 1, Math.floor((x + 1) / W * n));
      let top = 0;
      for (let i = a; i < b && i < n; i++) if (values[i] > top) top = values[i];
      if (top <= 0.02) continue;
      const bar = Math.max(3 * dpr, Math.min(1, top) * (H - 4 * dpr));
      g.fillRect(x, (H - bar) / 2, 1, bar);
    }
  }

  function drawTimeline() {
    if (!song) return;
    const { duration, envelope } = song.result;
    drawStrip(document.querySelector('[data-strip="all"] canvas'), envelope, '#5b3a30');
    for (const item of song.list) drawStrip(item.canvas, item.data.level, item.info.color);

    const width = $('ticks').clientWidth || 320;
    const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const step = steps.find((s) => s / duration * width >= 58) || 600;
    const marks = [];
    for (let t = 0; t <= duration; t += step) {
      const mark = document.createElement('span');
      mark.textContent = time(t);
      mark.style.left = (t / duration * 100).toFixed(3) + '%';
      marks.push(mark);
    }
    $('ticks').replaceChildren(...marks);
  }

  // Kéo để tua. Với ngón tay, trang vẫn cuộn dọc được nhờ touch-action: pan-y
  let drag = null;
  const tracks = $('tracks');
  const dragSeek = (e) => {
    const box = drag.strip.getBoundingClientRect();
    if (box.width) seekTo((e.clientX - box.left) / box.width * song.result.duration);
  };
  tracks.addEventListener('pointerdown', (e) => {
    const strip = e.target.closest('.strip');
    if (!strip || !song || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, strip, x: e.clientX, moving: e.pointerType !== 'touch' };
    if (drag.moving) {
      e.preventDefault();
      if (strip.setPointerCapture) strip.setPointerCapture(e.pointerId);
      dragSeek(e);
    }
  });
  tracks.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId || !song) return;
    if (!drag.moving && Math.abs(e.clientX - drag.x) > 6) drag.moving = true;
    if (drag.moving) dragSeek(e);
  });
  tracks.addEventListener('pointerup', (e) => {
    if (drag && drag.id === e.pointerId && song) dragSeek(e); // chạm nhẹ cũng tua
    drag = null;
  });
  tracks.addEventListener('pointercancel', () => { drag = null; });

  /* ---------- Chọn tệp, kéo thả, bài mẫu ---------- */

  const pick = () => $('file').click();
  $('choose').addEventListener('click', pick);
  $('another').addEventListener('click', pick);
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

  const SAMPLE = 'sample/bai-mau.mp3';
  const isPage = (res) => /text\/html/.test(res.headers.get('content-type') || '');
  fetch(SAMPLE, { method: 'HEAD' })
    .then((res) => { $('sample').hidden = !res.ok || isPage(res); })
    .catch(() => { /* không có bài mẫu thì nút vẫn ẩn */ });

  $('sample').addEventListener('click', async () => {
    const id = stopEverything();
    $('sample').disabled = true;
    try {
      const res = await fetch(SAMPLE);
      if (!res.ok || isPage(res)) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      if (id === run) openFile(new File([blob], 'Bài mẫu', { type: 'audio/mpeg' }));
    } catch (e) {
      if (id === run) goStart(MSG.sample);
    } finally {
      $('sample').disabled = false;
    }
  });

  /* ---------- Khởi động ---------- */

  layoutAll();
  if (window.ResizeObserver) {
    let queued = false;
    new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; layoutAll(); });
    }).observe(document.querySelector('main'));
  } else {
    window.addEventListener('resize', layoutAll);
  }

  // #demo hoặc ?demo: xem thử giao diện với kết quả giả, không cần worker
  if (location.hash === '#demo' || /[?&]demo\b/.test(location.search)) {
    const s = document.createElement('script');
    s.src = 'mock.js';
    s.onload = () => {
      stopEverything();
      document.querySelectorAll('[data-filename]').forEach((el) => { el.textContent = MOCK.file.name; });
      fileUrl = URL.createObjectURL(MOCK.file);
      audio.src = fileUrl;
      showResult(MOCK.result);
    };
    document.body.append(s);
  }
})();
