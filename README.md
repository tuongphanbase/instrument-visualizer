# instrument-visualizer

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
| `index.html`, `app.js`, `instruments.js` | Giao diện (nền trắng, một màu nhấn xanh, có bản tối), trình phát, dòng thời gian, 17 hình vẽ |
| `worker.js` | Chạy phân tích ở luồng riêng, chọn mô hình ở dòng `DETECTOR` |
| `postprocess.js` | Biến điểm thô thành lúc bật, lúc tắt và độ sáng, không phụ thuộc mô hình |
| `detectors/yamnet/` | Mô hình đang dùng |
| `vendor/` | TensorFlow.js 4.22 (Apache-2.0) |
| `sample/bai-mau.mp3` | Bài mẫu tự soạn, dựng tiếng bằng FluidR3 GM (MIT) |

## Đổi mô hình

Viết `detectors/<tên>/detector.js` gọi `registerDetector({ load, run, thresholds })` theo mẫu của YAMNet, rồi đổi `DETECTOR` trong `worker.js`. Không phải sửa giao diện. Mã nhạc cụ phải nằm trong `instruments.js`.

## Nhận đúng tới đâu

Đo ngày 22/12/2026 trên 120 đoạn nhạc tổng hợp dài 16 giây (tiếng GeneralUser GS), biết trước đáp án. Ngưỡng cũng được chọn trên chính bộ này, nên với nhạc thật số có thể thấp hơn.

| Số nhạc cụ trong đoạn | Báo ra là đúng | Tìm được |
| --- | --- | --- |
| 1 | 50% | 65% |
| 2 đến 3 | 59% | 43% |
| từ 4 trở lên | 62% | 20% |
| Tất cả | 59% | 30% |

Hai đoạn nhạc thật kiểu điện tử thử thêm không ra nhạc cụ nào. Nhạc cụ dân tộc Việt Nam chưa được nhận riêng.

## Giấy phép của mô hình

YAMNet, Google, Apache-2.0 (`LICENSE-APACHE-2.0.txt`). Trọng số là bản int8 của YAMNet, đã đổi cách đóng gói. Tên loại âm thanh theo AudioSet của Google (CC BY-SA 4.0).
