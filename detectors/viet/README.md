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

Bộ thử không có sáo trúc thật, nên phần dạy được đo bằng sáo Tây: dạy "sáo trúc" từ một phút tiếng của một cây sáo, rồi hỏi trên cây sáo của bộ tiếng khác. Lặp lại với ba cây, mỗi đoạn 8 giây:

| | v6 | v7 |
| --- | --- | --- |
| Cây sáo khác, độc tấu | 38/136 | 102/136 |
| Cây sáo khác, có nhạc cụ khác đánh cùng | 4/104 | 32/104 |

Bản v6 bắt trang phân biệt sáo trúc với sáo Tây, nên cây sáo khác cây đã dạy hay bị bỏ sót. Từ v7, khi học sáo trúc trang bỏ các dòng của sáo Tây, recorder và ocarina ra khỏi nhóm "không phải". Đổi lại, sáo Tây dễ bị gọi là sáo trúc. Đo khả năng nhầm bằng một bộ số chưa từng nghe các bộ tiếng thử, cộng cả ba lần dạy:

- Sáo Tây, recorder, ocarina bị gọi là sáo trúc: 20/48 đoạn.
- Nhạc cụ không phải sáo bị gọi là sáo trúc: 4/297 đoạn, là đàn hạc và oboe.
- Đàn tranh bị gọi là sáo trúc: 0/150 đoạn. Phần nhận đàn tranh không đổi so với v6.

Bản v6 từng ghi sáo flute 20/26 và 21/21, đàn hạc 16/24 và 17/21. Các số đó đo khi nhóm "không phải" chưa có sáo và đàn hạc, nên không đúng với trang. Chưa đo với sáo trúc và đàn bầu thật.

## Tệp

- `viet.js`: chấm điểm, học, cất và mở phần đã học.
- `viet.json`: bộ phân loại đàn tranh, và số thứ tự các dòng của họ sáo trong `bank.bin` (`kin`).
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
