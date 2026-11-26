# Quản trị web FREE.A: prompt và hướng dẫn cho agent

Tài liệu này dành cho mọi phiên Claude (chat, Cowork) làm việc với trang bán hàng FREE.A. Đọc trước khi sửa trang.

## 1. Trang nằm ở đâu

- Trang bán hàng kiêm quản trị (từ 20/11/2026): https://free-a.onrender.com, chạy trên Render (máy chủ Node, dữ liệu trong Postgres). Mã nguồn: repo `papaji-droid/feelia-web`, xem README.
- Trang quản trị sản phẩm mở bằng đuôi `#quan-tri`, trang quản lý đơn hàng ở `/admin`. Đăng nhập bằng mật khẩu quản trị (biến `ADMIN_PASSWORD` trên Render).
- Bản cũ trên claude.ai (https://claude.ai/artifact/CaoC55EGrg7Sv3QH2Dik4p) không còn dùng; dữ liệu ban đầu đã được chép sang máy chủ mới.
- Phòng thử đồ 3D: tạm ngưng theo yêu cầu chủ shop (14/11/2026). Đã gỡ link khỏi trang bán hàng. Không gắn lại khi chưa được yêu cầu.
- Trang tự lưu phiên bản mới mỗi khi chủ shop bấm Lưu. Trước khi sửa mã trang, luôn đọc bản đang chạy và giữ nguyên khối `store` và `media` của bản đó (sản phẩm và ảnh chủ shop đã thêm).

## 2. Prompt đã dùng để dựng trang quản trị

> Bạn là lập trình viên của shop thời trang nữ FREE.A. Hãy thêm trang quản trị vào chính trang bán hàng, mở bằng địa chỉ #quan-tri, chỉ người có quyền sửa trang mới thấy.
> 1. Một nguồn dữ liệu duy nhất: sản phẩm, giá, size, màu, mã giảm giá và thông tin shop nằm trong một khối dữ liệu ở đầu trang. Trang bán hàng chỉ đọc từ khối này.
> 2. Sản phẩm: thêm, sửa, tạm ẩn, xóa. Mỗi món có mã, tên, danh mục, giá, giá khi giảm, size, màu, chất liệu, mô tả, nhãn và ảnh.
> 3. Cửa hàng: tên, dòng thông báo, câu tiêu đề, số điện thoại, Zalo, giờ làm việc, phí giao hàng, mức miễn phí giao hàng, ngày hết giảm giá, ảnh bìa.
> 4. Mã giảm giá: thêm, sửa, xóa. Giảm theo phần trăm hoặc miễn phí giao hàng, có đơn tối thiểu.
> 5. Sửa là bản nháp. Chỉ khi bấm "Lưu và đưa lên web" khách mới thấy. Có nút bỏ thay đổi.
> 6. Dùng tốt trên điện thoại, giữ đúng màu và phông của FREE.A.
> 7. An toàn: chữ nhập vào luôn hiển thị dạng văn bản. Kiểm tra tên, giá, size trước khi nhận.
> 8. Để agent làm việc được: mỗi sản phẩm một dòng dữ liệu, có số phiên bản rev, kèm tài liệu hướng dẫn.
> Không làm: thanh toán online, tự nhận đơn, đánh giá giả.

## 3. Prompt công cụ gán logo lên ảnh sản phẩm

> Mỗi ảnh sản phẩm thêm vào cửa hàng FREE.A phải tự động:
> 1. Cắt khung 4:5 giữ trọn người mẫu (cập nhật 20/11/2026, xem mục 4c): nhận diện người, không bao giờ cắt đầu; người toàn thân không vừa khung thì nới nền hai bên; ảnh không có người thì cắt quanh bộ đồ như cũ.
> 2. Tìm chỗ đặt logo đẹp nhất: nền phẳng nhất, không che bộ đồ, mặt, tay chân, không đè lên chữ có sẵn, ở gần người mẫu, ưu tiên đường một phần ba và góc trên hoặc dưới.
> 3. Chọn màu logo: giữ màu vàng đồng gốc nếu đủ tương phản với nền. Nếu không, dùng màu kem trên nền tối, nâu đậm trên nền sáng. Nền rối thì thêm bóng mờ.
> 4. In đúng logo FREE.A (chữ FREE.A có chim, BY THUÝ AN, STYLING STUDIO). Cỡ mặc định 34% bề ngang ảnh. Có kiểu chỉ chữ FREE.A.
> 5. Lưu bản gốc đã cắt và bản đã gán logo, để dời logo về sau không mất chất lượng.
> 6. Xóa chữ thừa: người dùng tô lên chữ, trang tự dò đúng nét chữ trong vùng tô (không xóa cả vùng), tính ngược ra màu gốc hoặc để AI vẽ lại đúng các nét đó, có hoàn tác.
> 7. Có nút gán lại logo cho mọi ảnh khi đổi logo, kiểu hoặc cỡ.
> 8. Tốc độ: phần xử lý dưới 0,1 giây mỗi ảnh. Thời gian còn lại là tải ảnh lên kho.
> Watermark có sẵn chỉ được xóa theo mục 4b, với ảnh nhà sỉ đã cho phép dùng.

## 4. Nhập hàng loạt: gom ảnh thành sản phẩm

Trang không đoán được ảnh nào thuộc món nào hay giá bao nhiêu chỉ từ hình. Thông tin phải đi kèm theo một trong ba cách sau (dùng kết hợp được). Quản trị, Sản phẩm, nút **Nhập hàng loạt**. Trang luôn cho xem trước kết quả gom trước khi tạo.

1. **Mỗi món một thư mục** (trên máy tính): tên thư mục là tên món, có thể kèm giá, ví dụ `Váy lụa 389k/1.jpg, 2.jpg`. Chọn thư mục mẹ.
2. **Tên file chung có số thứ tự**: `SP001-1.jpg`, `SP001-2.jpg`, `SP002-1.jpg`. Có thể ghi tên và giá trong tên file: `vay-hoa-nhi-459k-1.jpg`. Phần trước số thứ tự cuối cùng là khóa gom ảnh.
3. **Bảng giá** (file .xlsx, .csv hoặc dán từ Excel, Google Sheets). Dòng đầu là tên cột. Cột trang hiểu: Mã, Tên, Giá, Giá giảm, Size, Màu, Danh mục, Chất liệu, Mô tả, Ảnh. Dòng khớp với ảnh khi: Mã trùng mã trong tên file (SP001), hoặc cột Ảnh ghi tên file của món đó (`DSC_77.jpg, DSC_78.jpg`).

Quy tắc khác:
- Giá đọc được: `459k`, `459.000`, `459.000đ`, `459000`.
- Món chưa có giá được tạo ở trạng thái ẩn.
- Mã trùng với sản phẩm đã có: không tạo món mới, mà thêm ảnh vào món đó và cập nhật các cột có trong bảng. Dùng để bổ sung ảnh hoặc đổi giá hàng loạt.
- Ảnh tên do máy ảnh đặt (IMG_1234.jpg) không gom được, mỗi ảnh thành một món riêng.
- Dòng trong bảng không có ảnh khớp thì chưa tạo, trang liệt kê để kiểm tra.
- Mỗi món tối đa 8 ảnh, ảnh đầu là ảnh chính.

### Prompt Cowork chuẩn bị hàng từ Zalo

> Quy trình chuẩn bị hàng FREE.A từ Zalo. Chỉ đọc, không đăng bài, không nhắn tin, không xóa gì trên Zalo.
> 1. Mở chat.zalo.me đang đăng nhập sẵn trong Chrome. Chưa đăng nhập thì dừng và báo tôi.
> 2. Đọc Nhật ký. Mỗi bài đăng có ảnh quần áo là một sản phẩm. Đánh mã theo thứ tự SP001, SP002…
> 3. Lưu ảnh của mỗi bài vào D:\Feelia\nhap-hang\<tên nhà sỉ>\ với tên SP001-1.jpg, SP001-2.jpg… đúng mã của bài đó. Mỗi nhà sỉ một thư mục riêng: nhập cùng lúc nhiều ảnh của một nhà sỉ thì trang so các ảnh với nhau, xóa watermark chính xác hơn.
> 4. Tạo D:\Feelia\nhap-hang\bang-gia.csv, cột: Mã, Tên, Giá, Giá giảm, Size, Màu, Danh mục, Mô tả. Lấy giá, size, màu từ chữ trong bài. Không có thì để trống, không tự đoán giá.
> 5. Báo lại: số bài, số ảnh, những mã còn thiếu giá, ảnh của nhà sỉ nào.
>
> Sau đó chủ shop mở Quản trị, Nhập hàng loạt, chọn ảnh của từng nhà sỉ và file bang-gia.csv, để bật ô "Tự tìm và xóa watermark", xem trước rồi bấm nút.

## 4b. Tự tìm và xóa watermark có sẵn

Chủ shop xác nhận (15/11/2026): ảnh lấy từ các cửa hàng sỉ mà shop nhập hàng, đã được họ đồng ý cho dùng. Lưu ý đã báo chủ shop: được dùng ảnh chưa chắc là được xóa watermark, nên ưu tiên xin nhà sỉ bộ ảnh gốc không logo.

### Cách làm (viết lại 26/11/2026, mã ở `src/imgtools.js`)

Bản 20/11 học "mẫu" bằng cách so nhiều ảnh: điểm nào giống nhau trên mọi ảnh thì coi là watermark. Với ảnh thật của nhà sỉ (nhiều ảnh chụp cùng một buổi, cùng phông, cùng người mẫu) thì cả phông nền và người mẫu cũng giống nhau, nên trang tô đỏ khắp ảnh và xóa hỏng. Bản mới tìm trên **từng ảnh**, chỉ coi chữ, ký hiệu, nhãn **chèn thêm** là watermark:

1. **Dò vùng có chữ** bằng AI PP-OCRv5 (PaddlePaddle, giấy phép Apache 2.0, 4,8 MB) ở hai cỡ ảnh, bắt cả chữ nhỏ lẫn chữ to, chữ viết tay.
2. **Tách đúng từng nét** trong mỗi vùng: tìm màu chữ (nét chữ là thứ "lạ" so với nền quanh vùng), lấy ruột nét gần đúng màu chữ, đi theo nét mảnh và viền khử răng cưa, thêm quầng làm nét và vệt nén JPEG quanh chữ (tới 6 điểm). Nhãn nền đặc (như mã hàng "Sn177" trên miếng trắng) thì xóa cả miếng nhãn; hình màu dính liền chữ (lá cờ, biểu tượng) xóa cùng chữ. Không xóa cả khung chữ nhật.
3. **Phân biệt watermark với chữ thật trong ảnh**: watermark có màu "tinh khiết" (trắng hoặc đen gần tuyệt đối, hoặc màu rực đồng đều), mép sắc, nhiều nét rời. Chữ in trên áo, nhãn móc treo, logo trên giày túi, biển hiệu thì màu ngả theo ánh sáng nên được giữ lại. Chữ nằm trên người mẫu cũng giữ lại.
4. **Nhập nhiều ảnh một lúc**: trang dò hết cả lô trước, rồi ghép các vùng giống hệt nhau giữa các ảnh (cùng một watermark của nhà sỉ, kể cả khi mỗi ảnh đặt một chỗ). Watermark lặp lại được xóa chắc chắn hơn, và trang lấy hình nét chung của cả nhóm: bỏ phần dính vào vật thật ở từng ảnh (chao đèn, khe đá), bù nét mảnh mà ảnh nền rối không bắt được.
5. **Vẽ lại nền** dưới nét chữ: nền trơn (tường, trời, phông studio) thì nội suy mịn và rắc hạt nhiễu giống ảnh; nền có kết cấu (gạch lát, đá, ren, sàn gỗ) do AI LaMa vẽ lại (Suvorov và cs., WACV 2022, giấy phép Apache 2.0, bản nén 37 MB), giỏi nối tiếp đường thẳng và hoa văn lặp. Không chạy được LaMa thì dùng MI-GAN, cuối cùng là vá mảng PatchMatch.
6. Mô hình AI chạy ngay trong trình duyệt bằng onnxruntime-web: máy có card đồ họa hỗ trợ WebGPU thì chạy trên card, không thì chạy CPU. Tải một lần từ HuggingFace, có kiểm tra mã băm SHA-256, trình duyệt lưu lại.

Khung Chỉnh ảnh, chế độ Tô để xóa chữ: nút **Tìm chữ trên ảnh** tô sẵn các watermark chắc chắn, khoanh vàng các chỗ chữ khác (để chủ shop tự quyết). Khi tô tay, trang chỉ xóa nét của các dòng chữ trong vùng tô (đèn, cột, vật thật trong vùng tô giữ nguyên); vùng tô không có chữ rõ (logo hình) thì xóa cả vùng tô.

Thử trên 14 ảnh thật của chủ shop (26/11/2026), 4 nhà sỉ: chữ viết tay "Mây" góc trên trái; "SN SHINENY STORE 🇻🇳 5937" chữ đậm góc dưới phải trên sàn gạch kẻ ron; "Y JIA STUDIO 2026 new winter" giữa ảnh, mỗi ảnh một chỗ, đè lên ren; "SIX NICE" chữ có chân trên trời, tường, vòm đá; nhãn mã hàng "Sn183", "Sn177". Kết quả: xóa đủ 33 chỗ watermark trên 14 ảnh, giữ nguyên 16 chỗ chữ khác (chữ "Y·JIA" in trên áo thun, nhãn móc treo, logo Chanel trên giày, biển "A", cúc áo), không đụng tới người mẫu. Ron gạch, vòm đá, ren được vẽ nối liền. Nhập 14 ảnh mất khoảng 53 giây trên máy có card đồ họa (dò cả lô khoảng 20 giây, xóa và vẽ lại khoảng 1 giây mỗi ảnh, còn lại là cắt khung, gán logo, tải lên).

### Giới hạn

- Phần nền dưới chữ do AI vẽ lại là phỏng đoán hợp lý, không phải ảnh gốc thật. Ảnh gốc không logo từ nhà sỉ vẫn đẹp nhất.
- Watermark dạng hình thuần (logo không có chữ), chữ rất mờ (độ đục thấp) hoặc chỉ có ở một ảnh và không đủ "tinh khiết" thì trang chỉ khoanh vàng, không tự xóa: mở ảnh, tô lên rồi bấm Xóa chữ trong vùng tô.
- Chữ in trên sản phẩm mà trắng hoặc đen tuyệt đối, sắc nét, lặp lại y hệt trên nhiều ảnh (ví dụ ảnh trải phẳng một áo thun in chữ chụp cùng góc) có thể bị coi là watermark. Thấy vậy thì nhập lại ảnh đó với ô Tự tìm và xóa watermark tắt.
- Lần đầu dùng cần mạng để tải khoảng 50 MB mô hình. Máy không có WebGPU thì chạy CPU, chậm hơn: khoảng 5 giây cho mỗi chỗ cần vẽ lại.
- Mẫu xóa watermark kiểu cũ (`wm` trong dữ liệu) không còn dùng; trang quản trị có nút xóa để giải phóng kho ảnh.

## 4c. Cắt khung 4:5 giữ trọn người mẫu

Bản cũ chọn khung theo độ nổi bật nên hay cắt mất đầu ở ảnh dọc cao. Bản mới (20/11/2026):

1. Nhận diện người bằng MediaPipe (EfficientDet-Lite0 của Google, giấy phép Apache 2.0), chạy trong trình duyệt, khoảng 0,1 giây mỗi ảnh. Bỏ qua người nhỏ phía sau (khán giả), giữ những người đủ lớn.
2. Không bao giờ cắt đầu: khung luôn chứa đỉnh đầu và chừa khoảng trống phía trên.
3. Ảnh dọc cao hơn 4:5 mà người toàn thân không vừa: nới nền hai bên (tối đa 22% bề ngang). Nền nới thêm do AI vẽ tiếp rồi làm mờ dần như xóa phông; không có AI thì soi gương nền rồi làm mờ. Nới tối đa vẫn không đủ thì mới cắt bớt phía chân.
4. Người nhỏ trong ảnh: phóng vào cho người chiếm khoảng 90% chiều cao, nhưng không phóng quá 1,25 lần.
5. Không thấy người (ảnh trải phẳng quần áo, không có mạng): cắt theo độ nổi bật như cũ.

## 5. Cấu trúc trang

Máy chủ (`server/`) dựng trang mỗi lần có người mở, từ các phần trong `src/` và dữ liệu trong cơ sở dữ liệu:

1. Khối `<script type="application/json" id="store">`: toàn bộ dữ liệu cửa hàng (bảng `meta` và `products`).
2. CSS (`src/base.css`, `src/admin.css`), khuôn giao diện (`src/tpl.html`).
3. Khối `id="media"` chứa ảnh bìa và logo dạng base64, rồi mã chạy trang (`src/app.js`).
4. Ảnh sản phẩm (và ảnh mẫu watermark kiểu cũ, nếu còn) nằm trong kho ảnh (bảng `assets`), gọi bằng `/_blob/<id>`.
5. `src/imgtools.js` (tự tìm và xóa watermark, AI vẽ lại nền, nhận diện người, cắt khung): phục vụ ở `/imgtools.js`, chỉ trang quản trị tải khi cần. Mô hình AI tải từ HuggingFace và Google (có kiểm tra mã băm), dự phòng ở `/models/<tên file>` nếu đặt file vào thư mục `models/`.

Khối `store` có dạng, mỗi mục một dòng:

```
{"v":1,"rev":2,
"shop":{...},
"brand":{"st":"f","sz":34},
"wm":[],
"vouchers":[
{"code":"FREEA10","pct":10,"max":50000},
{"code":"FREESHIP","ship":1,"min":199000}
],
"looks":[
{"name":"Đi làm thanh lịch","ids":[4,7],"off":10}
],
"products":[
{"id":1,"sku":"SP001","name":"...","cat":"Váy","shape":"dress","price":459000,"sale":369000,"sizes":["S","M","L"],"colors":[["Nâu mocha","#9a7459"]],"mat":"...","desc":"...","tag":"Mới","photos":[{"s":"a:<id>","o":"a:<id>","m":{...}}]},
...
]}
```

Ý nghĩa các trường:

- `shop`: name, by, title (tên trên tab trình duyệt), desc, phone, zalo (https), hours, shipFee, freeShip, saleEnd (hết giờ này giá giảm tự tắt), tryon (để trống, phòng thử đồ đang tạm ngưng), bank, notice (dòng thông báo trên cùng), headline, intro.
- `brand`: cài đặt logo trên ảnh. st là "f" (logo đầy đủ) hoặc "s" (chỉ chữ FREE.A). sz là cỡ logo theo % bề ngang ảnh, từ 18 đến 60.
- `wm`: mẫu xóa watermark kiểu cũ (học từ nhiều ảnh), không còn dùng từ 26/11/2026 vì trang tự tìm watermark trên từng ảnh. Giữ lại để chủ shop xóa trong mục Cửa hàng (giải phóng ảnh mẫu trong kho). Agent không thêm mẫu mới.
- `vouchers`: code (chữ hoa và số), pct (% giảm) và max (giảm tối đa), hoặc ship:1 (miễn phí giao hàng); min là đơn tối thiểu.
- `looks`: bộ phối sẵn. ids là mã sản phẩm, off là % giảm khi mua cả bộ. Bộ nào có sản phẩm bị ẩn hoặc xóa sẽ tự ẩn.
- `products`: id (số, không trùng), sku (mã sản phẩm, không trùng, dùng khi nhập hàng loạt), name, cat, shape (kiểu hình minh họa khi chưa có ảnh), pat, price, sale (phải nhỏ hơn price), sizes, colors, mat, desc, tag, hidden:true (tạm ẩn), photos (tối đa 8 ảnh, ảnh đầu là ảnh chính). Mỗi ảnh: s là bản đã gán logo, o là bản gốc đã cắt (đã xóa watermark nếu bật Tự tìm và xóa watermark khi nhập), m là vị trí logo (x, y, w theo tỉ lệ ảnh; v, vm màu logo; st kiểu; a=1 nếu vị trí tự động). Sản phẩm đứng trước hiện trước.

## 6. Cách agent sửa dữ liệu

1. Chỉ đọc phần đầu trang (khoảng 60 dòng đầu, nhiều hơn nếu có nhiều sản phẩm). Không đọc cả trang: khối ảnh và mã ở cuối rất nặng.
2. Sửa bằng cách thay đúng dòng cần đổi trong khối `store`. Giữ mỗi mục một dòng, JSON phải hợp lệ, dấu phẩy cuối dòng đúng chỗ.
3. Mỗi lần sửa, tăng `"rev"` thêm 1 trong cùng lần lưu, để bản nháp đang mở ở máy khác không ghi đè nhầm.
4. Không sửa khối `media`, CSS, khuôn giao diện hay mã chạy trang khi chỉ cần đổi dữ liệu.
5. Ảnh sản phẩm: chỉ thêm qua trang quản trị (Thêm ảnh hoặc Nhập hàng loạt). Agent không tự sửa trường `photos` và không chèn ảnh lấy từ nơi khác.
6. Trang đang công khai: lưu xong là khách thấy ngay. Kiểm tra kỹ trước khi lưu, và báo lại cho chủ shop đã đổi gì.

## 7. Việc nào cần chủ shop duyệt

- Cần duyệt trước: đổi giá, tạo hoặc sửa mã giảm giá, xóa sản phẩm, đổi số điện thoại, Zalo, thông tin chuyển khoản, đổi phí giao hàng, dọn kho ảnh, nhập ảnh của nhà sỉ mới có watermark.
- Được làm rồi báo lại: sửa lỗi chính tả, viết lại mô tả, đặt tên và danh mục cho sản phẩm vừa nhập (vẫn để ẩn), sắp xếp lại thứ tự, chuẩn bị ảnh và bảng giá cho Nhập hàng loạt.
- Không bao giờ làm: đánh giá giả, số lượt bán giả, dùng ảnh của shop khác, xóa watermark trên ảnh không phải của nhà sỉ đã cho phép, tự đoán giá, thu thập thông tin thanh toán của khách.

## 8. Phân việc theo phòng

- Sản phẩm: chuẩn bị ảnh và bảng giá (mỗi nhà sỉ một thư mục), nhập hàng loạt, đặt tên, giá, size cho sản phẩm mới, bộ phối sẵn.
- Marketing: dòng thông báo, câu tiêu đề, mã giảm giá (sau khi duyệt), ngày hết giảm giá, kiểu và cỡ logo trên ảnh.
- CSKH: nội dung trả lời tự động và câu hỏi hay gặp (hiện nằm trong mã chạy trang, sửa cần CEO làm).
- Tài chính: đề xuất giá, phí giao hàng, mức miễn phí giao hàng.

## 9. Giới hạn hiện tại

- Đơn hàng lưu vào cơ sở dữ liệu, xem ở `/admin`; khách vẫn gửi nội dung đơn qua Zalo để shop xác nhận. Chưa có báo đơn mới qua email hay Zalo.
- Chưa có thanh toán online, quản lý kho hàng, tên miền riêng.
- Kho ảnh tối đa 5000 file. Mỗi ảnh sản phẩm dùng 2 file, nên chứa được khoảng 2500 ảnh. Sau khi gán lại logo hàng loạt, bản cũ thành ảnh thừa: dọn bằng nút trong mục Cửa hàng.
- Tự xóa watermark chạy khi nhập hàng loạt. Ảnh đã nhập trước đó thì mở khung Chỉnh ảnh, Tô để xóa chữ, bấm Tìm chữ trên ảnh (một ảnh lẻ không có ảnh khác để so, nên chữ chưa chắc chắn chỉ được khoanh vàng để chủ shop tự tô).
- Logo đang dùng được dựng lại từ ảnh bìa (chữ FREE.A và chim lấy từ ảnh, hai dòng chữ nhỏ gõ lại bằng phông Montserrat). Khi có file logo gốc PNG nền trong suốt, thay ở mục Cửa hàng, Đổi logo.
- 12 sản phẩm ban đầu là mẫu thử có hình minh họa, giá và bảng size do Claude đề xuất, chờ chủ shop thay bằng hàng thật.
