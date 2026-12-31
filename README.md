# instrument-visualizer

Trang web: https://tuongphanbase.github.io/instrument-visualizer/ (tập đàn: https://tuongphanbase.github.io/instrument-visualizer/tap-dan.html)

Trang web nghe một tệp nhạc, tìm xem có những nhạc cụ nào và thắp sáng từng nhạc cụ đúng lúc nó chơi. Mọi việc chạy trong trình duyệt, tệp nhạc không được tải lên đâu cả.

## Chạy thử trên máy

Trang cần được mở qua http, không mở thẳng `index.html` bằng cách bấm đúp:

```
python3 -m http.server 8000
```

Rồi mở http://localhost:8000. Thêm `#demo` vào địa chỉ để xem giao diện với kết quả giả.

## GitHub Pages

Không có bước build. Mọi đường dẫn đều tương đối nên chạy được ở https://<tài-khoản>.github.io/instrument-visualizer/. Vào Settings > Pages, chọn nhánh `main`, thư mục `/ (root)`.

## Các phần

| Tệp | Việc |
| --- | --- |
| `index.html`, `app.js`, `instruments.js` | Trang chính, trình phát, bảng nhạc cụ và dòng thời gian, 20 hình vẽ |
| `?v=5` sau tên tệp js, css | Tăng số này trong `index.html`, `nghe-tab.html` và `app.js` mỗi lần sửa, để trình duyệt không ghép trang mới với tệp cũ còn lưu |
| `giao-dien.css` | Giao diện dùng chung cho mọi trang: màu sáng và tối, khung ứng dụng, thanh bên, bảng, thanh phát |
| `worker.js` | Chạy phân tích ở luồng riêng, hai lượt: nghe nhanh, rồi tách bài và nghe lại. Chọn mô hình ở dòng `DETECTOR` |
| `postprocess.js` | Biến điểm thô thành lúc bật, lúc tắt và độ sáng, không phụ thuộc mô hình |
| `detectors/yamnet/` | Mô hình nhận diện nhạc cụ |
| `detectors/viet/` | Lớp thêm cho đàn tranh, đàn bầu, sáo trúc, xem README ở đó |
| `day-trang.js`, `day-trang-worker.js`, `day-trang.css` | Mục "Dạy nhạc cụ Việt": học từ bản thu ngay trên trang |
| `detectors/split/` | Mô hình tách bài: `split.js` cắt bài, ghép tiếng; `net-worker.js`, `unet.js` chạy bốn mạng ở luồng phụ; `combine.js` ghép điểm |
| `vendor/` | TensorFlow.js 4.22 (Apache-2.0) |
| `stems.js` | Phát bốn phần đã tách, bật tắt từng phần khi nghe, xuất tệp WAV |
| `hop-am/` | Tìm hợp âm, tông, tốc độ và nhịp, cùng khung hiển thị |
| `nghe-tab.html`, `nghe-tab*.js` | Bản thử: nghe trực tiếp tiếng của tab đang phát YouTube, cần Chrome hoặc Edge trên máy tính |
| `sample/bai-mau.mp3` | Bài mẫu tự soạn, dựng tiếng bằng FluidR3 GM (MIT) |

## Đổi mô hình

Viết `detectors/<tên>/detector.js` gọi `registerDetector({ load, run, thresholds })` theo mẫu của YAMNet, rồi đổi `DETECTOR` trong `worker.js`. Không phải sửa giao diện. Mã nhạc cụ phải nằm trong `instruments.js`.

## Nhận đúng tới đâu

Đo ngày 22/12/2026 trên 120 đoạn nhạc tổng hợp dài 16 giây (tiếng GeneralUser GS), biết trước đáp án.

| | Báo ra là đúng | Tìm được |
| --- | --- | --- |
| Lượt nghe nhanh | 59% | 30% |
| Sau khi tách bài | 70% | 50% |
| Riêng trống sau khi tách | 89% | 83% |
| Riêng bass sau khi tách | 94% | 94% |

Ngưỡng được chọn trên chính bộ này nên số hơi đẹp. Khi chọn ngưỡng trên nửa bộ và đo trên nửa kia, lượt tách bài được khoảng 55 đến 59% đúng và tìm được 47 đến 54%. Đàn tranh và đàn bầu đã nhận được bản đầu, sáo trúc có bản thử học từ sáo Trung Quốc, xem `detectors/viet/README.md`.

Thử thêm trên 8 bài rock và metal thật có sẵn tiếng guitar riêng: phần lúc có guitar mà trang nghe ra tăng từ khoảng 42% lên 61%, cùng một ngưỡng. Một bài gần như không ra guitar ở cả hai lượt.

## Từng phần của bài

Sau khi tách, người dùng bật tắt trống, bass, giọng hát và phần còn lại ngay khi nghe, hoặc tải mỗi phần thành tệp WAV hai kênh 44,1 kHz. Bốn phần cộng lại đúng bằng bài gốc (sai khác khoảng -80 dB). Dữ liệu nằm trong Blob của trình duyệt, khoảng 10 MB mỗi phút cho mỗi phần.

## Hợp âm, tông và nhịp

Đo trên nhạc tổng hợp: đúng trưởng hay thứ 96% thời gian trên 100 bài pop, tông đúng 92%, tốc độ đúng 81% (các bài còn lại bị đếm gấp đôi hoặc bằng nửa). Chưa có số đo hợp âm trên nhạc thật. Mạng nhỏ tự huấn luyện từ POP909 (MIT, Copyright (c) 2020 Music X Lab) và tiếng của FluidR3 GM, GeneralUser GS.

## Nghe từ link YouTube

`nghe-tab.html` không tải nhạc về, chỉ nghe tiếng của tab mà người dùng cho phép. Chưa thử với hộp thoại chia sẻ và trình phát thật. Đừng bật COOP/COEP hay `no-referrer`, nếu không khung YouTube sẽ không chạy.

## Tốc độ

Trên máy thử 4 nhân, bài 4 phút: kết quả tạm sau 9 giây, kết quả kỹ sau 57 giây. Lần đầu phải tải thêm 39 MB. Bài dài hơn 12 phút chỉ có lượt nghe nhanh.

## Giấy phép của mô hình

YAMNet, Google, Apache-2.0 (`LICENSE-APACHE-2.0.txt`). Trọng số là bản int8 của YAMNet, đã đổi cách đóng gói. Tên loại âm thanh theo AudioSet của Google (CC BY-SA 4.0).

Spleeter 4 phần, Deezer, MIT (`LICENSE-SPLEETER.txt`). Bài báo của Spleeter ghi mô hình huấn luyện sẵn cũng theo giấy phép MIT. Trọng số đã đổi sang 8 bit và đổi cách đóng gói.
