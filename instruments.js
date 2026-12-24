/* 20 nhạc cụ vẽ bằng SVG phẳng, khung 120 x 120, chân chạm mép dưới.
   Không dùng id hay gradient bên trong để nhiều hình cùng nằm trên một trang mà không đụng nhau. */
(function () {
  'use strict';

  const svg = (body) =>
    '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' + body + '</svg>';

  // Vài phần lặp lại
  const lines = (list, stroke, width) =>
    `<g stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" fill="none">` +
    list.map(([x1, y1, x2, y2]) => `<path d="M${x1} ${y1}L${x2} ${y2}"/>`).join('') + '</g>';
  const dots = (list, r, fill) =>
    `<g fill="${fill}">` + list.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('') + '</g>';
  const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

  // Bàn phím đàn: n phím trắng, phím đen theo nhóm 2-3
  const keys = (x, y, w, h, n) => {
    const kw = w / n;
    const black = range(n - 1, (i) => i).filter((i) => i % 7 !== 2 && i % 7 !== 6);
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff8e6"/>` +
      lines(range(n - 1, (i) => [x + kw * (i + 1), y + 0.6, x + kw * (i + 1), y + h - 0.6]), '#b9a78a', 0.7) +
      '<g fill="#241719">' + black.map((i) =>
        `<rect x="${(x + kw * (i + 1) - kw * 0.3).toFixed(2)}" y="${y}" width="${(kw * 0.6).toFixed(2)}" height="${(h * 0.6).toFixed(2)}"/>`).join('') + '</g>';
  };

  window.INSTRUMENTS = {
    vocal: {
      name: 'Giọng hát', color: '#c2263a',
      svg: svg(
        // micro trên chân
        '<path d="M60 56V112" stroke="#8b929c" stroke-width="5"/><path d="M34 113H86" stroke="#4a4f59" stroke-width="8" stroke-linecap="round"/>' +
        '<path d="M36 34V40Q36 62 60 62Q84 62 84 40V34" stroke="#4a4f59" stroke-width="5" fill="none" stroke-linecap="round"/>' +
        '<rect x="44" y="6" width="32" height="48" rx="16" fill="#c4c9d1"/><path d="M44 32H76V38Q76 54 60 54Q44 54 44 38Z" fill="#5d636e"/>' +
        '<path d="M50 14H70M47 20H73M46 26H74" stroke="#7d8490" stroke-width="2.5" stroke-linecap="round"/>')
    },

    drums: {
      name: 'Trống', color: '#a8480f',
      svg: svg(
        lines([[18, 34, 18, 117], [102, 28, 102, 117], [18, 104, 9, 118], [18, 104, 27, 118], [102, 104, 93, 118], [102, 104, 111, 118]], '#cfd3d8', 2.4) +
        // chũm chọe
        '<ellipse cx="19" cy="33" rx="18" ry="4" fill="#eeb63d" transform="rotate(-9 19 33)"/>' +
        '<ellipse cx="101" cy="27" rx="18" ry="4" fill="#eeb63d" transform="rotate(10 101 27)"/>' +
        '<circle cx="19" cy="31" r="2.6" fill="#a9761a"/><circle cx="101" cy="25" r="2.6" fill="#a9761a"/>' +
        // hai trống tom
        '<g><path d="M33 44H57V64H33Z" fill="#d23b45"/><ellipse cx="45" cy="44" rx="12" ry="4.5" fill="#fff3dc"/><path d="M33 62H57" stroke="#cfd3d8" stroke-width="3"/>' +
        '<path d="M63 44H87V64H63Z" fill="#d23b45"/><ellipse cx="75" cy="44" rx="12" ry="4.5" fill="#fff3dc"/><path d="M63 62H87" stroke="#cfd3d8" stroke-width="3"/></g>' +
        // trống lẫy và trống sàn
        '<path d="M12 70H38V84H12Z" fill="#cfd3d8"/><ellipse cx="25" cy="70" rx="13" ry="4.5" fill="#fff3dc"/>' +
        '<path d="M84 72H112V104H84Z" fill="#d23b45"/><ellipse cx="98" cy="72" rx="14" ry="5" fill="#fff3dc"/><path d="M84 102H112" stroke="#cfd3d8" stroke-width="3"/>' +
        // trống cái
        '<circle cx="60" cy="89" r="29" fill="#a3232f"/><circle cx="60" cy="89" r="24.5" fill="#fff3dc"/><circle cx="60" cy="89" r="8" fill="#d23b45"/>' +
        lines([[38, 109, 32, 118], [82, 109, 88, 118]], '#cfd3d8', 3))
    },

    bass: {
      name: 'Guitar bass', color: '#1f5f8b',
      svg: svg('<g transform="translate(60 61) rotate(38) scale(0.8) translate(-60 -46)">' +
        '<path d="M57 -8H63V72H57Z" fill="#e0a868"/>' +
        lines(range(9, (i) => [57, 2 + i * 7.4, 63, 2 + i * 7.4]), '#7a4a24', 0.8) +
        '<path d="M55 -8L57 -26Q62 -30 66 -24L64 -8Z" fill="#7a4a24"/>' +
        // bốn khóa đàn to, cùng một bên
        range(4, (i) => `<path d="M57 ${-23 + i * 4.6}H50" stroke="#cfd3d8" stroke-width="1.6"/><ellipse cx="48.5" cy="${-23 + i * 4.6}" rx="3" ry="1.9" fill="#cfd3d8"/>`).join('') +
        '<path d="M56 74Q53 56 43 50Q35 50 38 64Q42 76 38 84Q30 96 38 108Q48 120 62 119Q80 118 84 104Q86 92 80 84Q76 76 82 68Q84 60 78 60Q68 62 64 74Z" fill="#2f86bd"/>' +
        '<path d="M56 76H66Q74 88 74 98Q66 106 56 102Q50 92 56 76Z" fill="#fff3dc"/>' +
        '<path d="M52 86H70V91H52Z M53 96H71V101H53Z" fill="#241719"/><path d="M52 108H69V112H52Z" fill="#cfd3d8"/>' +
        lines(range(4, (i) => [57.8 + i * 1.5, -8, 56 + i * 2.6, 110]), '#f4f4f4', 0.8) + '</g>')
    },

    elgtr: {
      name: 'Guitar điện', color: '#b8331c',
      svg: svg('<g transform="translate(60 61) rotate(-34) scale(0.84) translate(-60 -50)">' +
        '<path d="M57 0H63V66H57Z" fill="#e0a868"/>' +
        lines(range(11, (i) => [57, 5 + i * 5, 63, 5 + i * 5]), '#7a4a24', 0.8) +
        '<path d="M57 0L54 -4Q55 -18 64 -20Q70 -18 66 -12L63 0Z" fill="#e0a868"/>' +
        dots(range(6, (i) => [52.5 + i * 0.7, -2.5 - i * 2.7]), 1.4, '#cfd3d8') +
        // thân hai sừng nhọn
        '<path d="M56 68Q54 54 38 46Q34 48 36 58Q42 74 36 84Q28 98 38 109Q48 118 60 117Q80 117 86 106Q92 94 82 84Q76 76 84 62Q86 54 80 54Q68 58 64 68Z" fill="#e2392f"/>' +
        '<path d="M55 69H65Q74 80 78 92Q76 106 66 106Q58 98 46 98Q46 82 55 69Z" fill="#fff8e6"/>' +
        '<g fill="#241719"><path d="M52 75H68V79H52ZM52 84H68V88H52ZM51 93L69 91V95L51 97Z"/></g>' +
        '<path d="M52 102H68V107H52Z" fill="#cfd3d8"/><path d="M67 105L80 96" stroke="#cfd3d8" stroke-width="2" stroke-linecap="round"/>' +
        dots([[74, 101], [71, 106]], 2, '#eeb63d') +
        lines(range(6, (i) => [57.7 + i * 0.95, 0, 55 + i * 2, 103]), '#f4f4f4', 0.5) + '</g>')
    },

    acgtr: {
      name: 'Guitar thùng', color: '#96601a',
      svg: svg('<g transform="translate(60 62) rotate(24) scale(0.9) translate(-60 -52)">' +
        '<path d="M56 4H64V56H56Z" fill="#6b3a1c"/>' + lines(range(8, (i) => [56, 10 + i * 5.2, 64, 10 + i * 5.2]), '#d9b98a', 0.7) +
        '<path d="M54.5 -12H65.5L64 5H56Z" fill="#8d5226"/>' +
        dots(range(3, (i) => [52, -9 + i * 5]).concat(range(3, (i) => [68, -9 + i * 5])), 1.9, '#fff3dc') +
        '<path d="M60 50C42 44 34 58 42 72C28 80 26 98 36 108C44 117 76 117 84 108C94 98 92 80 78 72C86 58 78 44 60 50Z" fill="#8d5226"/>' +
        '<path d="M60 53C45 48 38 59 46 73C32 81 30 97 39 106C46 113 74 113 81 106C90 97 88 81 74 73C82 59 75 48 60 53Z" fill="#e9a951"/>' +
        '<circle cx="60" cy="75" r="11" fill="#8d5226"/><circle cx="60" cy="75" r="8.6" fill="#2b1713"/>' +
        '<path d="M72 78Q80 86 76 94Q68 92 68 84Z" fill="#8d3a22"/>' +
        '<path d="M46 96H74V101H46Z" fill="#6b3a1c"/>' +
        lines(range(6, (i) => [57.2 + i * 1.1, 0, 55 + i * 2, 98]), '#fff8e6', 0.6) + '</g>')
    },

    piano: {
      name: 'Piano', color: '#3a3136',
      svg: svg(
        // nắp mở
        '<path d="M22 58L38 12Q62 2 78 18Q88 28 104 30Q114 32 112 58Z" fill="#372b30"/>' +
        '<path d="M28 57L42 17Q62 8 75 22Q86 33 102 35Q107 37 106 57Z" fill="#574850"/>' +
        '<path d="M92 60L82 26" stroke="#eeb63d" stroke-width="2.4"/>' +
        // thân đàn
        '<path d="M8 58H114V76Q114 80 110 80H8Z" fill="#241719"/><path d="M22 58H112V62H22Z" fill="#eeb63d"/>' +
        '<path d="M4 66H72V82H4Z" fill="#372b30"/>' + keys(8, 69, 60, 10, 14) +
        // giá nhạc, chân, bàn đạp
        '<path d="M28 44H52L50 58H30Z" fill="#fff3dc"/>' + lines([[32, 49, 48, 49], [32, 53, 47, 53]], '#8b7a66', 1) +
        '<g fill="#372b30"><path d="M12 82H20L18 114H14ZM60 82H68L66 114H62ZM100 80H108L106 114H102Z"/></g>' +
        dots([[16, 115], [64, 115], [104, 115]], 3, '#eeb63d') +
        '<path d="M37 82H43V106H37Z" fill="#372b30"/><path d="M31 106H49V110H31Z" fill="#eeb63d"/>')
    },

    organ: {
      name: 'Organ', color: '#6c4a12',
      svg: svg(
        // ống đàn cao thấp đối xứng
        range(9, (i) => {
          const h = [44, 36, 28, 20, 8, 20, 28, 36, 44][i], x = 14 + i * 10.4;
          return `<path d="M${x} ${h}Q${x + 4.4} ${h - 5} ${x + 8.8} ${h}V68H${x}Z" fill="${i % 2 ? '#d99e2b' : '#f0be4d'}"/>` +
            `<path d="M${x + 2.4} 60Q${x + 4.4} 52 ${x + 6.4} 60Z" fill="#5d3215"/>`;
        }).join('') +
        '<path d="M8 66H112V74H8Z" fill="#b06a34"/><path d="M12 74H108V116H12Z" fill="#8d5226"/>' +
        // hai tầng phím
        '<path d="M22 76H98V86H22Z" fill="#5d3215"/>' + keys(25, 77, 70, 8, 15) +
        '<path d="M18 88H102V99H18Z" fill="#5d3215"/>' + keys(21, 89, 78, 9, 15) +
        dots([[16, 80], [104, 80], [16, 85], [104, 85]], 1.8, '#fff3dc') +
        // phím chân
        '<path d="M28 102H92V116H28Z" fill="#3b1e10"/>' + lines(range(8, (i) => [33 + i * 7.7, 105, 33 + i * 7.7, 115]), '#f0be4d', 3.4))
    },

    synth: {
      name: 'Synth', color: '#0f7474',
      svg: svg(
        lines([[30, 74, 90, 117], [90, 74, 30, 117]], '#cfd3d8', 4) + lines([[22, 117, 40, 117], [80, 117, 98, 117]], '#cfd3d8', 4) +
        '<path d="M8 36H112L116 78H4Z" fill="#1c9a98"/><path d="M4 78H116V84H4Z" fill="#0c5c5e"/>' +
        '<path d="M14 40H40V52H14Z" fill="#123436"/><path d="M17 47Q20 40 23 46T29 46T36 45" stroke="#ffd447" stroke-width="1.8" fill="none"/>' +
        [[50, 46], [62, 46], [74, 46]].map(([x, y]) =>
          `<circle cx="${x}" cy="${y}" r="4.6" fill="#fff3dc"/><path d="M${x} ${y}l2.4 -3.4" stroke="#241719" stroke-width="1.6" stroke-linecap="round"/>`).join('') +
        lines([[86, 41, 86, 52], [94, 41, 94, 52], [102, 41, 102, 52]], '#123436', 1.8) +
        '<g fill="#ff7a59"><path d="M83 43h6v3h-6zM91 48h6v3h-6zM99 44h6v3h-6z"/></g>' +
        '<path d="M12 58H20V76H11Z" fill="#123436"/><path d="M14 63H18V71H14Z" fill="#ff7a59"/>' + keys(24, 58, 84, 18, 14))
    },

    strings: {
      name: 'Violin và bộ dây', color: '#9c3a12',
      svg: svg('<g transform="translate(62 62) rotate(-20) scale(0.92) translate(-60 -56)">' +
        '<path d="M52.5 10H59.5V60H52.5Z" fill="#2b1713"/>' +
        '<path d="M53 12Q50 2 56 -3Q63 -3 62 4Q60 7 57.5 4" fill="none" stroke="#7a3413" stroke-width="4" stroke-linecap="round"/>' +
        lines([[48, 5, 53, 6], [48, 11, 53, 11], [60, 8, 65, 7], [60, 14, 65, 13]], '#2b1713', 2.4) +
        '<path d="M56 42C40 38 34 48 38 60C40 66 45 66 45 72C45 78 38 78 34 86C28 102 38 114 56 114C74 114 84 102 78 86C74 78 67 78 67 72C67 66 72 66 74 60C78 48 72 38 56 42Z" fill="#7a3413"/>' +
        '<path d="M56 45C43 41 38 49 41 59C43 64 48 65 48 72C48 79 41 80 37 87C32 101 41 111 56 111C71 111 80 101 75 87C71 80 64 79 64 72C64 65 69 64 71 59C74 49 69 41 56 45Z" fill="#c9662a"/>' +
        '<path d="M53 40H59L60.5 72H51.5Z" fill="#2b1713"/>' +
        '<path d="M46 71q-4 2 -2 8t-2 8M66 71q4 2 2 8t2 8" stroke="#2b1713" stroke-width="2" fill="none" stroke-linecap="round"/>' +
        '<path d="M49 81H63V84H49Z" fill="#f3d9a6"/><path d="M52 90H60L58.5 109H53.5Z" fill="#2b1713"/>' +
        '<ellipse cx="42" cy="104" rx="8" ry="5" fill="#2b1713" transform="rotate(35 42 104)"/>' +
        lines(range(4, (i) => [54 + i * 1.3, 10, 52.8 + i * 2.1, 92]), '#fff8e6', 0.6) + '</g>' +
        // cây vĩ
        '<path d="M22 108L108 26" stroke="#fff8e6" stroke-width="2.4"/>' +
        '<path d="M16 106Q64 70 106 18L111 23" stroke="#8d3a16" stroke-width="3" fill="none" stroke-linejoin="round" stroke-linecap="round"/>' +
        '<path d="M15 105L22 99L28 104L22 111Z" fill="#2b1713"/>')
    },

    brass: {
      name: 'Kèn đồng', note: 'trumpet, trombone…', color: '#8f6500',
      svg: svg('<g transform="rotate(-14 60 60) translate(0 10)">' +
        '<path d="M34 50H74Q88 50 88 62T74 74H40Q28 74 28 62T40 50" fill="none" stroke="#c48a1c" stroke-width="5.4"/>' +
        '<path d="M10 50H76" stroke="#f2bb3a" stroke-width="5.4"/>' +
        '<path d="M2 45L9 47.4V52.6L2 55Z" fill="#cfd3d8"/><path d="M8 47.6H15V52.4H8Z" fill="#cfd3d8"/>' +
        // loa kèn
        '<path d="M62 47.3Q94 47 110 24Q115 50 110 76Q94 53 62 52.7Z" fill="#f2bb3a"/><ellipse cx="111" cy="50" rx="5.4" ry="26.5" fill="#ffdc7d"/><ellipse cx="111.6" cy="50" rx="3" ry="20" fill="#a36d10"/>' +
        // ba van
        range(3, (i) => { const x = 42 + i * 11; return `<path d="M${x + 2.6} 27H${x + 5.4}V38H${x + 2.6}Z" fill="#cfd3d8"/><path d="M${x} 24H${x + 8}V28H${x}Z" fill="#fff3dc"/><path d="M${x} 37H${x + 8}V82H${x}Z" fill="#f2bb3a"/><path d="M${x} 42H${x + 8}V45H${x}ZM${x} 76H${x + 8}V79H${x}Z" fill="#a36d10"/>`; }).join('') +
        '</g>')
    },

    sax: {
      name: 'Saxophone', color: '#a4570a',
      svg: svg(
        '<path d="M18 26L30 19" stroke="#241719" stroke-width="7" stroke-linecap="round"/>' +
        '<path d="M29 19.5Q46 8 51 28" stroke="#d99a26" stroke-width="6" fill="none"/>' +
        '<path d="M46.5 26L55 24L71 82Q74 93 80 91Q86 88 84 74L78 46L110 38Q103 56 104 80Q103 113 78 115Q58 116 53 94Z" fill="#f2b233"/>' +
        '<ellipse cx="94" cy="42" rx="16.6" ry="5.4" fill="#ffd97a" transform="rotate(-14 94 42)"/><ellipse cx="94" cy="42.6" rx="12" ry="3.2" fill="#a36d10" transform="rotate(-14 94 42)"/>' +
        '<path d="M62 100Q74 113 92 100" stroke="#c98418" stroke-width="3" fill="none"/>' +
        '<path d="M58 34L72 82" stroke="#a36d10" stroke-width="2"/>' +
        dots([[54, 40], [57, 51], [60, 62], [63, 73]], 4.4, '#a36d10') + dots([[54, 40], [57, 51], [60, 62], [63, 73]], 2.7, '#fff3dc') +
        dots([[66, 92], [94, 78], [92, 92]], 5.2, '#a36d10') + dots([[66, 92], [94, 78], [92, 92]], 3.3, '#fff3dc') +
        '<path d="M46 26L56 23.5" stroke="#a36d10" stroke-width="4"/>')
    },

    reed: {
      name: 'Clarinet, oboe', color: '#4a3b6b',
      svg: svg('<g transform="translate(60 61) rotate(35) scale(0.82) translate(-60 -57)">' +
        '<path d="M57.5 -14Q60 -17 62.5 -14L64.5 2H55.5Z" fill="#17100f"/><path d="M57 -12L60 -13V2H56Z" fill="#e0b981"/>' +
        '<path d="M54.8 2H65.2V12H54.8Z" fill="#4b3b42"/>' +
        '<path d="M55 12H65L66 100Q67 114 76 128H44Q53 114 54 100Z" fill="#33272c"/><path d="M57 12H59.4L58.6 104Q58 116 52 127H49Q56 114 56.4 100Z" fill="#6a5860"/>' +
        '<g fill="#dfe3e7"><path d="M53.6 0H66.4V3.4H53.6ZM54 11H66V14H54ZM53.6 56H66.4V60H53.6ZM52.8 99H67.2V103H52.8ZM43 126H77V130H43Z"/></g>' +
        // phím và lỗ bấm
        '<path d="M68 22V52M68 66V94" stroke="#dfe3e7" stroke-width="2.4" stroke-linecap="round"/>' +
        dots([[60, 22], [60, 32], [60, 42], [60, 68], [60, 78], [60, 88]], 3.8, '#dfe3e7') +
        dots([[60, 22], [60, 32], [60, 42], [60, 68], [60, 78], [60, 88]], 1.8, '#33272c') +
        '<g fill="#dfe3e7"><ellipse cx="70" cy="36" rx="4" ry="2.6"/><ellipse cx="71" cy="48" rx="4.4" ry="2.6"/><ellipse cx="50" cy="74" rx="4.4" ry="2.6"/><ellipse cx="71" cy="90" rx="4.6" ry="2.8"/><ellipse cx="49" cy="94" rx="4.6" ry="2.8"/></g></g>')
    },

    flute: {
      name: 'Sáo', note: 'flute, recorder…', color: '#2f6b4f',
      svg: svg(
        // flute bạc nằm chéo
        '<g transform="rotate(-38 60 52)"><rect x="-6" y="42" width="132" height="9" rx="2" fill="#d5dade"/><path d="M-6 47.6H126V51H-6Z" fill="#9aa5ad"/>' +
        '<path d="M-7 41H-2V52H-7ZM26 41H30V52H26ZM98 41H102V52H98Z" fill="#eeb63d"/>' +
        '<ellipse cx="11" cy="44" rx="8" ry="4.6" fill="#eef1f3"/><ellipse cx="11" cy="43.4" rx="3.6" ry="2" fill="#33272c"/>' +
        '<path d="M36 40.5H94" stroke="#9aa5ad" stroke-width="1.8"/>' +
        dots(range(6, (i) => [40 + i * 10, 45.6]).concat([[109, 45.6], [117, 45.6]]), 4.2, '#7f8b94') + dots(range(6, (i) => [40 + i * 10, 45]).concat([[109, 45], [117, 45]]), 3, '#f7f9fa') + '</g>' +
        // recorder gỗ
        '<g transform="rotate(-38 60 52)"><path d="M10 74L20 68H104L112 66V84L104 82H20Q12 82 10 78Z" fill="#c9803c"/><path d="M20 77H104L112 79V84L104 82H20Z" fill="#8d5226"/>' +
        '<path d="M34 66H40V84H34ZM94 66H99V84H94Z" fill="#fff3dc"/><path d="M24 71H30V75H24Z" fill="#33272c"/>' +
        dots(range(6, (i) => [48 + i * 8, 74]), 2.2, '#33272c') + '</g>')
    },

    harp: {
      name: 'Đàn hạc', color: '#7d6200',
      svg: svg(
        // dây
        lines(range(11, (i) => { const x = 33 + i * 5.4; return [x, 19 + 15 * Math.sin(i / 11 * 3.0), x, 103 - i * 7.1]; }), '#fff8e6', 1.1) +
        // hộp cộng hưởng
        '<path d="M24 108L90 20L101 27L42 114Z" fill="#c9803c"/><path d="M34 111L95.5 23.5L101 27L42 114Z" fill="#8d5226"/>' +
        // cần đàn uốn cong
        '<path d="M20 16Q34 4 50 22T80 30Q92 30 94 20" fill="none" stroke="#eeb63d" stroke-width="8" stroke-linecap="round"/>' +
        // cột trước
        '<path d="M18 16H28V108H18Z" fill="#eeb63d"/><path d="M18 16H22V108H18Z" fill="#ffdc7d"/>' +
        '<path d="M14 18H32V25H14ZM14 98H32V104H14Z" fill="#a36d10"/><circle cx="23" cy="12" r="7" fill="#eeb63d"/><circle cx="23" cy="12" r="3" fill="#a36d10"/>' +
        '<path d="M10 108H50L54 117H6Z" fill="#a36d10"/>')
    },

    mallet: {
      name: 'Đàn gõ phím', note: 'xylophone, vibraphone…', color: '#86307a',
      svg: svg(
        lines([[20, 78, 14, 117], [100, 72, 106, 117], [16, 104, 104, 104]], '#cfd3d8', 3.4) +
        // ống cộng hưởng
        range(9, (i) => `<path d="M${10.5 + i * 11.6} 70H${17 + i * 11.6}V${100 - i * 3}H${10.5 + i * 11.6}Z" fill="#a9b2ba"/>`).join('') +
        '<path d="M4 52L116 58V63L4 58ZM4 78L116 72V77L4 84Z" fill="#6b3a1c"/>' +
        range(9, (i) => {
          const c = ['#d23b45', '#e8703a', '#f2b233', '#6da544', '#2a9d8f', '#2f86bd', '#5a63b5', '#9a4aa0', '#d2517f'][i];
          const x = 8 + i * 11.6, a = 42 + i * 1.6, b = 92 - i * 1.8;
          return `<rect x="${x}" y="${a}" width="9.6" height="${b - a}" rx="2" fill="${c}"/><g fill="#fff3dc"><circle cx="${x + 4.8}" cy="${55 + i * 0.6}" r="1.3"/><circle cx="${x + 4.8}" cy="${81 - i * 0.7}" r="1.3"/></g>`;
        }).join('') +
        // hai dùi
        lines([[34, 60, 62, 12], [84, 60, 104, 14]], '#f0d3a2', 3.2) + dots([[33, 61], [83, 61]], 6.4, '#fff3dc') + dots([[33, 61], [83, 61]], 3, '#e0b981'))
    },

    accordion: {
      name: 'Accordion, harmonica', color: '#a01f4a',
      svg: svg('<g transform="translate(0 6)">' +
        // hộp gió
        range(7, (i) => `<path d="M${36 + i * 6.6} ${i % 2 ? 26 : 22}L${42.6 + i * 6.6} ${i % 2 ? 22 : 26}V${i % 2 ? 98 : 94}L${36 + i * 6.6} ${i % 2 ? 94 : 98}Z" fill="${i % 2 ? '#fff3dc' : '#e3b98a'}"/>`).join('') +
        // bên trái: nút bấm
        '<path d="M8 28Q8 20 16 20H37V100H16Q8 100 8 92Z" fill="#c42a4a"/><path d="M33 20H37V100H33Z" fill="#eeb63d"/>' +
        dots([].concat(...range(7, (r) => range(3, (c) => [14.5 + c * 6.4, 33 + r * 9]))), 2.3, '#fff8e6') +
        // bên phải: phím piano dựng đứng
        '<path d="M82 20H100V100H82Z" fill="#c42a4a"/><path d="M82 20H86V100H82Z" fill="#eeb63d"/><path d="M90 28h6v18h-6zM90 74h6v18h-6z" fill="#8a1530"/>' +
        '<path d="M98 16H116V104H98Z" fill="#fff8e6"/>' + lines(range(10, (i) => [98, 24 + i * 8, 116, 24 + i * 8]), '#b9a78a', 0.9) +
        '<g fill="#241719">' + [0, 1, 3, 4, 5, 7, 8].map((i) => `<path d="M98 ${21.6 + i * 8}H109V${26.4 + i * 8}H98Z"/>`).join('') + '</g></g>')
    },

    pluck: {
      name: 'Đàn gảy khác', note: 'banjo, sitar, koto…', color: '#5b6b12',
      svg: svg('<g transform="translate(60 61) rotate(30) scale(0.86) translate(-60 -49)">' +
        '<path d="M56.5 -2H63.5V62H56.5Z" fill="#6b3a1c"/>' + lines(range(10, (i) => [56.5, 4 + i * 5.2, 63.5, 4 + i * 5.2]), '#d9b98a', 0.7) +
        '<path d="M54 -19Q60 -23 66 -19L63.5 -1H56.5Z" fill="#a9622c"/>' +
        dots([[51.5, -14], [51.5, -7], [68.5, -14], [68.5, -7], [53, 24]], 2.3, '#fff3dc') +
        // mặt trống tròn của banjo
        '<circle cx="60" cy="86" r="31" fill="#a9622c"/><circle cx="60" cy="86" r="28" fill="#cfd3d8"/><circle cx="60" cy="86" r="24.5" fill="#fff8e6"/>' +
        dots(range(16, (i) => [60 + 28 * Math.cos(i * Math.PI / 8), 86 + 28 * Math.sin(i * Math.PI / 8)].map((v) => +v.toFixed(1))), 1.7, '#6d747b') +
        '<path d="M56.5 50H63.5V66H56.5Z" fill="#6b3a1c"/><path d="M50 94H70V97.5H50Z" fill="#8d5226"/><path d="M55 108H65L63 114H57Z" fill="#6d747b"/>' +
        lines(range(5, (i) => [57.4 + i * 1.3, -1, 54.5 + i * 2.7, 108]), '#7d6a55', 0.7) + '</g>')
    },

    // Nhạc cụ Việt: nhận bằng lớp riêng trong detectors/viet. teach: chưa có sẵn, người dùng phải dạy trước
    tranh: {
      name: 'Đàn tranh', color: '#7a4a10',
      svg: svg('<g transform="rotate(-24 60 66)">' +
        '<path d="M4 58Q60 44 116 54L118 78Q60 72 4 90Z" fill="#a9622c"/><path d="M8 61Q60 48 112 57L113.5 74Q60 68 8 86Z" fill="#d9a066"/>' +
        '<path d="M4 58L10 57V89L4 90Z M112 53.6L117 54.2L118 78L113 77.6Z" fill="#6b3a1c"/>' +
        // dây đàn, con nhạn đỡ dây chạy chéo mặt đàn
        lines(range(8, (i) => [10, 62 + i * 3.3, 113, 57 + i * 2.6]), '#fff3dc', 0.8) +
        range(8, (i) => `<path d="M${36 + i * 7.4} ${(64.6 + i * 1.7).toFixed(1)}l2.4 -6.4l2.4 6.4z" fill="#5a2f14"/>`).join('') +
        '<path d="M14 90V101M108 77V90" stroke="#6b3a1c" stroke-width="4" stroke-linecap="round"/></g>')
    },

    bau: {
      name: 'Đàn bầu', teach: true, color: '#8a2f1c',
      svg: svg('<path d="M8 84L112 78V96L8 104Z" fill="#a9622c"/><path d="M8 84L112 78V82L8 89Z" fill="#d9a066"/>' +
        '<path d="M12 103V113M106 96V108" stroke="#6b3a1c" stroke-width="5" stroke-linecap="round"/>' +
        // cần đàn cong, bầu đàn và một dây duy nhất
        '<path d="M24 84Q26 48 10 14" stroke="#6b3a1c" stroke-width="3.6" fill="none" stroke-linecap="round"/>' +
        '<path d="M17 56Q13 46 20 43Q22 38 27 42Q35 46 31 57Q29 65 23 65Q18 64 17 56Z" fill="#e0a868"/><path d="M19 47Q24 44 30 48" stroke="#a9622c" stroke-width="1.6" fill="none"/>' +
        lines([[24.5, 56, 102, 79]], '#4a4f59', 1.4) + '<path d="M99 72H105V80H99Z" fill="#241719"/>')
    },

    sao: {
      name: 'Sáo trúc', teach: true, color: '#4c6b1f',
      svg: svg('<g transform="rotate(-32 60 60)"><rect x="2" y="53" width="116" height="14" rx="5" fill="#c9a24d"/><path d="M4 56H116" stroke="#ecd08a" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path d="M12 53H16V67H12Z M42 53H45V67H42Z M106 53H110V67H106Z" fill="#8c2f24"/>' +
        '<ellipse cx="28" cy="60" rx="4.2" ry="3.2" fill="#241719"/>' + dots(range(6, (i) => [54 + i * 8.6, 60]), 2.5, '#241719') + '</g>')
    }
  };
})();
