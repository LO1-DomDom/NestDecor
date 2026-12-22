# NestDecor · Quality

Giải nén nội dung ZIP vào thư mục có package.json của backend bản 040038622Z. Giữ nguyên .env, mobile và node_modules. Chạy trong CMD với PROVIDER_MODE=live và hai khóa API đã có trong .env. Lệnh thử dùng hạn mức thật và gửi ảnh phòng cho Gemini hai lần khi có đủ ứng viên.

~~~bat
cd /d C:\Users\pc\Downloads\NestDecor
set NESTDECOR_PIPELINE=quality
set NESTDECOR_LOG=1
npm run try:plan -- "C:\Users\pc\Downloads\test.png" --consent --preview --prompt "Tạo góc đọc sách cạnh cửa sổ, ghế ngồi lâu thoải mái, đủ ánh sáng buổi tối, màu trung tính và gỗ sáng."
node scripts/plan-log.js
~~~

Để dùng app, dừng backend cũ rồi chạy npm run start:env. Quality là mặc định cho live. Để quay lại luồng cũ, chạy set NESTDECOR_PIPELINE=legacy rồi khởi động lại backend. Các tùy chọn --cheaper, --refine và chế độ benchmark A/B/C chỉ áp dụng cho luồng cũ. Mock, demo và API mobile giữ nguyên.

## Luồng xử lý

1. Gemini xem ảnh phòng, yêu cầu và ngân sách. Model lập ý tưởng, vị trí, truy vấn và độ quan trọng 1–5 của từng nhóm. Các nhóm giữ lại, loại trừ, bắt buộc và thay thế được kiểm tra bằng code.
2. SerpAPI tìm theo nhóm. Mỗi nhóm lấy tối đa 40 kết quả hợp lệ đầu tiên theo thứ tự trả về. Giữ kiểm tra giá VND, tiêu đề, URL, URL ảnh và trùng lặp. Trước khi tải ảnh, thử tính chi phí thấp nhất khi bắt buộc dùng từng món. Chỉ giữ món có thể nằm trong ít nhất một gói thỏa số lượng, ngân sách và các nhóm bắt buộc.
3. Gemini xem lại ảnh phòng, ý tưởng và toàn bộ ứng viên còn lại trong một yêu cầu. Ảnh thu nhỏ được gắn mã, giới hạn cạnh 240 px. Ảnh lỗi hoặc ngoài danh sách host cho phép sẽ được đánh dấu thiếu và đánh giá bằng thông tin chữ. Điểm 0 loại hẳn. Bỏ các mã bị lặp, mất điểm hoặc điểm ngoài miền. Với cùng URL ở nhiều nhóm, ưu tiên nhóm bắt buộc rồi điểm cao hơn. Bước gộp URL có thể bỏ một cách phân nhóm khác.
4. Quy hoạch động tối đa hóa tổng điểm nhân độ quan trọng trên tập còn lại, hòa thì chọn tổng tiền thấp hơn. Mỗi nhóm tối đa một món. Không làm tròn giá. Điểm cộng dồn có thể thiên về gói nhiều món. Gemini đánh giá theo cùng ý tưởng, chưa chấm tương tác từng cặp. Vị trí theo nhóm là ước lượng. Tối đa 5 lựa chọn thay thế cùng nhóm theo ngân sách tại thời điểm tạo gói.

## Đọc log

Xem logs/plan-*.log theo từng job. query và search.result cho biết truy vấn và thứ tự kết quả. quality.design ghi trọng số và tọa độ. quality.feasible ghi các ID bị loại vì ràng buộc. quality.images ghi ảnh thiếu. quality.scores ghi mã số trong prompt, ID sản phẩm, điểm và lý do. quality.optimum ghi lựa chọn, trọng số và tổng điểm. gemini.end ghi thời gian và token khi có dữ liệu. failed ghi giai đoạn và mã lỗi. Log có từ khóa, tên hàng và lý do do AI sinh, nên kiểm tra trước khi chia sẻ. Tắt bằng NESTDECOR_LOG=0. Xóa HTML preview sau khi xem vì có ảnh phòng.

Nếu không đủ ứng viên hợp lệ, hệ thống báo lỗi, không tự giảm số món hoặc tăng ngân sách. Yêu cầu chấm nhiều ảnh có thể tốn token, chạm giới hạn phản hồi hoặc hết thời gian chờ 180 giây. Không tự gọi lại. Kiểm tra offline bằng hai lệnh sau.

~~~bat
npm test
node --test test/quality.test.mjs
~~~
