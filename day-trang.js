/* Phần "Dạy trang nhạc cụ Việt": người dùng chọn bản độc tấu của mình, trang học ngay trên máy.
 *   DayTrang.mount(khung, { onChange })   onChange(ids) sau khi học, xóa hoặc nạp
 *   DayTrang.known() -> Promise<[id]>     các nhạc cụ đã học trên máy này
 * Việc nặng nằm ở day-trang-worker.js; chỗ cất và cách học ở detectors/viet/viet.js. */
(function (root) {
  'use strict';

  const RATE = 16000, MOST = 600, FILES = 60;           // giây âm thanh và số tệp dùng tối đa mỗi lần
  const READY = { tranh: 'Có sẵn bản đầu, mới học từ một cây đàn', bau: 'Có sẵn bản đầu, học từ hai người chơi', sao: 'Có sẵn bản thử, học từ sáo trúc Trung Quốc' };
  const ORDER = ['tranh', 'bau', 'sao'];
  const say = (s) => (s >= 60 ? Math.floor(s / 60) + ' phút' + (Math.round(s % 60) ? ' ' + Math.round(s % 60) + ' giây' : '') : Math.round(s) + ' giây');
  const oops = (text) => Object.assign(new Error(text), { plain: true });

  function decode(buffer) {
    const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext, ctx = new Offline(1, 1, RATE);
    return new Promise((ok, no) => { const p = ctx.decodeAudioData(buffer, ok, no); if (p && p.then) p.then(ok, no); }).then((b) => {
      if (b.sampleRate !== RATE) throw new Error('rate');
      const out = Float32Array.from(b.getChannelData(0)), n = b.numberOfChannels;
      for (let c = 1; c < n; c++) { const d = b.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i]; }
      if (n > 1) for (let i = 0; i < out.length; i++) out[i] /= n;
      return out;
    });
  }

  /* Đọc các tệp, cắt cho vừa MOST giây và để riêng khoảng một phần năm để chấm.
   * Có từ 3 tệp thì để riêng nguyên tệp, vì đoạn cắt từ cùng một tệp nghe quá giống phần đã học. */
  async function prepare(files, onFile) {
    let list = [...files];
    if (list.length > FILES) list = Array.from({ length: FILES }, (_, i) => files[Math.floor(i * files.length / FILES)]);
    const room = Math.max(20, MOST / list.length), clips = [], bad = [];
    let seconds = 0, used = 0;
    for (const [i, f] of list.entries()) {
      onFile(i / list.length);
      let pcm;
      try { pcm = await decode(await f.arrayBuffer()); } catch (e) { bad.push(f.name); continue; }
      if (pcm.length < RATE || seconds >= MOST) continue;
      const most = Math.round(Math.min(room, MOST - seconds) * RATE);
      if (pcm.length > most) { const a = Math.floor((pcm.length - most) / 10); pcm = pcm.slice(a, a + most); }
      seconds += pcm.length / RATE; used++;
      clips.push(pcm);
    }
    if (!clips.length) throw oops(bad.length ? 'Trình duyệt không đọc được tệp nào trong số này. Bạn thử đổi sang mp3 hoặc wav nhé.' : 'Các tệp này ngắn hơn 1 giây nên chưa học được.');
    if (seconds < 20) throw oops('Mới có ' + say(seconds) + ' nhạc, chưa đủ để học. Bạn chọn ít nhất 20 giây, tốt nhất là khoảng 2 phút trở lên.');
    const out = clips.length >= 3 ? clips.map((pcm, i) => ({ pcm, check: i % 5 === 2 }))
      : clips.flatMap((pcm) => { const at = Math.floor(pcm.length * 0.8); return [{ pcm: pcm.slice(0, at), check: false }, { pcm: pcm.slice(at), check: true }]; });
    return { clips: out, seconds, files: used, bad };
  }

  let back = null; // bài mẫu của trang, dùng làm nhạc đệm khi học; không tải được thì thôi
  const backing = async () => {
    if (!back) try { const r = await fetch('sample/bai-mau.mp3'); if (r.ok) back = await decode(await r.arrayBuffer()); } catch (e) { /* học không có nhạc đệm */ }
    return back;
  };

  function mount(box, { onChange } = {}) {
    // Chuỗi HTML dưới đây chỉ gồm nội dung viết sẵn
    box.innerHTML = '<div class="prose teachhead"><h2>Dạy trang nhận nhạc cụ Việt</h2>' +
      '<p>Bạn chọn vài bản <b>độc tấu</b> của một nhạc cụ, trang nghe và học ngay trên máy này. Bản thu không được gửi đi đâu, trang chỉ giữ lại các con số đã học.</p></div>' +
      '<ul class="teach"></ul><div class="teachbusy" hidden><p class="num"><span role="status"></span> <span class="soft"></span></p>' +
      '<div class="bar" role="progressbar" aria-label="Tiến độ học" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><button type="button" class="btn quiet small">Hủy</button></div>' +
      '<p class="foot strong" role="alert" hidden></p>' +
      '<div class="prose"><h3>Dạy sao cho đúng</h3><p>Mỗi tệp chỉ nên có một nhạc cụ chơi, không có giọng hát hay nhạc đệm. Khoảng 2 phút là đủ để bắt đầu. Vài bản khác người chơi, khác cây đàn thì tốt hơn một bản dài.</p>' +
      '<p>Tiếng đàn hòa trong bài nhiều nhạc cụ khó nhận hơn nhiều so với độc tấu. Sau khi bạn dạy thêm sáo trúc, trang dễ gọi cả sáo Tây là sáo trúc hơn.</p>' +
      '<p>Những gì đã học chỉ có trong trình duyệt này. Bạn lưu thành tệp để mở ở máy khác; trong tệp chỉ có số, không có âm thanh.</p>' +
      '<div class="actions"><button type="button" class="btn quiet small" data-do="save">Lưu phần đã học</button><button type="button" class="btn quiet small" data-do="load">Mở phần đã lưu</button></div></div>' +
      '<input type="file" multiple hidden accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac" aria-label="Bản thu độc tấu"><input type="file" hidden accept=".json,application/json" aria-label="Phần đã học">';
    const rows = box.querySelector('ul'), busy = box.querySelector('.teachbusy'), [busyText, busyPct] = busy.querySelectorAll('span'), bar = busy.querySelector('.bar');
    const note = box.querySelector('.foot'), [pickAudio, pickJson] = box.querySelectorAll('input'), save = box.querySelector('[data-do=save]');
    let mine = {}, worker = null, turn = 0, target = null;

    const tell = (text, bad) => { note.textContent = text || ''; note.hidden = !text; note.classList.toggle('error', !!bad); };
    const progress = (text, v) => {
      busy.hidden = text === null;
      box.querySelectorAll('.teach button, .actions button').forEach((b) => { b.disabled = text !== null; });
      save.disabled = text !== null || !Object.keys(mine).length;
      if (text === null) return;
      if (busyText.textContent !== text) busyText.textContent = text;
      busyPct.textContent = Math.round(v * 100) + '%';
      bar.setAttribute('aria-valuenow', Math.round(v * 100));
      bar.firstElementChild.style.transform = 'scaleX(' + v.toFixed(3) + ')';
    };

    const status = (id) => {
      const v = mine[id];
      if (!v) return READY[id] || 'Chưa biết, cần bạn dạy';
      return 'Đã học ' + say(v.seconds) + ' từ ' + v.files + ' tệp' + (v.found === null ? '' : v.found >= 0.45 ? ', nghe ra tốt phần để dành' : v.found >= 0.2 ? ', nghe ra được một phần, nên dạy thêm bản khác' : ', còn yếu, nên dạy thêm bản khác');
    };

    async function draw() {
      mine = Object.fromEntries((await root.Viet.list()).map((v) => [v.id, v]));
      rows.replaceChildren(...ORDER.map((id) => {
        const li = document.createElement('li'), info = root.INSTRUMENTS[id];
        li.innerHTML = '<span class="pic">' + info.svg + '</span><span class="what"><b></b><span class="soft"></span></span><span class="do"><button type="button" class="btn small"></button><button type="button" class="btn quiet small">Quên</button></span>';
        li.querySelector('b').textContent = info.name;
        li.querySelector('.what .soft').textContent = status(id);
        const [teach, forget] = li.querySelectorAll('button');
        teach.textContent = mine[id] ? 'Dạy thêm' : 'Chọn bản thu';
        teach.setAttribute('aria-label', teach.textContent + ' cho ' + info.name.toLowerCase());
        forget.hidden = !mine[id];
        forget.setAttribute('aria-label', 'Quên những gì đã học về ' + info.name.toLowerCase());
        teach.addEventListener('click', () => { target = id; pickAudio.click(); });
        forget.addEventListener('click', async () => {
          if (!root.confirm('Quên những gì trang đã học về ' + info.name.toLowerCase() + '? Muốn có lại thì bạn phải dạy lại.')) return;
          await root.Viet.forget(id); await draw(); tell('');
          if (onChange) onChange(Object.keys(mine));
        });
        return li;
      }));
      progress(null);
    }

    function stop() { turn++; if (worker) { worker.terminate(); worker = null; } }

    async function teach(id, files) {
      stop();
      const my = turn, name = root.INSTRUMENTS[id].name.toLowerCase();
      tell('');
      try {
        progress('Đang đọc tệp…', 0);
        const { clips, seconds, files: used, bad } = await prepare(files, (v) => { if (my === turn) progress('Đang đọc tệp…', v * 0.2); });
        const under = await backing();
        if (my !== turn) return;
        const item = await new Promise((ok, no) => {
          const w = worker = new Worker('day-trang-worker.js?v=9');
          w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); no(new Error(e.message)); };
          w.onmessage = ({ data }) => {
            if (data.type === 'progress') progress(data.value < 0.9 ? 'Đang nghe ' + name + '…' : 'Đang học…', 0.2 + 0.8 * data.value);
            else if (data.type === 'done') ok(data.item);
            else no(/ít tiếng/.test(data.message) ? oops('Các bản này gần như không có tiếng, nên chưa học được.') : new Error(data.message));
          };
          w.postMessage({ type: 'learn', id, clips, back: under, seconds, files: used, keep: !!mine[id] }, clips.map((c) => c.pcm.buffer));
        });
        if (my !== turn) return;
        stop();
        await draw();
        tell('Đã học xong ' + name + '. ' + (item.found === null || item.found >= 0.2 ? 'Bạn mở một bài có ' + name + ' để thử.' : 'Trang chỉ nghe ra ' + Math.round(item.found * 100) + '% phần để dành, nên bạn dạy thêm bản khác nhé.') + (bad.length ? ' Bỏ qua ' + bad.length + ' tệp không đọc được.' : ''));
        if (onChange) onChange(Object.keys(mine), id);
      } catch (e) {
        if (my !== turn) return;
        stop(); progress(null);
        if (!e.plain) console.error(e);
        tell(e.plain ? e.message : 'Phần học bị lỗi giữa chừng. Bạn thử lại, hoặc chọn ít tệp hơn.', true);
      }
    }

    busy.querySelector('button').addEventListener('click', () => { stop(); progress(null); tell('Đã hủy, trang chưa học thêm gì.'); });
    pickAudio.addEventListener('change', () => { const files = [...pickAudio.files]; pickAudio.value = ''; if (files.length && target) teach(target, files); });
    save.addEventListener('click', async () => {
      const url = URL.createObjectURL(new Blob([await root.Viet.pack()], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = 'nhac-cu-viet-da-hoc.json';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    box.querySelector('[data-do=load]').addEventListener('click', () => pickJson.click());
    pickJson.addEventListener('change', async () => {
      const f = pickJson.files[0]; pickJson.value = '';
      if (!f) return;
      try {
        const ids = await root.Viet.unpack(await f.text());
        await draw();
        tell('Đã mở phần đã học: ' + ids.map((id) => root.INSTRUMENTS[id].name.toLowerCase()).join(', ') + '.');
        if (onChange) onChange(Object.keys(mine));
      } catch (e) { tell('Tệp này không phải phần đã học của trang, hoặc thuộc bản khác.', true); }
    });

    root.Viet.load().then(draw).catch((e) => { console.error(e); tell('Không tải được phần nhạc cụ Việt. Bạn kiểm tra mạng rồi tải lại trang.', true); });
    return { teach, stop, busy: () => !!worker };
  }

  root.DayTrang = { mount, known: () => root.Viet.list().then((l) => l.map((v) => v.id)) };
})(typeof self !== 'undefined' ? self : globalThis);
