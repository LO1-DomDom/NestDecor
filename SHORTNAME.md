# NestDecor · Xếp hạng theo mô tả ngắn

Chép đè vào thư mục gốc của NestDecor-20261222-033652061Z.zip. Giữ .env và mobile. Dùng chế độ live và chạy trong CMD ở thư mục gốc.

```bat
set NESTDECOR_PLAN_MODE=A
set NESTDECOR_LOG=1
set NESTDECOR_BUDGET_SEARCH=1
set NESTDECOR_REFINE_ANCHORS=1
npm run start:env
```

Tạo phương án mới trên ứng dụng. Từ CMD khác chạy `node scripts/plan-log.js` để xem log gần nhất. Không cần chạy lại benchmark A/B/C.

## Luồng xử lý

- Gemini tạo shortName ngay khi lọc công dụng. Mục tiêu 5–14 từ, giữ kiểu dáng, chất liệu, màu sắc, vị trí và công dụng nếu tiêu đề có thông tin. Backend kiểm tra từ có trong tiêu đề, nhóm và một số dấu hiệu dễ bị bỏ sót. Đây là kiểm tra từ vựng, không xác minh được mọi quan hệ ngữ nghĩa. Khi thiếu hoặc sai tên, dùng tiêu đề rút gọn và ghi rõ nếu thông tin quá ít. Tên gốc trên ứng dụng giữ nguyên.
- Thuật toán sinh tổ hợp giữ nguyên. Mỗi hàng gửi xếp hạng gồm mã B, tổng VND và các mô tả ngắn. Tất cả tổ hợp hợp lệ đã sinh được đưa vào bảng, không liệt kê toàn bộ tích Descartes.
- Trên 10 gói, thêm một lần gọi Gemini bằng văn bản để chọn 10 mã khác nhau. Không gửi ảnh ở bước này. Từ 10 gói trở xuống, chuyển hết sang bước xem ảnh. Nếu lỗi, thiếu mã, trùng mã hoặc mã lạ, dùng danh sách cũ. Nếu bước xem ảnh loại gói và buộc tính lại, dùng cách chọn cũ để giới hạn số lượt gọi. Khi hết quota, các lượt Gemini sau cũng có thể thất bại.
- Trong log, screen.result ghi tên và nguồn, rerank.pool ghi toàn bộ mapping gói, rerank.top ghi 10 gói cùng tên món, rerank.fallback hoặc rerank.skip giải thích khi không dùng kết quả. Ví dụ B62 có thể được đổi thành bundle_1 khi đứng đầu. Mã B chỉ có hiệu lực trong lần chạy đó.
- Đặt NESTDECOR_RERANK=0 rồi khởi động lại để dùng thuật toán rút gọn cũ. Bước lọc vẫn sinh tên ngắn. Nếu chạy lại benchmark, mỗi nhánh có thể tăng thêm một lần gọi Gemini và chi phí token.
- Kiểm thử riêng bằng `node --test test/shortname.test.mjs`.
