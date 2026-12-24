# Trang tập đàn (tap-dan.html)

Nằm cạnh trang nhạc cụ và dùng chung `giao-dien.css`, `hop-am/`, `detectors/split/`, `vendor/`, `sample/` của repo này.

| Tệp riêng | Việc |
| --- | --- |
| `tap-dan.html`, `tap-dan.css`, `tap-dan.js` | Giao diện |
| `tap-dan-player.js` | Trình phát: xếp lịch tiếng, vị trí trong bài, âm lượng từng phần |
| `tap-dan-tempo.js` | Worker làm tiếng: đọc bài, lặp đoạn, đổi tốc độ 40% tới 120% mà giữ tông. Bốn phần đi chung một lượt nên luôn khớp nhau. Ở 100% thì chép thẳng |
| `tap-dan-worker.js` | Worker phân tích: hợp âm và nhịp trước, rồi tách bài |
| `tap-dan-tranh.js`, `tap-dan-tranh.css`, `tap-dan-tranh-worker.js` | Khung "Nốt đàn tranh": nốt chạy theo nhạc kèm tên hò, xự, xang, xê, cống. Số đo: `detectors/tranh/README.md` |
| `sample/dan-tranh-mau.mp3` | Bài đàn tranh mẫu, tự soạn, ghép từ tiếng từng dây của VCSL (CC0) |
| `vendor/signalsmith-stretch.js` | Signalsmith Stretch 1.3.2, MIT (`LICENSE-SIGNALSMITH-STRETCH.txt`) |

Đo trong Node: tiếng gõ ở 50%, 75%, 120% lệch dưới 1 ms, nốt La 440 Hz vẫn là 440 Hz, tám kênh làm nhanh gấp khoảng 16 lần thời gian thật trên máy 4 nhân. Bài dài tối đa 12 phút.
