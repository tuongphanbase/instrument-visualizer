# Đàn tranh, đàn bầu, sáo trúc

YAMNet không có ba nhạc cụ này trong danh sách của nó. Phần này thêm một lớp nhỏ lên trên YAMNet: mỗi khúc nhạc 0,96 giây, YAMNet cho ra 1024 số, rút còn 128 số, rồi mỗi nhạc cụ có một bộ phân loại riêng.

| Nhạc cụ | Tình trạng |
| --- | --- |
| Đàn tranh | Có sẵn bản đầu, học từ **một** cây đàn |
| Đàn bầu | Có sẵn bản đầu, học từ hai người chơi trên **hai** cây đàn |
| Sáo trúc | Có **bản thử**, học từ 10 người chơi sáo trúc **Trung Quốc**. Chưa đo trên sáo Việt |

## Đàn tranh nghe đúng đến đâu

Đo bằng chính mã của trang, mỗi đoạn 8 giây, ghép từ các nốt thu thật, trên những dây không dùng để học:

- Nghe ra 52 trên 60 đoạn có đàn tranh: 24/26 khi độc tấu, 28/34 khi có nhạc cụ khác đánh cùng.
- Báo nhầm 1 trên 230 đoạn của nhạc cụ khác, kể cả koto, đàn hạc, guitar và banjo.

Mọi đoạn thử đều từ cùng một cây đàn tranh với đoạn dùng để học. Chưa thử được trên cây đàn khác hay bài thu ngoài đời, nên số thật có thể thấp hơn. Bộ đang dùng được học lại trên toàn bộ dây, nên không còn dây nào để riêng mà đo.

## Đàn bầu nghe đúng đến đâu

Đo bằng mã của trang, mỗi đoạn 8 giây. Để đo cho thật, bộ dùng lúc đo chỉ học từ người chơi thứ nhất, rồi thử trên người thứ hai. Phần lớn các đoạn thử của người thứ hai chơi trên một cây đàn khác:

- Độc tấu: nghe ra 60 trên 60 đoạn.
- Có nhạc cụ khác đánh cùng: 30 trên 60 đoạn.
- Báo nhầm 5 trên 240 đoạn của nhạc cụ khác: ocarina 3, chuông nhỏ (vibraphone) 1, guitar 1. Không nhầm đoạn đàn tranh nào trong 60.
- Đàn tranh và đàn bầu chơi cùng lúc: hay sót đàn bầu, chỉ nghe ra 7 trên 60 đoạn, đàn tranh thì 57 trên 60.

Hai người chơi thu cùng phòng, cùng micro, đa số là bài tập trong giáo trình. Chưa thử được trên bài thu ngoài đời, nhất là đàn bầu điện có tiếng vang, nên số thật có thể thấp hơn. Bộ đang dùng học lại trên cả hai người, nên không còn ai để riêng mà đo.

Tiếng đàn bầu đôi khi lọt sang bộ nhận đàn tranh. Vì vậy từ v8, khúc nào đã nhận ra đàn bầu thì bỏ đàn tranh.

## Sáo trúc nghe đúng đến đâu

Bản thử này học từ sáo trúc Trung Quốc (sáo dizi), vì chưa tìm được bản thu sáo trúc Việt nào được phép dùng. Sáo Trung Quốc thường dán màng nên tiếng rè hơn, vì vậy trang có thể sót sáo Việt. **Chưa có số đo nào trên sáo trúc Việt.**

Đo bằng mã của trang, mỗi đoạn 8 giây. Mỗi lượt để riêng 2 trong 10 người chơi, học từ 8 người còn lại rồi thử trên 2 người ấy, làm 5 lượt cho đủ 10 người:

| Đoạn thử | Kết quả |
| --- | --- |
| Sáo trúc Trung Quốc độc tấu, người chưa nghe | nghe ra 192/198 |
| Sáo trúc Trung Quốc có nhạc cụ khác chơi cùng | nghe ra 178/202 |
| Sáo Tây, recorder, ocarina, piccolo (tiếng và cây chưa dùng để học) | bị gọi là sáo trúc 58/440 |
| Nhạc cụ không phải sáo | bị gọi là sáo trúc 2/220 |
| Đàn tranh và đàn bầu | bị gọi là sáo trúc 1/180 |

