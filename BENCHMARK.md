# NestDecor · Benchmark A/B/C

Chép đè từ thư mục gốc của NestDecor-20261222-031347615Z.zip. Dùng Node 22+ và .env hiện tại với PROVIDER_MODE=live. Không cần chạy server hay cài thêm gói. Chạy từ CMD tại thư mục backend.

```bat
node --env-file=.env scripts/bench-plan.mjs "C:\Users\pc\Downloads\test.png" --consent
```

Mặc định dùng prompt góc đọc sách, 3 triệu, 4–6 món, tối giản. Có thể thêm --prompt "..." --budget 3000000 --min 4 --max 6 --style minimalism. Chỉ chạy với ảnh được phép gửi lên Gemini. Các truy vấn tìm sản phẩm được gửi đến SerpAPI. Lệnh dùng quota thật.

## Quyết định cho BTL

Giữ A mặc định. Đây là cách đã chạy được trong bản demo và tránh thêm khâu tải ảnh trước khi tối ưu. Chỉ đổi khi B hoặc C cải thiện rõ sản phẩm thực tế. Muốn chạy B trong app, dùng set NESTDECOR_PLAN_MODE=B ở CMD backend trước npm run start:env. Thay B bằng A hoặc C để đổi. Không chỉnh mobile.

| Cách | Giới hạn mỗi nhóm sau lọc cơ bản | Gemini lọc công dụng |
|---|---:|---|
| A | 10 | Văn bản |
| B | 10 | Văn bản + thumbnail LOW |
| C | 40 | Văn bản + thumbnail LOW |

Một lần phân tích ảnh phòng và một truy vấn mỗi nhóm. C lấy tối đa 40 kết quả hợp lệ từ trang hiện có, không gọi thêm trang. Mỗi nhánh tự tải thumbnail, dùng lại trong cùng nhánh. Lọc theo lô tối đa 60 món, mỗi ảnh gắn mã riêng. Thiếu ảnh thì dùng văn bản. Cả ba đều dùng ảnh phòng và ảnh sản phẩm khi chọn gói cuối, cùng thuật toán optimizer và kiểm tra ngân sách. Benchmark tắt tìm bổ sung, dò lại vị trí và không thay .env. Có thể chọn lại gói một lần nếu Gemini loại món trong gói. Với 5 nhóm đủ 200 ứng viên, thông thường 5 truy vấn SerpAPI và 10 lượt Gemini tổng cộng. Dừng khi gặp 429.

## Đọc kết quả

Đường dẫn Report trỏ tới HTML cục bộ trong thư mục tạm. Mở để xem ảnh từng món, giá, vị trí. Chỉ chứa thumbnail sản phẩm, không có ảnh phòng. Xóa sau khi xem. Log chi tiết trong logs/plan-...-benchmark-....log trừ khi tắt ghi log. Nhận diện từng nhánh bằng mode. Nội dung truy vấn có thể riêng tư.

- n là số ứng viên, img là số thumbnail gửi lúc lọc, kept là số được giữ, veto là tổng lượt bị loại ở bước chọn gói.
- seconds, calls, input, output tính riêng từng nhánh từ lọc đến kết quả, chưa cộng phần chung in trước bảng. calls đếm phản hồi Gemini thành công. Khi lỗi, số đo có thể thiếu.
- screenInput chỉ tính input lúc lọc. imageTokens là token ảnh ở bước lọc nếu API có trả chi tiết. Dấu gạch ngang nghĩa là không có số đo.
- markers là số điểm đặt đề xuất. VND là tổng chưa tính phí vận chuyển. Nếu error có giá trị thì không dùng giá 0 để so sánh.
- Kiểm tra bằng mắt món đúng công dụng và phong cách trước khi so thời gian hoặc token. Một lần chạy không đo được độ chính xác tổng quát. Không tự bật chế độ tốn quota sau benchmark.

Kiểm thử offline bằng node --test test/bench-plan.test.mjs. Số đo mô phỏng không đại diện tốc độ hay chất lượng API.
