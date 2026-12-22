# NestDecor – Chọn lần lượt theo độ phù hợp

Xem [MOBILE-START.md](MOBILE-START.md) để khởi động ứng dụng. Backend live dùng iterative theo mặc định. Bản cập nhật giữ nguyên thứ tự, ngân sách dự phòng, số truy vấn và điều kiện dừng.

Thử trong CMD với PROVIDER_MODE=live và khóa Gemini, SerpAPI trong .env. Đây là lệnh dùng hạn mức thật. Ảnh phòng được gửi cho Gemini lúc phân tích, trong từng lượt chọn có ứng viên và khi định vị.

~~~bat
cd /d C:\Users\pc\Downloads\NestDecor
set NESTDECOR_PIPELINE=iterative
set NESTDECOR_LOG=1
npm run try:plan -- "C:\Users\pc\Downloads\test.png" --consent --preview --prompt "Tạo góc đọc sách cạnh cửa sổ, ghế ngồi lâu thoải mái, đủ ánh sáng buổi tối, màu trung tính và gỗ sáng."
node scripts/plan-log.js
~~~

## Quy tắc

1. Gemini xem ảnh phòng, lập ý tưởng và xếp thứ tự nhóm theo tầm quan trọng. Backend đưa nhóm bắt buộc lên trước, giữ thứ tự Gemini trong mỗi mức. Có thể thêm --required chair,lamp để ưu tiên hai nhóm này. Mỗi nhóm được thử tối đa hai lần.
2. Gemini ước tính khoản dự phòng cho các nhóm cần mua tiếp và tạo ba truy vấn. SerpAPI tìm song song, lần lượt tối đa 13, 14 và 13 ứng viên. Backend loại mã trùng, sản phẩm đã chọn và giá vượt số dư sau dự phòng. Mỗi lượt Gemini nhận ảnh phòng gốc, mô tả, sở thích, đồ hiện có, ảnh và thông tin món đã chốt, các lượt bỏ qua, nhóm còn lại, số tiền còn lại và ứng viên. Ảnh sản phẩm không tải được sẽ có hasPhoto=false. Không dựng lại ảnh phòng đã trang trí.
3. Chọn một món phù hợp hoặc trả null. Gemini đề xuất truy vấn cho nhóm kế tiếp và tối đa ba món thay thế. Phân loại số lượng bán theo tiêu đề. Chỉ nhận SINGLE. Backend lấy giá và URL từ dữ liệu tìm kiếm. Không có điểm số, duyệt tổ hợp hay quay lui. Có thể chi hết số tiền còn lại cho một món. Không thể xác minh uy tín người bán hoặc giá tại trang thanh toán từ kết quả tìm kiếm.
4. Nếu lượt đầu không có ứng viên trong số dư hoặc Gemini không chọn được món hợp lệ, Gemini tạo truy vấn khác cho cùng nhóm dựa trên lý do thất bại và bối cảnh phòng. SerpAPI tìm lại một lần. Chỉ khi cả hai lượt thất bại mới tính một lần trượt. Có món thì đặt lại bộ đếm. Dừng sau hai lần trượt liên tiếp, khi đủ số tối đa, hết ngân sách hoặc hết danh sách. Lỗi dịch vụ hay mã sản phẩm không tồn tại được báo riêng. Nếu không chọn được món nào, trả NO_SUITABLE_BUNDLE. Nếu thiếu số tối thiểu hoặc nhóm bắt buộc, trả phương án một phần có ghi rõ phần thiếu. Không thêm hàng kém phù hợp để đủ số.
5. Chốt danh sách rồi mới gửi Gemini ảnh phòng và đúng những món đã chốt để định vị. Marker là gợi ý 2D. Nếu định vị lỗi, giữ danh sách mua và để vị trí chưa xác định. Các lựa chọn thay thế cùng nhóm vẫn phải qua bước lọc ban đầu. Sau khi mua các món tiếp theo, một lựa chọn thay thế có thể làm tổng vượt ngân sách. App hiển thị số vượt, cho phép thử và khôi phục. Không lưu được danh sách rỗng hoặc vượt ngân sách. Không có lượt gọi dịch vụ riêng cho việc so sánh hay thay món.

## Tiến trình trên mobile

App hỏi trạng thái qua GET /api/analysis-jobs/{jobId} khi mở ứng dụng, thường mỗi 2 giây. elapsedMs là thời gian của lần chạy hiện tại. Sau khi phân tích ảnh, progress chứa nhóm hàng theo thứ tự, nhóm đang xử lý, lượt thử, số phản hồi tìm kiếm hoặc mẫu đang so sánh, nhóm đã bỏ qua, món đã chọn và số dư. Các bước ngắn có thể kết thúc giữa hai lần cập nhật. Mỗi phản hồi chứa toàn bộ danh sách đã chọn tính đến thời điểm đó. Chỉ kết quả cuối có vị trí và các món thay thế. Khi mất mạng, app giữ thông tin mới nhất và tiếp tục kiểm tra khi có mạng nếu phiên còn hiệu lực.

## Kiểm tra

Log iter.order ghi thứ tự. iter.round ghi mã ứng viên theo thứ tự C1, C2… iter.images ghi số ảnh. iter.decision ghi ID thật, lý do, số dư và số lần trượt liên tiếp. iter.locked ghi lý do dừng và danh sách cuối trước gemini.start loại placement. Xóa HTML preview có ảnh cá nhân sau khi xem.

Kiểm thử không gọi dịch vụ bằng node --test test/iterative.test.mjs. Để đối chiếu luồng cũ, đặt NESTDECOR_PIPELINE=quality cho Knapsack hoặc legacy cho bản cũ hơn rồi chạy lại. Các cờ --refine và --cheaper không điều khiển iterative.
