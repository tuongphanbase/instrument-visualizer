/* Nghe tiếng của một tab đang phát nhạc và báo nhạc cụ nào đang chơi, ngay lúc đó.
 * Trang không tải nhạc về: người dùng tự bấm chia sẻ tiếng của tab trong hộp thoại của trình duyệt.
 * Cách gọi, dạng dữ liệu và giới hạn: xem README của phần này. */
(function () {
  'use strict';

  const RATE = 16000;
  const MESSAGES = {
    badLink: 'Đây không phải link nhạc. Bạn dán link YouTube, ví dụ https://www.youtube.com/watch?v=… nhé.',
    insecure: 'Trình duyệt chỉ cho nghe tab khi trang mở qua https. Bạn mở lại trang bằng địa chỉ https nhé.',
    phone: 'Điện thoại và máy tính bảng không cho trang web nghe tiếng của tab khác. Bạn mở trang này bằng Chrome hoặc Edge trên máy tính nhé.',
    browser: 'Trình duyệt này không chia sẻ được tiếng của tab. Bạn mở trang bằng Chrome hoặc Edge trên máy tính nhé.',
    framed: 'Trang đang nằm trong một trang khác nên không xin nghe tab được. Bạn mở trang ở một tab riêng nhé.',
    declined: 'Bạn chưa cho phép chia sẻ nên trang chưa nghe được gì. Bấm nghe lần nữa rồi chọn Chia sẻ trong hộp thoại nhé.',
    system: 'Máy đang chặn trình duyệt chia sẻ. Trên máy Mac, bạn cho phép trình duyệt trong Cài đặt hệ thống, mục Ghi màn hình, rồi thử lại.',
    noAudio: 'Tab đã được chia sẻ nhưng không kèm tiếng. Bấm nghe lần nữa và bật công tắc chia sẻ âm thanh của tab trong hộp thoại nhé.',
    notTab: 'Bạn vừa chọn cả cửa sổ hoặc cả màn hình nên không có tiếng. Bấm nghe lần nữa, chọn mục Tab rồi bật chia sẻ âm thanh nhé.',
    capture: 'Trình duyệt không bắt đầu chia sẻ được. Bạn đóng các lần chia sẻ khác rồi thử lại nhé.',
    model: 'Phần nhận nhạc cụ bị lỗi. Bạn kiểm tra mạng, tải lại trang rồi thử lại nhé.',
    noEmbed: 'Video này không cho phát ngay trong trang. Bạn mở nó ở cửa sổ riêng rồi chia sẻ tiếng của cửa sổ đó nhé.',
    noPlayer: 'Không mở được trình phát YouTube trong trang. Bạn mở video ở cửa sổ riêng rồi chia sẻ tiếng của cửa sổ đó nhé.',
    gone: 'Video này đã bị xóa, để riêng tư, hoặc link bị thiếu. Bạn thử link khác nhé.',
  };

  /* ---------- Trình duyệt có làm được không ---------- */

  function support() {
    const no = (code) => ({ ok: false, code, message: MESSAGES[code] });
    const ua = navigator.userAgent || '', data = navigator.userAgentData;
    if (data ? data.mobile : /Android|iPhone|iPad|Mobile/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return no('phone');
    if (!self.isSecureContext) return no('insecure');
    // Firefox và Safari có chia sẻ màn hình nhưng không kèm tiếng của tab
    const chromium = data && data.brands ? data.brands.some((b) => b.brand === 'Chromium') : /Chrome\/\d+/.test(ua);
    if (!chromium || !navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia || !self.AudioWorkletNode) return no('browser');
    const policy = document.permissionsPolicy || document.featurePolicy;
    if (policy && policy.allowsFeature && !policy.allowsFeature('display-capture')) return no('framed');
    return { ok: true };
  }

  /* ---------- Đọc link ---------- */

  function seconds(text) {
    if (!text) return 0;
    if (/^\d+s?$/.test(text)) return parseInt(text, 10);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }

  // -> { kind: 'youtube' | 'spotify' | 'other', url, id?, list?, start? } hoặc null
  function parseLink(text) {
    let u;
    text = String(text || '').trim();
    try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : 'https://' + text); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !/\.[a-z]{2,}$/i.test(u.hostname) || u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
    if (host === 'open.spotify.com') return { kind: 'spotify', url: u.href };
    if (!['youtube.com', 'music.youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return { kind: 'other', url: u.href };
    const path = u.pathname.split('/').filter(Boolean);
    const id = host === 'youtu.be' ? path[0] : ['shorts', 'embed', 'live', 'v'].includes(path[0]) ? path[1] : u.searchParams.get('v');
    const list = u.searchParams.get('list');
    const good = /^[\w-]{11}$/.test(id || ''), goodList = /^[\w-]{10,}$/.test(list || '');
    if (!good && !goodList) return null;
    const start = seconds(u.searchParams.get('t') || u.searchParams.get('start'));
    const url = 'https://www.youtube.com/' + (good ? 'watch?v=' + id + (start ? '&t=' + start + 's' : '') : 'playlist?list=' + list);
    return { kind: 'youtube', url, id: good ? id : null, list: goodList ? list : null, start };
  }

  /* ---------- Trình phát YouTube (bộ nhúng chính thức, chỉ tải khi có link) ---------- */

  let api = null;
  function youtubeApi() {
    if (!api) {
      api = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 10000);
        const old = self.onYouTubeIframeAPIReady;
        self.onYouTubeIframeAPIReady = () => { clearTimeout(timer); if (old) old(); resolve(self.YT); };
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.onerror = () => { clearTimeout(timer); reject(new Error('blocked')); };
        document.head.append(tag);
      });
      api.catch(() => { api = null; });
    }
    return api;
  }

  /* ---------- Một phiên nghe ---------- */

  function create(options) {
    const base = options.base || '';
    const tell = (name, ...args) => { if (options[name]) options[name](...args); };
    let worker = null, player = null, link = null, mode = null, state = 'idle', live = null, turn = 0, modelReady = false;

    const setState = (next) => { if (next !== state) { state = next; tell('onState', next); } };
    const fail = (code) => { tell('onError', { code, message: MESSAGES[code] }); return false; };

    function getWorker() {
      if (worker) return worker;
      worker = new Worker(base + 'nghe-tab-worker.js?v=8');
      worker.onerror = (e) => { if (e.preventDefault) e.preventDefault(); broken(e.message); };
      worker.onmessage = ({ data }) => {
        if (data.type === 'frame') { if (live) tell('onFrame', data); }
        else if (data.type === 'progress') tell('onProgress', data.value);
        else if (data.type === 'ready') { modelReady = true; tell('onProgress', 1); }
        else if (data.type === 'silent') { if (live && !paused()) tell('onSilent', true); }
        else if (data.type === 'sound') tell('onSilent', false);
        else if (data.type === 'result') tell('onResult', data.result);
        else if (data.type === 'error') broken(data.message);
      };
      worker.postMessage({ type: 'load' });
      return worker;
    }

    function broken(detail) {
      console.error('nghe-tab:', detail);
      release();
      if (worker) { worker.terminate(); worker = null; modelReady = false; }
      setState(link ? 'opened' : 'idle');
      fail('model');
    }

    const paused = () => { try { return !!player && player.getPlayerState && player.getPlayerState() !== 1; } catch (e) { return false; } };

    /* Đưa link vào. holder là phần tử để đặt trình phát. Trả về 'embed', 'window' hoặc null nếu link sai. */
    function open(text, holder) {
      const next = parseLink(text);
      if (!next) { fail('badLink'); return null; }
      close();
      link = next;
      if (support().ok) getWorker(); // tải mô hình trong lúc người dùng xem trình phát
      mode = link.kind === 'youtube' ? 'embed' : 'window';
      setState('opened');
      if (mode === 'embed') embed(holder);
      return mode;
    }

    async function embed(holder) {
      const mine = ++turn, spot = document.createElement('div');
      holder.replaceChildren(spot);
      const giveUp = (code) => {
        if (mine !== turn) return;
        dropPlayer();
        holder.replaceChildren();
        if (code !== 'gone') mode = 'window';
        stop();
        fail(code);
        tell('onMode', mode);
      };
      let YT;
      try { YT = await youtubeApi(); } catch (e) { giveUp('noPlayer'); return; }
      if (mine !== turn) return;
      const vars = { playsinline: 1, rel: 0, origin: location.origin };
      if (link.start) vars.start = link.start;
      if (link.list) { vars.listType = 'playlist'; vars.list = link.list; }
      player = new YT.Player(spot, {
        host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%', videoId: link.id || undefined, playerVars: vars,
        events: {
          onReady: () => { if (mine === turn && live) play(); },
          onError: ({ data }) => giveUp(data === 2 || data === 100 ? 'gone' : 'noEmbed'), // 101, 150: chủ video cấm nhúng; 153: thiếu referrer
        },
      });
    }

    const play = () => { try { if (player && player.playVideo) player.playVideo(); } catch (e) { /* người dùng tự bấm phát */ } };
    function dropPlayer() {
      try { if (player && player.destroy) player.destroy(); } catch (e) { /* trình phát chưa kịp dựng xong */ }
      player = null;
    }

    /* Mở nhạc ở cửa sổ riêng. Phải gọi thẳng trong lúc xử lý cú bấm chuột. */
    function openWindow() {
      if (!link) return;
      mode = 'window';
      window.open(link.url, '_blank', 'popup,noopener,width=560,height=640');
    }

    /* Xin nghe tab rồi bắt đầu. Phải gọi thẳng trong lúc xử lý cú bấm chuột, trước mọi await. */
    async function start() {
      if (live || state === 'asking') return false;
      const can = support();
      if (!can.ok) return fail(can.code);
      const mine = ++start.turn, own = mode !== 'window';
      const ask = {
        video: { frameRate: { max: 1 }, width: { max: 320 } }, // trình duyệt bắt buộc có hình, trang không dùng tới
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      };
      if (own) Object.assign(ask, { preferCurrentTab: true, selfBrowserSurface: 'include' });
      else Object.assign(ask, { selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'exclude', surfaceSwitching: 'include', systemAudio: 'exclude' });
      if (!own && self.CaptureController) { // chia sẻ xong vẫn ở lại trang này
        ask.controller = new CaptureController();
        for (const how of ['focus-capturing-application', 'no-focus-change']) {
          try { ask.controller.setFocusBehavior(how); break; } catch (e) { /* bản trình duyệt cũ hơn */ }
        }
      }
      setState('asking');
      let stream;
      try { stream = await navigator.mediaDevices.getDisplayMedia(ask); }
      catch (e) {
        if (mine !== start.turn) return false;
        setState(link ? 'opened' : 'idle');
        if (e.name === 'NotAllowedError') return fail(/system/i.test(e.message) ? 'system' : 'declined');
        console.error('nghe-tab:', e);
        return fail('capture');
      }
      const drop = () => stream.getTracks().forEach((t) => t.stop());
      if (mine !== start.turn) { drop(); return false; }
      const sound = stream.getAudioTracks()[0], picture = stream.getVideoTracks()[0];
      if (!sound) {
        const surface = picture && picture.getSettings ? picture.getSettings().displaySurface : '';
        drop();
        setState(link ? 'opened' : 'idle');
        return fail(surface && surface !== 'browser' ? 'notTab' : 'noAudio');
      }

      let ctx = null;
      try {
        ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
        await ctx.audioWorklet.addModule(base + 'nghe-tab-worklet.js');
        await ctx.resume();
        if (mine !== start.turn) { drop(); ctx.close(); return false; }
        const node = new AudioWorkletNode(ctx, 'nghe-tab', { numberOfInputs: 1, numberOfOutputs: 1 });
        const mute = ctx.createGain(), pipe = new MessageChannel();
        mute.gain.value = 0; // chỉ để dây âm thanh chạy, không phát lại tiếng lần hai
        const source = ctx.createMediaStreamSource(new MediaStream([sound]));
        source.connect(node).connect(mute).connect(ctx.destination);
        node.port.postMessage(pipe.port1, [pipe.port1]);
        live = { stream, ctx, source, node };
        getWorker().postMessage({ type: 'start', port: pipe.port2 }, [pipe.port2]);
      } catch (e) {
        console.error('nghe-tab:', e);
        drop();
        if (ctx) ctx.close().catch(() => {});
        live = null;
        setState(link ? 'opened' : 'idle');
        return fail('capture');
      }
      // Người dùng bấm "Dừng chia sẻ" của trình duyệt, hoặc đóng tab nhạc
      for (const track of stream.getTracks()) track.addEventListener('ended', () => { if (live && live.stream === stream) stop(); });
      setState('listening');
      if (own) play();
      return true;
    }
    start.turn = 0;

    function release() {
      start.turn++;
      if (!live) return false;
      live.stream.getTracks().forEach((t) => t.stop());
      live.source.disconnect();
      live.ctx.close().catch(() => {});
      live = null;
      return true;
    }

    /* Dừng nghe. Kết quả cả buổi về qua onResult. */
    function stop() {
      const was = release();
      try { if (was && player && player.pauseVideo) player.pauseVideo(); } catch (e) { /* bỏ qua */ }
      if (was && worker) worker.postMessage({ type: 'stop' });
      if (state === 'listening' || state === 'asking') setState('opened');
    }

    function close() {
      stop();
      turn++;
      dropPlayer();
      link = null;
      mode = null;
      setState('idle');
    }

    return {
      open, openWindow, start, stop, close,
      get state() { return state; }, get mode() { return mode; }, get link() { return link; }, get modelReady() { return modelReady; },
    };
  }

  self.NgheTab = { create, support, parseLink, MESSAGES };
})();