Sáo Tây hay bị nhầm nhất là piccolo và ocarina nhỏ, khoảng một phần tư số đoạn. Mức chặn sáo Tây chọn sau khi xem ba mức trên cùng bộ thử, nên số có thể hơi đẹp. Nhiều đoạn vẫn hiện thêm ô "Sáo" bên cạnh "Sáo trúc". Nhạc đệm trong các đoạn thử là tiếng máy, và cả bộ thu trong phòng thu, nên bài ngoài đời có thể kém hơn. Bộ đang dùng học lại trên cả 10 người và mọi loại sáo Tây, nên không còn ai để riêng mà đo.

Các đường khác, thử với 2 người chơi chưa nghe:

- Sau khi tách bài: độc tấu 12/12, có nhạc cụ khác chơi cùng 25/29. Báo nhầm 1/76 đoạn của nhạc cụ khác (một đoạn ocarina), 0/20 đoạn đàn tranh và đàn bầu. Tiếng nhạc cụ khác sau khi tách hay giống sáo trúc hơn, nên lượt này nhân điểm sáo trúc với 0,4 (`PART` trong `detectors/yamnet/detector.js`); chỗ nào lượt đầu đã nghe ra thì vẫn giữ.
- Nghe tab: 27/27 đoạn có sáo, báo nhầm 0/14 đoạn của nhạc cụ không phải sáo.
- Dạy thêm một phút sáo của một người khác thì sáo trúc nghe ra 39/40, nhưng sáo Tây bị gọi là sáo trúc 17/40.

Khác với lúc dạy trên trang, bộ có sẵn được bắt phân biệt với sáo Tây.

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

Bản v6 từng ghi sáo flute 20/26 và 21/21, đàn hạc 16/24 và 17/21. Các số đó đo khi nhóm "không phải" chưa có sáo và đàn hạc, nên không đúng với trang. Các số ở mục này đo trước khi có bộ sáo sẵn; từ v9, dạy thêm là học trên bộ sẵn cùng với bản thu của bạn.

## Tệp

- `viet.js`: chấm điểm, học, cất và mở phần đã học.
- `viet.json`: bộ phân loại đàn tranh, đàn bầu và sáo trúc, và số thứ tự các dòng của họ sáo trong `bank.bin` (`kin`).
- `base.bin`: phép rút 1024 số còn 128 số.
- `bank.bin`: các con số của nhạc cụ khác, để lúc học trang biết cái gì không phải, rồi tới 1500 dòng đàn tranh, 1500 dòng đàn bầu và 1500 dòng sáo trúc. Không chứa âm thanh.

## Nguồn tiếng dùng để học

| Nguồn | Dùng cho | Giấy phép |
| --- | --- | --- |
| Versilian Community Sample Library (github.com/sgossner/VCSL), mục Dan Tranh và các nhạc cụ dây, hơi, gõ | Đàn tranh và nhạc cụ khác | CC0 1.0 |
| VSCO 2 Community Edition (github.com/sgossner/VSCO-2-CE) | Nhạc cụ khác | CC0 1.0 |
| FluidR3 GM, Frank Wen | Nhạc cụ khác | MIT |
| GeneralUser GS 1.471, S. Christian Collins | Nhạc cụ khác | Giấy phép GeneralUser GS, cho dùng tự do |

| DanBau-Notes v1.0 (zenodo.org/records/24722656), Hồ T. T. T., Nguyễn T. H. P., Trương T. D., Nguyễn T. Đ., Phạm T. H. N. (2026) | Đàn bầu | CC BY 4.0 |
| CBFdataset v1.2 (zenodo.org/records/5744336), Changhong Wang, Emmanouil Benetos, Elaine Chew | Sáo trúc | CC BY 4.0 |

Với DanBau-Notes, chỉ dùng một phần bản thu (99 bản, 27 phút), đổi sang 16 kHz một kênh rồi rút thành số. Trong kho mã này không có âm thanh của bộ đó.

Với CBFdataset, mỗi bản thu lấy tối đa 75 giây (80 bản, 69 phút), đổi sang 16 kHz một kênh rồi rút thành số. Trong kho mã này cũng không có âm thanh của bộ đó.

Tiếng đàn tranh, đàn bầu và sáo trúc chỉ lấy từ bản thu thật, không dùng tiếng giả lập.
