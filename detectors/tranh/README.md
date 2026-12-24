# Nghe nốt đàn tranh

Dùng cho khung "Nốt đàn tranh" của trang tập đàn (`tap-dan.html`). Mọi việc chạy trong trình duyệt.

| Tệp | Việc |
| --- | --- |
| `basic-pitch.js`, `basic-pitch.bin` | Basic Pitch của Spotify (Apache 2.0, trọng số lấy từ gói npm `@spotify/basic-pitch` 1.0.1), viết lại cho TensorFlow.js trong `vendor/`. Kết quả khớp bản gốc tới bốn chữ số sau dấu phẩy |
| `nghe-not.js` | Chỉnh lệch dây, lấy các chỗ có thể là nốt, lọc bồi âm và tiếng dây còn ngân, theo tiếng nhấn |
| `loc-not.json` | Mạng lọc nhỏ (76 số vào, 48 và 24 nút) |

Tải thêm khoảng 180 KB. Nghe nhanh gấp khoảng 13 lần độ dài bài trên một nhân máy chủ.

## Mạng lọc học từ đâu

Tiếng từng nốt rời, ghép lại thành bài có đáp án: đàn tranh, đàn hạc và strumstick thu thật của VCSL (CC0), guitar, đàn hạc, koto, sitar, banjo, shamisen của FluidR3 GM (MIT) và GeneralUser GS. Không dùng bản thu nào của người dùng.

## Đo độ đúng

**Tiếng đàn thật, bài do máy ghép.** Mỗi dây là bản thu thật của một cây đàn tranh (VCSL). Giai điệu, thời điểm gảy, tiếng vang và phần đệm là do máy tạo, nên biết chính xác từng nốt. Bộ lọc dùng khi đo chưa từng nghe các dây trong đoạn thử. Đúng nghĩa là lệch dưới 50 phần nghìn giây và dưới nửa của nửa cung.

| Loại bài | Nốt báo ra là đúng | Nốt có thật được nghe thấy |
| --- | --- | --- |
| Độc tấu, 48 đoạn 30 giây, 2.580 nốt | 94% | 90% |
| Có thêm trống và bass, đã tách bài, 24 đoạn | 90% | 81% |
| Có thêm hai nhạc cụ khác (guitar, dây, sáo, piano), đã tách bài, 20 đoạn, bộ lọc chưa nghe đàn tranh lần nào | 63% | 57% |

Tách một bài độc tấu ra rồi mới nghe thì kết quả không đổi. Bộ lọc chưa từng nghe đàn tranh nào vẫn đạt 95% và 85% ở bài độc tấu, nên cây đàn khác có thể thấp hơn bảng trên một chút.

| Kiểu nốt, bài độc tấu | Nghe thấy |
| --- | --- |
| Nốt gảy thường | 910 / 959 |
| Nốt rung | 214 / 218 |
| Song thanh (hai dây cách một quãng tám) | 268 / 304 |
| Vuốt nhanh (á), mỗi dây cách 35 tới 80 phần nghìn giây | 671 / 803 |
| Nốt gảy rồi nhấn: nghe thấy nốt gảy | 147 / 163 |
| Trong đó thấy cả tiếng nhấn, và đúng độ cao nhấn | 105 và 99 / 147 |
| Báo nhầm là có nhấn | 5 / 1.178 |

**Bản thu thật liền một mạch.** 12 đoạn vuốt qua cả 16 dây của cùng cây đàn, các dây ngân chồng lên nhau. Bộ lọc chưa nghe đàn tranh lần nào nghe ra đúng thứ tự 158 trên 192 dây. Các đoạn này không có thời điểm từng nốt nên không đo được lệch giờ.

Đoán bộ năm dây (chưa kể dây nào là hò) đúng cả 60 đoạn. Dây nào là hò thì chưa đo được, nên trang cho người chơi tự chọn.

**Chưa đo:** bài đàn tranh thật do người chơi trọn vẹn, cây đàn thứ hai, dây lên khác thang năm nốt thông thường, tiếng thu bằng điện thoại.

## Gọi

`NgheNot.load()` trả về hàm `nghe(mono, tần_số, onProgress)`, cho `{ notes: [{ t, midi, p, loud, bend, bendAt }], offset }`. Ví dụ trong `tap-dan-tranh-worker.js`.
