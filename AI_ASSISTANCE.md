# AI Assistance Disclosure — NestDecor (L01_DomDom)

Tài liệu này khai báo việc sử dụng công cụ AI trong quá trình phát triển dự án **NestDecor** (CO3043 – Assignment 3), tuân thủ quy định khai báo minh bạch theo từng module/file.

## Thang mức độ sử dụng AI
- **L0:** Không sử dụng AI (sinh viên tự thiết kế và viết hoàn toàn).
- **L1:** Hỗ trợ nhẹ (giải thích khái niệm, rà lỗi chính tả/cú pháp, gợi ý kiểm thử).
- **L2:** Hỗ trợ một phần (sinh đoạn mã mẫu/khung cấu trúc; sinh viên tự chỉnh sửa, tích hợp và kiểm chứng).
- **L3:** Sinh phần lớn nội dung/mã nguồn (sinh viên định hướng kiến trúc, rà soát bảo mật/logic và kiểm thử kỹ trước khi giữ lại).

## Bảng khai báo theo module

| Thành phần / Đường dẫn | Mô tả | Mức AI | Phần sinh viên tự làm & kiểm chứng | Phụ trách | Commit / PR liên quan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `src/` (Analysis jobs contract) | Thiết kế & cài đặt `jobId`, `Idempotency-Key`, retry và `bootId` xử lý cold-start | L2 *(cập nhật nếu khác)* | Rà soát mã lỗi (`429`/`504`), kiểm thử tạo job trùng và hành vi restart trên Render | Thịnh | `097653b` |
| `mobile/src/types/draft.ts` | Định nghĩa schema `RoomDraft` (kèm `consentAccepted`, `consentTimestamp`, `imageMissing`, `step`, `jobId`, `idempotencyKey`) | L2 | Điều chỉnh trường dữ liệu khớp với flow A2 và backend contract | Bảo | *(điền commit sau khi push)* |
| `mobile/src/services/draftStorage.ts` | Copy ảnh ra khỏi cache sang `documentDirectory`, xóa ảnh cũ, kiểm tra file tồn tại khi khôi phục | L2 | Gắn API của project, test ca kill app (T2) và mất file ảnh (T11) | Bảo | *(điền commit sau khi push)* |
| `mobile/src/hooks/useDraftAutoSave.ts` | Auto-save JSON draft với debounce 400ms và flush khi app xuống nền (`AppState`) | L2 | Kiểm thử chuyển nền/mở lại app, xác nhận không mất thay đổi | Bảo | *(điền commit sau khi push)* |
| `mobile/` (UI màn hình & tương tác) | Hiện thực hóa giao diện khớp Figma A2 và các trạng thái loading/empty/error/offline/quyền camera | *(cập nhật)* | *(cập nhật sau khi hoàn thiện)* | Đức | *(điền commit sau khi push)* |
| `docs/` & `README.md` | Hướng dẫn chạy, tài liệu API contract, minh chứng kiểm thử T1–T12 | L1 | Đối chiếu thực tế với repo, ẩn secret/key, kiểm tra link ẩn danh | Bảo & Phương | *(điền commit sau khi push)* |

## Cam kết bảo mật & kiểm chứng
- Không gửi API key, mật khẩu, signing keystore hoặc dữ liệu cá nhân của người dùng thử nghiệm cho công cụ AI.
- Toàn bộ mã nguồn do AI gợi ý đều được thành viên phụ trách đọc hiểu, chỉnh sửa theo yêu cầu dự án và kiểm thử trước khi đưa vào nhánh chính.