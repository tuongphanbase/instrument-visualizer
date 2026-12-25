# DanBau-Notes v1.0 – Bộ dữ liệu âm thanh đàn bầu

Bộ dữ liệu âm thanh đàn bầu (Vietnamese monochord) gán nhãn ở mức nốt, điểm chạm và kỹ thuật nắn cần.

## Nội dung
| Tầng | Số file | Tổng thời lượng |
|---|---|---|
| Nốt (18 lớp × 2 người đàn × 10 lần) | 360 | 22.1 phút |
| Bài tập (giáo trình *Đàn bầu căn bản*, Bùi Lẫm) | 90 | 74.6 phút |

Định dạng: WAV, PCM\_24, 44100 Hz.

## Hệ thống 18 nốt (6 điểm chạm × 3 cách tạo âm)
| Điểm chạm | Dây buông (open) | Nắn căng (bend\_up) | Nắn chùn (bend\_down) |
|---|---|---|---|
| I | NC1 (C4) | ND1 (D4) | NluiBb (Bb3) |
| II | NG2 (G4) | NA1 (A4) | NluiF1 (F4) |
| III | NC3 (C5) | ND2 (D5) | NluiBb2 (Bb4) |
| IV | NE4 (E5) | NFs (F#5) | NluiD2 (D5) |
| V | NG5 (G5) | NA2 (A5) | NluiF2 (F5) |
| VI | NC6 (C6) | ND3 (D6) | NluiBb3 (Bb5) |

## Cấu trúc
- `audio/notes/<mã nốt>/<người>_<mã nốt>_t<lần>.wav`
- `audio/exercises/<bài>/<người>_<bài>_t<lần>.wav`
- `metadata_notes.csv`, `metadata_exercises.csv` – nhãn từng file (f0\_median\_hz đo bằng CREPE)
- `scores/<bài>.csv` – bản nhạc: thứ tự, ô nhịp, mã nốt, số phách
- `reference_f0.csv` – f0 chuẩn mỗi nốt theo người đàn; f0 khi đàn trong bài (nốt nắn cần)
- `splits/` – chia tập theo lần thu (t01–t07 / t08–t10) và theo người đàn
- `consent/` – bản scan giấy đồng ý tham gia của P01 và P02 (PDF)
- Cột `dan` trong `metadata_exercises.csv`: A = đàn dùng cho bản thu nốt (bài tập của P01); B = đàn bầu khác (bài đối chứng của P02, Bài 02 và 06)
- Cột `xac_nhan` trong `scores/*.csv`: "Đã đối chiếu sách" (đã đối chiếu giáo trình Bùi Lẫm), "Dữ liệu ủng hộ" (≥80% lần thu khớp bản nhạc), "Chưa xác nhận" (chưa đối chiếu và dữ liệu không ủng hộ rõ). Bài 08 ô 4 nốt 16 là NC3 theo sách. Các ô NluiF1 ở Bài 08 (ô 5, 6, 8, 10) và Bài 09 (ô 5, 7, 9, 11) chưa xác nhận do f0 nốt nắn biến thiên theo ngữ cảnh. Tham chiếu NluiBb trong ngữ cảnh chỉ có 10 mẫu (Bài 07).

## Người đàn, thiết bị

### Người đàn
- **P01** – Nghệ nhân đàn bầu có kinh nghiệm biểu diễn và giảng dạy. Thu toàn bộ 18 nốt chuẩn (mỗi nốt 10 lần) và 7 bài tập (Bài 01–05, 07–09; mỗi bài 10 lần). Sử dụng đàn A.
- **P02** – Nghệ nhân đàn bầu có kinh nghiệm biểu diễn và giảng dạy. Thu bài tập đối chứng Bài 02 và Bài 06 (mỗi bài 10 lần). Sử dụng đàn B.

### Nhạc cụ
- **Đàn A** (P01): đàn bầu gỗ thông dụng, dây kim loại đơn, thân đàn dài khoảng 110 cm.
- **Đàn B** (P02): đàn bầu gỗ thông dụng, dây kim loại đơn, thân đàn dài khoảng 110 cm. Dùng cây đàn khác nhằm kiểm tra khả năng tổng quát hóa của công cụ chấm.

### Thiết bị thu âm
- **Micro**: AKG C3000 (large-diaphragm condenser), đặt cách dây đàn khoảng 30 cm.
- **Sound card**: USB audio interface.
- **Phòng thu**: phòng thu có xử lý tiêu âm cơ bản.
- **Tần số lấy mẫu**: 44 100 Hz.
- **Định dạng**: WAV PCM 24-bit.

### Đạo đức nghiên cứu
Hai người đàn đã ký giấy đồng ý tham gia thu âm và công bố dữ liệu ngày 29 tháng 11 năm 2026, do chủ nhiệm đề tài thu nhận. Giấy đồng ý nêu rõ sáu điều khoản:

1. Đồng ý thu âm các nốt và bài tập theo bản nhạc, mỗi nốt hoặc bài thu 10 lần.
2. Đồng ý công bố bản thu theo giấy phép CC BY 4.0.
3. Trong dữ liệu công bố, người đàn được gọi bằng mã số và họ tên không xuất hiện trong file.
4. Người đàn có quyền rút lui sự đồng ý trước khi dữ liệu được công bố.
5. Dữ liệu chỉ dùng cho mục đích nghiên cứu, giảng dạy và phát triển công nghệ hỗ trợ học đàn bầu.
6. Việc tham gia không kèm thù lao.

Bản scan giấy đồng ý nằm trong thư mục `consent/`.

## Trích dẫn
[BỔ SUNG bài báo + DOI Zenodo]

## Giấy phép
CC BY 4.0 – xem LICENSE.txt. Đơn vị: Trường Tiểu học, THCS và THPT FPT Huế – Tổ chức Giáo dục FPT. Mã đề tài: DHFPT2026-4.
