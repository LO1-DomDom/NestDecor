# NestDecor • kiểm tra gợi ý mua sắm

Chép đè vào thư mục gốc chứa package.json của backend. Dùng lại .env và node_modules đang chạy được. Không có thư viện mới. Backend cần PROVIDER_MODE=live. Trong CMD ở thư mục gốc chạy

```bat
set NESTDECOR_LOG=1
set NESTDECOR_BUDGET_SEARCH=1
set NESTDECOR_REFINE_ANCHORS=1
npm run start:env
```

Tạo một phương án mới. Mỗi lần chạy live hoặc retry có một file logs/plan-*.log riêng, đường dẫn hiện trên CMD backend. Dùng CMD khác tại thư mục gốc để xem lần bắt đầu gần nhất

```bat
node scripts/plan-log.js
```

Có thể truyền đường dẫn file .log cụ thể làm đối số. Lệnh npm run try:plan cũng dùng cùng backend. Bản đã lưu từ trước và chế độ mock không tạo log mới.

## Đọc theo thứ tự

- start, preferences, stage ghi model, giới hạn, thời gian tích lũy ms và thời lượng giai đoạn. gemini.start/end/error phân biệt analysis, screen, selection, refine và ghi số token khi có.
- analysis.output ghi câu tìm ban đầu. query so sánh original và sent. search.start/result ghi truy vấn thực tế cho mỗi lượt initial, recovery và budget. cacheHit=true nghĩa là dùng kết quả cũ trong RAM (10 phút). Khởi động lại backend để xóa cache này.
- search.result ghi thứ hạng theo thứ tự trả về, tiêu đề, giá, nguồn và lý do lọc từng dòng đã xét. Dừng sau 10 ứng viên hợp lệ mỗi truy vấn. returned có thể lớn hơn examined.
- screen.result ghi KEEP, WRONG_USE (sai công dụng), WRONG_TYPE (sai kiểu), PART_ONLY (phụ kiện) hoặc UNCLEAR (chưa xác định). screen.reuse dùng lại đánh giá của cùng mã trong job. Chỉ KEEP mới vào bước tính tiền và danh sách thay món. Thiếu đánh giá sẽ dừng với AI_INVALID_OUTPUT.
- screen.groups cho biết số món và giá sàn từng nhóm trước tìm bổ sung. optimizer.budget ghi mức vượt. optimizer.result và optimizer.rebuild ghi giá, nhóm, mã sản phẩm từng gói. Đối chiếu bằng id p_... thay vì P1, P2 vì mã ngắn chỉ có nghĩa trong từng lượt.
- selection.output ghi mã gói, tiêu chí chính do Gemini báo, ánh xạ mã và thumbnail lỗi. selection.veto ghi món bị loại khi chọn gói. done ghi tổng, giá, vị trí và mã món thay thế. failed ghi giai đoạn, mã lỗi, HTTP hoặc đường dẫn trường lỗi khi có. Khi chạy song song, các truy vấn có thể xong khác thứ tự.
- Nếu query đã đúng nhưng search.result trả món sai, xem nó bị loại ở hàng nào. Nếu món sai vẫn có KEEP, kiểm tra tên và mô tả sản phẩm. Đánh giá trước tối ưu dùng văn bản, lượt chọn gói dùng ảnh khi tải được. Không có bảo đảm sản phẩm luôn đúng.

## Chi phí và dữ liệu

Mỗi lô tối đa 60 ứng viên mới dùng một lần Gemini để kiểm tra công dụng. Các lượt tìm lại có thể phát sinh thêm chi phí. NESTDECOR_BUDGET_SEARCH=0 tắt tìm bổ sung. NESTDECOR_REFINE_ANCHORS=0 tắt dò lại vị trí.

Log bật mặc định khi phát triển cục bộ, tắt mặc định khi NODE_ENV=production và khi chạy kiểm thử. Đặt NESTDECOR_LOG=0 rồi khởi động lại để tắt. File log có một đối tượng JSON mỗi dòng. Không ghi ảnh, prompt gốc, header hay phản hồi API nguyên bản. Có che khóa cấu hình, URL, email và một số mẫu số điện thoại. Query và tiêu đề có thể chứa thông tin riêng, nên xem lại trước khi chia sẻ. Khi bắt đầu job có log, file log NestDecor cũ hơn 7 ngày trong logs được dọn. .gitignore và Pack-NestDecor.bat hiện tại bỏ qua *.log.

## Kiểm thử không dùng quota

```bat
npm test
node --test test/recover.test.mjs test/relevance.test.mjs test/screen.test.mjs
```
