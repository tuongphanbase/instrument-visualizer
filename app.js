/* Giao diện: nhận tệp nhạc, giao cho worker.js phân tích, rồi cho từng dòng nhạc cụ sáng lên theo tiếng nhạc.
 * Kết quả nghe nhanh hiện trước; trong lúc người dùng xem, worker tách bài và nghe kỹ lại rồi thay kết quả. */
(function () {
  'use strict';

  const RATE = 16000;             // đủ cho lượt nghe nhanh
  const SPLIT_RATE = 44100;       // mô hình tách bài cần đúng tần số này
  const SPLIT_SECONDS = 12 * 60;  // bài dài hơn thì chỉ nghe nhanh, vì tách tốn bộ nhớ
  const MAX_BYTES = 300 * 1024 * 1024;
  const MAX_SECONDS = 30 * 60;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const audio = $('audio');
  let media = audio;      // thứ đang phát: thẻ audio, hoặc bộ phát từng phần khi người dùng tắt bớt phần nào đó
  let stems = null;       // StemPlayer của bài này, có sau khi tách xong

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
    refined: 'Đã tách bài và nghe lại từng phần. Đây là kết quả kỹ hơn.',
    refineFailed: 'Máy này không tách được bài, nên đây là kết quả nghe nhanh. Trống và bass dễ bị sót.',
    tooLong: 'Bài dài hơn 12 phút nên trang chỉ nghe nhanh, không tách từng phần. Trống và bass dễ bị sót.',
    play: 'Trình duyệt không phát được tệp này, nhưng bạn vẫn xem được kết quả bên trên.'
  };

  class UserError extends Error {}
  const fail = (key) => { throw new UserError(MSG[key]); };

  /* ---------- Trạng thái chung ---------- */

  let run = 0;            // tăng mỗi khi bắt đầu, hủy hoặc đổi bài; việc cũ thấy số khác thì tự dừng
  let worker = null;
  let fileUrl = null;
  let fileName = '';
  let lastFile = null;    // để nghe lại đúng bài này sau khi dạy thêm nhạc cụ
  let sampleReady = false; // có tệp bài mẫu trên máy chủ
  // Đang mở bài mẫu thì thanh bên đã có dòng tên bài, nên ẩn nút Bài mẫu để khỏi hiện hai lần
  const showSideSample = () => {
    $('sideSample').hidden = !sampleReady || (document.body.dataset.state !== 'start' && fileName === 'Bài mẫu');
  };
  let song = null;        // { result, list: [{ id, info, data, spot, strip, shown, on }] }

  function setState(state) {
    const on = state === 'result';
    document.body.dataset.state = state;
    $('startPanel').hidden = state !== 'start';
    $('busyPanel').hidden = state !== 'busy';
    for (const id of ['facts', 'wholeRow', 'playline', 'honest']) $(id).hidden = !on;
    $('songItem').hidden = state === 'start';
    $('noSong').hidden = state !== 'start' || !$('sample').hidden;
    showSideSample();
    $('idle').hidden = on;
    $('play').disabled = $('seek').disabled = !on;
    if (on) return;
    for (const id of ['parts', 'partsSave', 'partsHere', 'now', 'empty', 'unsure', 'scoreHint', 'partHint', 'chordNow', 'keyFact', 'bpmFact', 'playError']) $(id).hidden = true;
    $('chordTab').disabled = true;
    $('cur').textContent = $('dur').textContent = '0:00';
    $('seek').value = 0;
    showRefine(null);
    setBadge(state === 'busy' ? 'Đang nghe' : '', 'warn');
    if (state === 'start') setTitle('Chưa có bài nào');
    showBlank();
    setView('lanes');
  }

  const setTitle = (text) => document.querySelectorAll('[data-filename]').forEach((el) => { el.textContent = text; });

  function setBadge(text, kind) {
    $('badge').textContent = text;
    $('badge').className = 'badge ' + (kind || '');
    $('badge').hidden = !text;
  }

  // Cùng một bài, nhiều cách xem: bảng dòng thời gian, ô hình, hợp âm; thêm trang giải thích
  const VIEWS = { lanes: 'lanes', tiles: 'tiles', chords: 'hopam', teach: 'teach', help: 'help' };
  let view = 'lanes';

  function setView(next) {
    view = next;
    for (const name in VIEWS) $(VIEWS[name]).hidden = name !== next;
    document.querySelectorAll('button[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === next));
    $('main').scrollTop = 0;
    drawTimeline();
  }
  document.querySelectorAll('button[data-view]').forEach((b) => b.addEventListener('click', () => {
    setView(b.dataset.view);
    if ((b.dataset.view === 'help' || b.dataset.view === 'teach') && $('main').scrollIntoView && innerWidth <= 760) $('main').scrollIntoView();
  }));

  function stopEverything() {
    run++;
    if (worker) { worker.terminate(); worker = null; }
    audio.pause();
    if (stems) { stems.close(); stems = null; }
    media = audio;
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
    $('chooseHere').focus({ preventScroll: true });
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

  // Giữ tối đa hai kênh. Bài một kênh thì hai bên giống nhau; nhiều hơn hai kênh thì trộn lại.
  function toStereo(buf) {
    const n = buf.numberOfChannels, copy = (c) => Float32Array.from(buf.getChannelData(c));
    if (n === 2) return [copy(0), copy(1)];
    const mix = copy(0);
    for (let c = 1; c < n; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < mix.length; i++) mix[i] += data[i];
    }
    if (n > 1) for (let i = 0; i < mix.length; i++) mix[i] /= n;
    return [mix, mix.slice()];
  }

  const toMono = ([left, right]) => { for (let i = 0; i < left.length; i++) left[i] = (left[i] + right[i]) / 2; return left; };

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

  // Trả về { left, right, rate }. Bài vừa phải: hai kênh 44,1 kHz để tách được. Bài dài: một kênh 16 kHz.
  async function decodeFile(file, seconds) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const rates = seconds && seconds <= SPLIT_SECONDS ? [SPLIT_RATE, RATE] : [RATE];
    for (const rate of rates) {
      try {
        const buf = await decodeWith(new Offline(rate === RATE ? 1 : 2, 1, rate), await file.arrayBuffer());
        if (rate === SPLIT_RATE) {
          if (buf.sampleRate !== rate) continue;
          const [left, right] = toStereo(buf);
          return { left, right, rate };
        }
        const pcm = toMono(toStereo(buf));
        return { left: buf.sampleRate === RATE ? pcm : resampleByHand(pcm, buf.sampleRate), right: null, rate: RATE };
      } catch (e) { /* thử cách kế tiếp */ }
    }

    const Live = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    try {
      ctx = new Live();
      const buf = await decodeWith(ctx, await file.arrayBuffer());
      let pcm;
      try {
        const off = new Offline(1, Math.ceil(buf.duration * RATE), RATE);
        const src = off.createBufferSource();
        src.buffer = buf;
        src.connect(off.destination);
        src.start();
        pcm = toMono(toStereo(await off.startRendering()));
      } catch (e) {
        pcm = resampleByHand(toMono(toStereo(buf)), buf.sampleRate);
      }
      return { left: pcm, right: null, rate: RATE };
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
  }

  // Trả về kết quả nghe nhanh. Nếu worker còn tách bài thì nó cứ chạy tiếp, kết quả kỹ hơn tới qua refine().
  function analyze(sound, id) {
    return new Promise((resolve, reject) => {
      const w = worker = new Worker('worker.js?v=6');
      const { left, right, rate } = sound;
      const player = right && new StemPlayer(rate, left.length);
      let shown = false;
      const finish = () => { w.terminate(); if (worker === w) worker = null; };
      const crash = (detail) => {
        console.error('worker:', detail);
        if (!shown) { reject(new UserError(MSG.crash)); return; }
        finish();
        if (id === run) showRefine('failed');
      };
      w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); crash(e.message); };
      w.onmessageerror = () => crash('messageerror');
      w.onmessage = ({ data }) => {
        if (id !== run) return;
        const v = clamp(data.value || 0, 0, 1);
        if (data.type === 'progress') {
          if (data.phase === 'model') showProgress('Đang tải mô hình…', 0.1 + v * 0.15);
          else if (data.phase === 'analyze') showProgress('Đang nghe nhanh cả bài…', 0.25 + v * 0.75, Math.round(v * 100) + '%');
          else if (data.phase === 'splitModel') showRefine('model', v);
          else if (data.phase === 'split') showRefine('split', v);
          else if (data.phase === 'listen') showRefine('listen', v);
        } else if (data.type === 'result') {
          shown = true;
          resolve(data);
        } else if (data.type === 'chords') {
          showChords(data.chords);
          paint(true);
        } else if (data.type === 'chordsFailed') {
          console.error('hop-am:', data.message);
        } else if (data.type === 'sound') {
          player.add(data.blocks);
        } else if (data.type === 'soundDone') {
          player.finish();
          partsReady(player);
        } else if (data.type === 'done') {
          finish();
        } else if (data.type === 'refined') {
          finish();
          refine(data.result);
        } else if (data.type === 'splitFailed' || data.type === 'error') crash(data.message);
      };
      w.postMessage({ type: 'analyze', left, right, sampleRate: rate }, right ? [left.buffer, right.buffer] : [left.buffer]);
    });
  }

  // Dải báo tiến độ tách bài, nằm trên kết quả tạm
  const REFINE = {
    model: ['Đang tải mô hình tách bài (39 MB). Bạn xem kết quả tạm bên dưới trong lúc chờ.', 0, 0.15],
    split: ['Đang tách bài thành trống, bass, giọng hát và phần còn lại…', 0.15, 0.75],
    listen: ['Đang nghe lại từng phần…', 0.9, 0.1]
  };

  function showRefine(phase, value) {
    $('refine').hidden = !phase || phase === 'done';
    if (!phase) return;
    setBadge(...(phase === 'done' ? ['Đã tách xong', 'good'] : REFINE[phase] ? ['Kết quả tạm', 'warn'] : ['Nghe nhanh', '']));
    const busy = REFINE[phase], text = busy ? busy[0] : MSG[phase === 'done' ? 'refined' : phase === 'long' ? 'tooLong' : 'refineFailed'];
    if ($('refineText').textContent !== text) $('refineText').textContent = text;
    $('refineBar').hidden = !busy;
    $('refinePct').textContent = '';
    if (!busy) return;
    const at = busy[1] + busy[2] * value;
    $('refinePct').textContent = Math.round(at * 100) + '%';
    $('refineBar').setAttribute('aria-valuenow', Math.round(at * 100));
    $('refineBar').firstElementChild.style.transform = 'scaleX(' + at.toFixed(3) + ')';
  }

  // Thay kết quả tạm mà không ngắt bài đang phát và không kéo trang đi chỗ khác
  function refine(result) {
    showResult(result, true);
    showRefine('done');
    $('status').textContent = MSG.refined;
  }

  async function openFile(file) {
    const id = stopEverything();
    $('error').hidden = true;
    fileName = file.name || 'Bài nhạc';
    lastFile = file;
    setState('busy');
    setTitle(fileName);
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

      const sound = await decodeFile(file, guess);
      if (id !== run) return;
      const { left, right, rate } = sound;
      if (!left.length) fail('empty');
      if (left.length < rate) fail('short');
      if (left.length > (MAX_SECONDS + 1) * rate) fail('long');
      if (isSilent(left) && (!right || isSilent(right))) fail('silent');

      showProgress('Đang tải mô hình…', 0.1);
      const { result, more } = await analyze(sound, id);
      if (id !== run) return;
      showResult(result);
      if (more) showRefine('model', 0);
      else showRefine(result.duration > SPLIT_SECONDS ? 'long' : 'failed');
    } catch (e) {
      if (id !== run) return;
      if (!(e instanceof UserError)) console.error(e);
      goStart(e instanceof UserError ? e.message : MSG.crash);
    }
  }

  /* ---------- Các ô nhạc cụ ---------- */

  function makeSpot(id, tag, jumps) {
    const info = INSTRUMENTS[id];
    const el = document.createElement(tag);
    el.className = 'spot';
    el.dataset.id = id;
    // Chuỗi HTML này chỉ gồm nội dung viết sẵn trong instruments.js
    el.innerHTML = '<span class="art">' + info.svg + '</span><span class="label">' + info.name +
      (info.note ? '<small>' + info.note + '</small>' : '') + (jumps ? '<span class="sr">. Nhảy tới đoạn kế tiếp</span>' : '') +
      '</span><span class="meter"><i></i></span>';
    return el;
  }

  /* ---------- Bảng: mỗi phần của bài là một nhóm, mỗi nhạc cụ là một dòng ---------- */

  // Thứ tự trong mảng là thứ tự các phần mà mô hình tách ra
  const PARTS = [
    { name: 'Trống', file: 'trong' },
    { name: 'Bass', file: 'bass' },
    { name: 'Phần còn lại', note: 'guitar, piano, dây, kèn…', file: 'phan con lai' },
    { name: 'Giọng hát', file: 'giong hat' }
  ];
  const ORDER = [3, 0, 1, 2];
  const partOf = (id) => ({ drums: 0, bass: 1, vocal: 3 }[id] ?? 2);
  // Khung xem của claude.ai không cho trang lưu tệp hay nghe tab khác, nên ở đó ẩn các nút này
  const boxed = /claude/i.test(location.hostname);
  let onParts = [true, true, true, true];
  let only = -1;          // đang lọc theo phần nào; -1 là xem tất cả

  let learned = [];       // nhạc cụ Việt mà người dùng đã dạy trên máy này
  const needsTeaching = (id) => !!INSTRUMENTS[id].teach && !learned.includes(id);

  function makeRow(id, live) {
    const info = INSTRUMENTS[id], row = document.createElement('li'), tag = live ? 'button' : 'div';
    row.className = live ? 'row inst' : 'row inst blank';
    row.dataset.id = id;
    // Chuỗi HTML này chỉ gồm nội dung viết sẵn trong instruments.js
    row.innerHTML = '<' + tag + ' class="name"' + (live ? ' type="button"' : '') + '><span class="pic">' + info.svg + '</span><span class="text">' + info.name + '</span>' +
      (!live && (info.note || needsTeaching(id)) ? '<small>' + (needsTeaching(id) ? 'cần dạy trước' : info.note) + '</small>' : '') + (live ? '<span class="sr">. Nhảy tới đoạn kế tiếp</span>' : '') + '</' + tag + '>' +
      (live ? '<span class="slot"></span><span class="state"><i class="dot"></i><span>Nghỉ</span></span><span class="share"></span><div class="strip"><canvas aria-hidden="true"></canvas></div>'
        : '<span></span><span></span><div class="strip"></div>');
    return row;
  }

  const say = (button, text) => { button.title = text; button.setAttribute('aria-label', text); };
  const icon = (paths) => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';
  const ICONS = {
    toggle: icon('<path d="M4 9.5H7.5L12 5.5V18.5L7.5 14.5H4Z"/><path class="yes" d="M15.5 9Q17.5 12 15.5 15M18.5 6.5Q22 12 18.5 17.5"/><path class="no" d="M16 9.5L21 14.5M21 9.5L16 14.5"/>'),
    solo: icon('<path d="M4 16V12.5A8 8 0 0 1 20 12.5V16"/><rect x="3.5" y="14" width="4" height="6" rx="1.5"/><rect x="16.5" y="14" width="4" height="6" rx="1.5"/>'),
    save: icon('<path d="M12 4.5V15M7.5 11L12 15.5L16.5 11M5 19.5H19"/>')
  };

  const groups = PARTS.map((part, i) => {
    const el = document.createElement('section');
    el.className = 'group';
    el.innerHTML = '<div class="row part"><h3 class="name"><i class="dot p' + i + '"></i><span class="text"></span></h3><div class="slot"></div><span class="none">Không nghe thấy</span></div><ul></ul>';
    el.querySelector('.text').textContent = part.name;
    const controls = document.createElement('div');
    controls.className = 'controls';
    controls.innerHTML = Object.keys(ICONS).map((k) => '<button type="button" class="icon ' + k + '">' + ICONS[k] + '</button>').join('');
    const [toggle, solo, save] = controls.children;
    toggle.addEventListener('click', () => mix(onParts.map((v, k) => (k === i ? !v : v))));
    solo.addEventListener('click', () => mix(isSolo(i) ? [true, true, true, true] : onParts.map((v, k) => k === i)));
    save.addEventListener('click', () => savePart(i));
    say(save, 'Tải về ' + part.name.toLowerCase());
    save.hidden = boxed;
    return { el, head: el.firstElementChild, list: el.lastElementChild, controls, toggle, solo, count: 0 };
  });
  $('rows').replaceChildren(...ORDER.map((i) => groups[i].el));

  const filters = [-1, ...ORDER].map((i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'item';
    b.innerHTML = (i < 0 ? '' : '<i class="dot p' + i + '"></i>') + '<span class="text"></span><span class="n"></span>';
    b.querySelector('.text').textContent = i < 0 ? 'Tất cả' : PARTS[i].name;
    b.addEventListener('click', () => {
      only = i;
      drawGroups();
      if (view !== 'lanes' && view !== 'tiles') setView('lanes');
      else drawTimeline();
    });
    return { i, b };
  });
  $('filter').append(...filters.map((f) => f.b));

  /* Trống, bass và giọng hát chỉ có một nhạc cụ, nên nút của phần nằm luôn trên dòng nhạc cụ đó.
   * Phần không nghe ra nhạc cụ nào vẫn hiện khi đã tách xong, vì vẫn tắt bật được. */
  function drawGroups() {
    groups.forEach((g, i) => {
      g.el.hidden = (only >= 0 && only !== i) || (!g.count && !stems);
      const single = i !== 2 && g.count > 0;
      g.head.hidden = single;
      g.head.lastElementChild.hidden = g.count > 0;
      const slot = (single ? g.list : g.head).querySelector('.slot');
      if (stems && slot) slot.replaceChildren(g.controls); else g.controls.remove();
    });
    for (const { i, b } of filters) {
      b.setAttribute('aria-pressed', i === only);
      b.querySelector('.n').textContent = i < 0 ? groups.reduce((s, g) => s + g.count, 0) : groups[i].count;
    }
    for (const spot of $('stage').children) spot.hidden = only >= 0 && partOf(spot.dataset.id) !== only;
  }

  function fillGroups(entries) {
    groups.forEach((g, i) => {
      const mine = entries.filter((x) => partOf(x.id) === i);
      g.count = mine.length;
      g.list.replaceChildren(...mine.map((x) => x.row));
    });
    drawGroups();
  }

  // Khi chưa có bài: bảng vẫn liệt kê đủ các nhạc cụ trang này nghe được
  function showBlank() {
    only = -1;
    const all = Object.keys(INSTRUMENTS);
    $('stage').replaceChildren(...all.map((id) => makeSpot(id, 'div', false)));
    fillGroups(all.map((id) => ({ id, row: makeRow(id, false) })));
  }

  /* ---------- Kết quả ---------- */

  const time = (s) => {
    s = Math.max(0, Math.floor(s + 1e-6));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const percent = (share) => (share > 0 && share < 0.01 ? 'dưới 1%' : Math.round(share * 100) + '%');

  function showResult(result, keep) {
    const list = result.instruments.filter((x) => INSTRUMENTS[x.id]).map((data) => {
      const info = INSTRUMENTS[data.id];
      const spot = makeSpot(data.id, 'button', true);
      spot.type = 'button';
      const row = makeRow(data.id, true);
      row.querySelector('.share').textContent = percent(data.share);
      const item = { id: data.id, info, data, spot, row, pic: row.querySelector('.pic'), chip: row.querySelector('.state > span'), canvas: row.querySelector('canvas'), shown: 0, set: -1, lit: false };
      for (const b of [spot, row.querySelector('button')]) b.addEventListener('click', () => jumpToNext(item));
      return item;
    });
    song = { result, list, nowText: null, nowAt: -1e9, file: fileName };

    $('stage').replaceChildren(...list.map((x) => x.spot));
    if (!keep) only = -1;
    fillGroups(list);
    $('factLength').textContent = time(result.duration);
    $('factCount').textContent = list.length;
    $('empty').hidden = list.length > 0;
    $('unsure').hidden = !(result.unsure && list.length);
    $('now').hidden = list.length === 0;
    $('scoreHint').hidden = list.length === 0;
    $('playError').hidden = true;
    $('seek').max = result.duration;
    $('dur').textContent = time(result.duration);
    if (!keep) { chords = null; chordView.clear(); setState('result'); setBadge(''); setView(view === 'tiles' ? 'tiles' : 'lanes'); }
    drawTimeline();
    paint(true);
    $('status').textContent = list.length ? 'Đã nghe xong, nhận ra ' + list.length + ' nhạc cụ.' : 'Đã nghe xong, không nhận ra nhạc cụ nào đủ rõ.';
    if (keep) return;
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
    const t = clamp(media.currentTime || 0, 0, duration);
    chordView.tick(t);
    if (chords) writeChord(t);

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
        item.pic.style.setProperty('--l', value);
      }
      if (item.on !== item.lit) {
        item.lit = item.on;
        item.spot.classList.toggle('on', item.on);
        item.row.classList.toggle('on', item.on);
        item.chip.textContent = item.on ? 'Đang chơi' : 'Nghỉ';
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
    const label = media.paused ? 'Tại ' + time(t) + ':' : 'Đang chơi:';
    const text = label + names;
    if (text === song.nowText) return;
    song.nowText = text;
    $('nowLabel').textContent = label;
    $('nowNames').textContent = names || 'chưa có nhạc cụ nào';
  }

  function loop() {
    if (!song || media.paused) return;
    paint(false);
    requestAnimationFrame(loop);
  }

  /* ---------- Phát và tua ---------- */

  function togglePlay() {
    if (!song) return;
    if (!media.paused) { media.pause(); return; }
    $('playError').hidden = true;
    const p = media.play();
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
    media.currentTime = clamp(t, 0, song.result.duration);
    paint(true);
  }

  function jumpToNext(item) {
    const starts = item.data.segments.map((s) => s[0]);
    if (!starts.length) return;
    const t = media.currentTime || 0;
    const next = starts.find((s) => s > t + 0.3);
    seekTo(next === undefined ? starts[0] : next);
  }

  // Thẻ audio và bộ phát từng phần báo cùng một kiểu sự kiện; chỉ nghe bên nào đang phát
  function follow(source) {
    const mine = (fn) => () => { if (media === source) fn(); };
    const stopped = mine(() => {
      $('play').classList.remove('on');
      $('play').setAttribute('aria-label', 'Phát');
      paint(true);
    });
    source.addEventListener('play', mine(() => {
      $('play').classList.add('on');
      $('play').setAttribute('aria-label', 'Tạm dừng');
      lastFrame = performance.now();
      requestAnimationFrame(loop);
    }));
    source.addEventListener('pause', stopped);
    source.addEventListener('ended', stopped);
    source.addEventListener('seeked', mine(() => paint(true)));
    source.addEventListener('error', mine(() => { if (song && fileUrl) showPlayError(); }));
  }
  follow(audio);

  /* ---------- Nghe và tải từng phần ---------- */

  $('liveLink').hidden = boxed;
  $('allParts').addEventListener('click', () => mix([true, true, true, true]));
  $('karaoke').addEventListener('click', () => mix([true, true, true, false]));

  const isSolo = (i) => onParts.every((v, k) => v === (k === i));

  function drawParts() {
    groups.forEach(({ el, toggle, solo }, i) => {
      el.classList.toggle('off', !onParts[i]);
      const name = PARTS[i].name.toLowerCase();
      toggle.setAttribute('aria-pressed', onParts[i]);
      say(toggle, (onParts[i] ? 'Tắt ' : 'Bật ') + name);
      say(solo, isSolo(i) ? 'Nghe lại tất cả' : 'Chỉ nghe ' + name);
      solo.setAttribute('aria-pressed', isSolo(i));
    });
    $('allParts').disabled = onParts.every(Boolean);
  }

  // Lần đầu tắt một phần thì chuyển từ tệp gốc sang bộ phát từng phần, đúng chỗ đang nghe
  function mix(next) {
    if (!stems) return;
    onParts = next;
    onParts.forEach((v, i) => stems.setGain(i, v ? 1 : 0));
    drawParts();
    if (media === stems) return;
    const t = audio.currentTime || 0, playing = !audio.paused;
    media = stems;
    audio.pause();
    stems.volume = audio.volume;
    stems.currentTime = t;
    if (playing) stems.play().catch(showPlayError);
  }

  function savePart(i) {
    if (!stems) return;
    const base = (song.file || 'bai nhac').replace(/\.[^.]{1,5}$/, ''), url = URL.createObjectURL(stems.wav(i));
    const a = document.createElement('a');
    a.href = url;
    a.download = base + ' - ' + PARTS[i].file + '.wav';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function partsReady(player) {
    stems = player;
    follow(stems);
    onParts = [true, true, true, true];
    drawParts();
    $('partSize').textContent = Math.max(1, Math.round(player.data[0].size / 1e6)) + ' MB';
    $('parts').hidden = false;
    $('partsHere').hidden = !boxed;
    $('partHint').hidden = false;
    $('partsSave').hidden = boxed;
    drawGroups();
    drawTimeline();
  }

  /* ---------- Hợp âm ---------- */

  const chordView = HopAmView.mount($('hopam'), { onSeek: seekTo });
  const nice = (s) => s.replace('#', '♯').replace(/^([A-G])b/, '$1♭');
  let chords = null, chordAt = 0;

  function showChords(found) {
    chordView.show(found);
    $('chordTab').disabled = false;
    const real = found.chords.some((c) => c.label);
    chords = real ? found.chords : null;
    chordAt = 0;
    $('chordNow').hidden = $('keyFact').hidden = !real;
    if (real) $('factKey').textContent = found.key.vi;
    $('bpmFact').hidden = !(real && found.bpm);
    if (found.bpm) $('factBpm').textContent = (found.steady ? '' : 'khoảng ') + Math.round(found.bpm);
  }

  function writeChord(t) {
    if (chords[chordAt].start > t) chordAt = 0;
    while (chordAt + 1 < chords.length && chords[chordAt + 1].start <= t) chordAt++;
    const c = chords[chordAt], text = c.label ? nice(c.simple) : '–';
    if ($('chordName').textContent !== text) $('chordName').textContent = text;
  }

  $('play').addEventListener('click', togglePlay);
  $('seek').addEventListener('input', () => seekTo(+$('seek').value));
  $('volume').addEventListener('input', () => { audio.volume = +$('volume').value; if (stems) stems.volume = audio.volume; });

  // Bấm bằng chuột xong thì trả phím cách lại cho nút phát
  document.addEventListener('click', (e) => {
    const b = song && e.detail && e.target.closest && e.target.closest('.app button');
    if (b) b.blur();
  });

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
    seekTo((media.currentTime || 0) + step);
  });

  /* ---------- Dòng thời gian ---------- */

  // Mỗi đoạn chơi là một thanh nhạt, bên trong là độ mạnh của tiếng
  function drawStrip(canvas, values, color, segments, barColor) {
    const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
    const g = canvas.getContext && canvas.getContext('2d');
    if (!g || !w || !h) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = canvas.width = Math.round(w * dpr), H = canvas.height = Math.round(h * dpr);
    const tall = Math.min(H, 22 * dpr), duration = song.result.duration;
    g.clearRect(0, 0, W, H);
    if (segments) {
      g.fillStyle = barColor;
      for (const [a, b] of segments) {
        const x = a / duration * W, wide = Math.max(2 * dpr, (b - a) / duration * W);
        g.beginPath();
        if (g.roundRect) g.roundRect(x, (H - tall) / 2, wide, tall, Math.min(3 * dpr, wide / 2));
        else g.rect(x, (H - tall) / 2, wide, tall);
        g.fill();
      }
    }
    g.fillStyle = color;
    const n = values.length;
    for (let x = 0; x < W; x++) {
      const a = Math.floor(x / W * n), b = Math.max(a + 1, Math.floor((x + 1) / W * n));
      let top = 0;
      for (let i = a; i < b && i < n; i++) if (values[i] > top) top = values[i];
      if (top <= 0.02) continue;
      const bar = Math.max(2 * dpr, Math.min(1, top) * (tall - 6 * dpr));
      g.fillRect(x, (H - bar) / 2, 1, bar);
    }
  }

  function drawTimeline() {
    if (!song || view !== 'lanes') return;
    const { duration, envelope } = song.result;
    const css = getComputedStyle(document.documentElement), color = (name) => css.getPropertyValue(name).trim() || '#1a4fe0';
    drawStrip(document.querySelector('[data-strip="all"] canvas'), envelope, color('--soft'));
    for (const item of song.list) {
      const part = partOf(item.id);
      drawStrip(item.canvas, item.data.level, color('--p' + part), item.data.segments, color('--b' + part));
    }

    const width = $('ticks').clientWidth || 320;
    const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const step = steps.find((s) => s / duration * width >= 58) || 600;
    $('tracks').style.setProperty('--step', (step / duration * 100).toFixed(3) + '%');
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
    const strip = e.target.closest('.strip, .ticks');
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

  const SAMPLE = 'sample/bai-mau.mp3';
  const isPage = (res) => /text\/html/.test(res.headers.get('content-type') || '');
  fetch(SAMPLE, { method: 'HEAD' })
    .then((res) => {
      sampleReady = res.ok && !isPage(res);
      document.querySelectorAll('[data-sample]').forEach((b) => { b.hidden = !sampleReady; });
      showSideSample();
      $('noSong').hidden = !$('sample').hidden || document.body.dataset.state !== 'start';
    })
    .catch(() => { /* không có bài mẫu thì nút vẫn ẩn */ });

  // Trang tập đàn có thể chưa được đưa lên; có rồi thì mới hiện đường dẫn
  fetch($('practiceLink').href, { method: 'HEAD' })
    .then((res) => { $('practiceLink').hidden = boxed || !res.ok; })
    .catch(() => {});

  const samples = document.querySelectorAll('[data-sample]');
  const playSample = async () => {
    const id = stopEverything();
    samples.forEach((b) => { b.disabled = true; });
    try {
      const res = await fetch(SAMPLE);
      if (!res.ok || isPage(res)) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      if (id === run) openFile(new File([blob], 'Bài mẫu', { type: 'audio/mpeg' }));
    } catch (e) {
      if (id === run) goStart(MSG.sample);
    } finally {
      samples.forEach((b) => { b.disabled = false; });
    }
  };
  samples.forEach((b) => b.addEventListener('click', playSample));

  /* ---------- Dạy nhạc cụ Việt ---------- */

  DayTrang.mount($('teach'), { onChange: (ids, fresh) => {
    learned = ids;
    if (document.body.dataset.state === 'start') { const v = view; showBlank(); setView(v); }
    $('again').hidden = !(fresh && song && lastFile);
  } });
  DayTrang.known().then((ids) => { learned = ids; if (document.body.dataset.state === 'start') showBlank(); }).catch(() => {});
  $('again').addEventListener('click', () => { $('again').hidden = true; if (lastFile) openFile(lastFile); });

  /* ---------- Khởi động ---------- */

  setState('start');

  if (window.ResizeObserver) {
    let queued = false;
    new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; drawTimeline(); });
    }).observe(document.querySelector('main'));
  } else {
    window.addEventListener('resize', drawTimeline);
  }
  // Đổi giao diện sáng tối thì vẽ lại dòng thời gian theo màu mới
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', drawTimeline);
  new MutationObserver(drawTimeline).observe(document.documentElement, { attributeFilter: ['data-theme'] });

  // #demo hoặc ?demo: xem thử giao diện với kết quả giả, không cần worker
  if (location.hash === '#demo' || /[?&]demo\b/.test(location.search)) {
    const s = document.createElement('script');
    s.src = 'mock.js';
    s.onload = () => {
      stopEverything();
      setTitle(MOCK.file.name);
      fileUrl = URL.createObjectURL(MOCK.file);
      audio.src = fileUrl;
      showResult(MOCK.result);
    };
    document.body.append(s);
  }
})();
