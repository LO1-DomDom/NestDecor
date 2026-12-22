# NestDecor · Chạy ứng dụng

Bản cập nhật cho snapshot 074513400Z. Nếu dùng gói chép đè, giải nén vào thư mục chứa package.json của backend. Thư mục mobile và src trong gói phải trùng với hai thư mục hiện có. Dùng Node 22 hoặc 24 và giữ nguyên .env. Không cần cài thêm thư viện.

## 1. Chạy bản web trên Windows

Dừng hai tiến trình cũ. Với bản đầy đủ cài mới, chạy npm ci trong thư mục gốc và trong mobile, sao chép .env.example thành .env ở thư mục gốc rồi điền khóa Gemini và SerpAPI trên máy. Không đưa khóa vào mobile.

Cửa sổ CMD thứ nhất chạy backend. Chế độ live dùng hạn mức thật khi tạo phương án. Hai lệnh set có hiệu lực trong cửa sổ hiện tại.

```bat
cd /d C:\Users\pc\Downloads\NestDecor
set PROVIDER_MODE=live
set NESTDECOR_PIPELINE=iterative
npm run start:env
```

Cửa sổ CMD thứ hai chạy Expo Web.

```bat
cd /d C:\Users\pc\Downloads\NestDecor\mobile
npm run web -- --clear
```

Tạo phương án mới để xem các cập nhật. Phương án đã lưu giữ nguyên dữ liệu cũ. Chế độ mock chỉ mô phỏng phân tích ảnh. Khi chạy quality hoặc legacy, app vẫn hiển thị giai đoạn mà máy chủ trả về.

Mặc định Web gọi http://localhost:3000 trên cùng máy. Nếu mobile/.env đã đặt EXPO_PUBLIC_API_BASE_URL, giá trị đó được ưu tiên. Không thêm /api. Router dùng src/app/index.tsx và App.tsx. Giữ nguyên index.ts cũ để không ảnh hưởng mã tham chiếu.

## 2. Chạy trên điện thoại Android

Dùng điện thoại và máy phát triển trên cùng Wi-Fi tin cậy. Giữ backend đang chạy, dừng Metro cũ bằng Ctrl+C. Chạy ipconfig rồi chọn IPv4 của Wi-Fi máy tính. Thay IP ví dụ trong CMD dưới đây. Dùng Expo Go tương thích SDK 58 hoặc development build có đủ các module trong package.json.

```bat
cd /d C:\Users\pc\Downloads\NestDecor\mobile
set EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:3000
npx expo start --lan --clear
```

Trên điện thoại mở thử đường dẫn /health của server rồi quét QR Metro. Không dùng localhost của điện thoại để gọi máy tính. Khi phát hành, cấu hình HTTPS công khai trước khi build và kiểm tra trên Android 13 độc lập. Gói này chưa có APK. Các ảnh phòng được xử lý qua cloud khi gửi nên chỉ dùng ảnh được phép và tránh dữ liệu riêng tư.

## 3. Luồng kiểm tra

1. Chọn ảnh, chỉnh ngân sách, phong cách, số lượng 1–12 và nội dung yêu cầu. Chỉ gửi sau khi đồng ý. Đổi ảnh phải xác nhận lại.
2. Xem các nhóm dự kiến sau phân tích. Khi đang tìm, theo dõi nhóm, lượt thử, số mẫu được so sánh, từng món được chọn và số dư. Về trang chủ rồi nhấn Xem tiến trình. Kiểm tra mất mạng khi đang theo dõi job. Tắt rồi mở app để xem bản nháp và tiếp tục job. Nếu server mất job, người dùng cần chủ động gửi lại.
3. Chọn từng điểm hoặc từng chip sản phẩm. Mở danh sách thay thế và so sánh tổng mới. Thử một món vượt ngân sách, kiểm tra nút lưu bị khóa, rồi chọn Về món gốc. Thử bỏ món và khôi phục. Giá tham khảo chưa có phí vận chuyển. Phương án chỉnh tay có thể ít hơn minItems ban đầu. Không cho lưu danh sách trống hoặc vượt ngân sách.
4. Nhấn Lưu, mở lại Đã lưu và kiểm tra ảnh, sản phẩm, giá. Dữ liệu gắn với thiết bị hoặc trình duyệt. Không đồng bộ tài khoản. Lưu nhiều ảnh trên Web có thể đầy bộ nhớ.
5. Xem đồ hiện có và chỉnh yêu cầu. Backend phân tích và gợi ý trong cùng job nên thao tác này cần tạo lại, có thể phát sinh phí. Nhóm desk dùng table khi mua. Giường, nệm và tủ quần áo chưa có nhóm sản phẩm thay thế. Món thay kế thừa điểm tham khảo của món ban đầu.
6. Thử từ chối camera và chọn thư viện trên Android. Kiểm tra file bị mất, khôi phục sau khi hệ điều hành dừng app và lỗi máy chủ trên thiết bị thật. Ghi kết quả quan sát, không dùng kiểm thử mô phỏng thay minh chứng người dùng.

## Phạm vi

Dùng ảnh từ thiết kế A2, giao diện tiếng Việt, Bắc Âu theo API hiện tại, camera hệ thống. Chưa triển khai onboarding và khung ngắm tùy chỉnh. Bản này thay màn hình kiểm thử cũ. Với iterative, mỗi món có tối đa 3 lựa chọn khác do Gemini đề xuất từ kết quả tìm kiếm của nhóm đó. Thay món tại chỗ giữ nguyên vị trí tham khảo và không gọi lại Gemini hay SerpAPI. Nếu backend cũ chưa cập nhật, danh sách thay thế có thể trống.

AI hỗ trợ phần lớn mã giao diện, ghép hook có sẵn và bổ sung phương án thay thế. Khi làm báo cáo, ghi nhận nguồn theo mức thực tế trong AI_ASSISTANCE.md, phân biệt phần có sẵn của nhóm, phần tự chỉnh sửa và kết quả nhóm đã trực tiếp kiểm chứng.
