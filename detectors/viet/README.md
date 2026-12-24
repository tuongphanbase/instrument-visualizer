# Đàn tranh, đàn bầu, sáo trúc

YAMNet không có ba nhạc cụ này trong danh sách của nó. Phần này thêm một lớp nhỏ lên trên YAMNet: mỗi khúc nhạc 0,96 giây, YAMNet cho ra 1024 số, rút còn 128 số, rồi mỗi nhạc cụ có một bộ phân loại riêng.

| Nhạc cụ | Tình trạng |
| --- | --- |
| Đàn tranh | Có sẵn bản đầu, học từ **một** cây đàn |
| Đàn bầu | Chưa có. Dạy bằng bản thu trong mục "Dạy nhạc cụ Việt" |
| Sáo trúc | Chưa có. Dạy bằng bản thu trong mục "Dạy nhạc cụ Việt" |

## Đàn tranh nghe đúng đến đâu

Đo bằng chính mã của trang, mỗi đoạn 8 giây, ghép từ các nốt thu thật, trên những dây không dùng để học:

- Nghe ra 52 trên 60 đoạn có đàn tranh: 24/26 khi độc tấu, 28/34 khi có nhạc cụ khác đánh cùng.
- Báo nhầm 1 trên 230 đoạn của nhạc cụ khác, kể cả koto, đàn hạc, guitar và banjo.

Mọi đoạn thử đều từ cùng một cây đàn tranh với đoạn dùng để học. Chưa thử được trên cây đàn khác hay bài thu ngoài đời, nên số thật có thể thấp hơn. Bộ đang dùng được học lại trên toàn bộ dây, nên không còn dây nào để riêng mà đo.

## Dạy ngay trên trang

Bạn chọn bản thu độc tấu, trang học trong máy của bạn rồi cất kết quả trong trình duyệt. Bản thu không gửi đi đâu. Kết quả là các con số, lưu ra tệp và mở lại ở máy khác được.

Đã thử bằng cách dạy sáo flute và đàn hạc từ một bộ tiếng rồi hỏi trên bộ khác. Một phút là đủ, bốn phút không hơn. Khi độc tấu, sáo flute nghe ra 20/26 và 21/21 đoạn, đàn hạc 16/24 và 17/21. Khi có nhạc cụ khác đánh cùng thì chỉ còn khoảng một phần ba đến hai phần ba. Nhạc cụ rất giống nhau, như hai loại sáo, vẫn có thể lẫn.

## Tệp

- `viet.js`: chấm điểm, học, cất và mở phần đã học.
- `viet.json`: bộ phân loại đàn tranh.
- `base.bin`: phép rút 1024 số còn 128 số.
- `bank.bin`: các con số của nhạc cụ khác, để lúc học trang biết cái gì không phải. Không chứa âm thanh.

## Nguồn tiếng dùng để học

| Nguồn | Dùng cho | Giấy phép |
| --- | --- | --- |
| Versilian Community Sample Library (github.com/sgossner/VCSL), mục Dan Tranh và các nhạc cụ dây, hơi, gõ | Đàn tranh và nhạc cụ khác | CC0 1.0 |
| VSCO 2 Community Edition (github.com/sgossner/VSCO-2-CE) | Nhạc cụ khác | CC0 1.0 |
| FluidR3 GM, Frank Wen | Nhạc cụ khác | MIT |
| GeneralUser GS 1.471, S. Christian Collins | Nhạc cụ khác | Giấy phép GeneralUser GS, cho dùng tự do |

Tiếng đàn tranh chỉ lấy từ bản thu thật, không dùng tiếng giả lập.
