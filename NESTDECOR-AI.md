# NestDecor • Bản tích hợp AI cho backend nhóm

Dùng với LO1-DomDom/NestDecor, main tại 3cf34e2. Chép nội dung gói vào thư mục có package.json của backend. Nếu đang sửa cùng file, lưu thay đổi trước và xem git diff sau khi chép. Không chép vào mobile. Dùng Node 22 hoặc 24 và npm.

## Kiểm tra tại máy

Chạy ở thư mục gốc bằng CMD.

```bat
npm ci
npm test
if not exist .env copy .env.example .env
notepad .env
```

Điền GEMINI_API_KEY, SERPAPI_API_KEY và đặt PROVIDER_MODE=live trong .env. GEMINI_MODEL dùng mặc định của bản riêng, có thể đổi nếu tài khoản không hỗ trợ. Biến môi trường của tiến trình được ưu tiên hơn .env. Không đưa khóa vào mobile, Git, ảnh chụp hay log.

Muốn thử một ảnh JPEG, PNG hoặc WebP tối đa 3 MiB, dùng lệnh dưới sau khi đồng ý gửi ảnh tới Gemini và từ khóa mua sắm tới SerpAPI. Chọn ảnh không có thông tin riêng tư. Có thể phát sinh phí. Lệnh mở server tạm trên loopback, tự upload, poll, in plan rồi tắt. Ngân sách thử là 3 triệu, 1–4 món.

```bat
npm run try:plan -- "D:\Photos\room.jpg" --consent
```

Để chạy API liên tục với .env dùng npm run start:env. Swagger ở http://localhost:3000/docs. npm start dùng biến môi trường có sẵn, mặc định mock nếu chưa đặt PROVIDER_MODE. Dùng chế độ mock để test luồng gián đoạn. Live thiếu khóa sẽ dừng khi khởi động. Không có tự động chuyển sang sản phẩm giả khi live lỗi.

## Thay đổi và lý do

- src/jobs.js giữ xác nhận upload, khóa chống trùng, jobId, trạng thái, polling và retry của nhóm. src/liveAnalysis.js chạy tác vụ thật một lần khi tạo job. Poll chỉ đọc kết quả. Không chạy cả hai backend.
- src/ai/providers.js và observation.js lấy phân tích phòng, danh sách nhu cầu và đánh giá ảnh từ Gemini lần 1. SerpAPI Google Shopping nhận từng truy vấn, không nhận ảnh phòng từ server. Tối đa 3 tìm kiếm đồng thời mỗi job. Cache tìm kiếm trong RAM 10 phút. Gemini lần 2 nhận ảnh, các tổ hợp, metadata và thumbnail khả dụng để chọn và đề xuất vị trí.
- src/ai/optimizer.js, domain.js và pipeline.js dùng lại cách sinh tổ hợp và kiểm tra từ bản riêng. Kiểm tra ID, số món, nhóm bắt buộc, tổng giá và tọa độ trước khi trả kết quả. Giá chưa tính phí giao hàng. Không đảm bảo tối ưu toàn cục.
- src/openapi.yaml bổ sung stage, mã lỗi và result.plan. package.json và lockfile thêm sharp để xử lý ảnh, zod để kiểm tra dữ liệu. src/ai/package.json cho phép giữ ES modules của bản riêng trong backend CommonJS.
- test/jobs.test.js cố định mock. test/optimizer.test.mjs và test/live.test.js kiểm tra thuật toán cùng HTTP qua server thật với phản hồi dịch vụ ngoài giả lập. npm test không chứng minh khóa hay model đang hoạt động.

## Hợp đồng cho mobile

POST /api/analysis-jobs, GET /api/analysis-jobs/{jobId}, POST /api/analysis-jobs/{jobId}/retry giữ nguyên. Base URL không có /api ở cuối. Dùng cùng X-Device-Id. Giữ Idempotency-Key cho cùng lần gửi, đổi khi đổi dữ liệu. Backend đòi consentAcceptedAt trước khi xử lý. Các stage mới searching, optimizing, evaluating vẫn tương ứng trạng thái running.

Khi succeeded, kiểm tra result.source bằng gemini. Dùng result.detectedObjects cho đồ hiện có và result.needs cho nhu cầu. Kế hoạch nằm ở result.plan, gồm selectedBundleId, summary, totalVnd, budgetVnd, warnings và items. Mỗi item có id, title, priceVnd, productUrl, imageUrl, placement. Nếu placement.status là uncertain thì không vẽ marker. Nếu suggested thì anchorX, anchorY tính trên chính vùng ảnh hiển thị, từ 0 đến 1.

## Giới hạn của đợt này

- Phân tích và tạo gợi ý trong cùng job. Nếu người dùng đổi lựa chọn sau phân tích, cần gửi yêu cầu mới. Chưa có bước tạm dừng chờ xác nhận, lưu plan, đổi món hay tích hợp UI. ID sản phẩm live không dùng được với saved-items của catalog tĩnh. GET recommendations cũ vẫn dùng dữ liệu catalog.
- Tối đa một món mỗi nhóm trong 12 nhóm lamp, chair, rug, shelf, plant, curtain, art, storage, cushion, table, mirror, clock. addItems và replaceItems dùng các mã này. keepItems có thể ghi thêm bed, desk... để truyền ngữ cảnh. minItems > 12 báo lỗi, maxItems lớn hơn 12 được giới hạn ở 12. Shopping preference mặc định balanced.
- Job lưu RAM, mất khi khởi động lại. Ảnh được giữ khi xử lý và tối đa 2 phút sau lỗi có thể retry. Tối đa 3 lần chạy mỗi job. Retry có thể gọi lại API tính phí. Giới hạn 8 ảnh đang xử lý hoặc chờ retry. Job hết hạn sau 24 giờ. Các giới hạn này áp dụng trên từng tiến trình.
- Trước khi mở live công khai, cần kiểm soát truy cập và hạn mức chi phí. X-Device-Id do client cung cấp, không xác thực người dùng. Cập nhật nội dung consent và poster vì có gửi ảnh lên cloud.
- README cũ mô tả chế độ mock. Đối chiếu hướng dẫn này khi chạy live. Chưa sửa lỗi build của mobile trên commit gốc.

## Ghi nhận đóng góp

ChatGPT/Codex đã hỗ trợ ghép và chỉnh code từ bản thử nghiệm riêng do Đức cung cấp, viết adapter, schema, test tích hợp và hướng dẫn. Phần ghép mới chủ yếu do AI sinh. Trước khi nộp, nhóm cần rà soát, tự kiểm chứng bằng ảnh thật, ghi rõ thay đổi và người thực hiện trong AI_ASSISTANCE.md và báo cáo theo quy định CO3043. Không coi kết quả mô phỏng là minh chứng đã chạy dịch vụ thật.
