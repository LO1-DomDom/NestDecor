# AI Assistance Disclosure — NestDecor

**Học phần:** CO3043 – Mobile Application Development  
**Nhóm:** L01-DomDom  
**Phạm vi:** Assignment 3, mã nguồn tích hợp và tài liệu dự án.

Nhóm sử dụng công cụ AI để hỗ trợ thiết kế, triển khai, tái cấu trúc mã nguồn, viết kiểm thử và soạn tài liệu.

## Mức độ sử dụng

| Mức | Định nghĩa |
| --- | --- |
| L0 | Không sử dụng AI. |
| L1 | AI giải thích, gợi ý hoặc rà soát nội dung do sinh viên thực hiện. |
| L2 | AI hỗ trợ một phần triển khai; sinh viên chỉnh sửa, tích hợp và kiểm chứng. |
| L3 | AI sinh phần lớn mã nguồn hoặc nội dung; sinh viên định hướng, rà soát và kiểm chứng. |

## Khai báo theo thành phần

| Thành phần | Mức AI | Phạm vi hỗ trợ và công việc của nhóm | Phụ trách |
| --- | --- | --- | --- |
| `src/app.js`, `src/jobs.js`, `src/openapi.yaml` | L2 | Hợp đồng job bất đồng bộ, idempotency và retry; rà soát khi tích hợp với ứng dụng | Thịnh |
| `src/ai/`, `src/liveAnalysis.js` | L3 | AI hỗ trợ phần lớn triển khai pipeline, tách các giai đoạn nhận diện, xác nhận nhu cầu và tìm sản phẩm, và tái cấu trúc; nhóm định hướng thuật toán, lựa chọn nhà cung cấp, điều chỉnh prompt và kiểm thử | Đức |
| `mobile/src/types/draft.ts`, `mobile/src/services/draftStorage.ts`, `mobile/src/hooks/useDraftAutoSave.ts` | L2 | Schema bản nháp, lưu ảnh và tự động lưu; tích hợp với luồng khôi phục | Bảo |
| `mobile/App.tsx`, `mobile/src/ui/`, các hook và API client | L2 | AI hỗ trợ giao diện, trạng thái tiến trình, tích hợp pipeline và clean-up; nhóm rà soát trải nghiệm và hành vi ứng dụng | Đức và nhóm |
| `mobile/src/monitoring/` | L2 | AI hỗ trợ triển khai bộ ghi sự kiện, tích hợp Sentry/PostHog và tổng hợp chỉ số; nhóm lựa chọn công cụ, chạy kiểm thử và tích hợp | Thịnh |
| `test/`, các test trong `mobile/src/` | L2 | AI hỗ trợ sinh và cập nhật ca kiểm thử theo hợp đồng hiện tại; nhóm chạy và đánh giá kết quả | Nhóm |
| `README.md`, `mobile/README.md`, `docs/`, tài liệu này | L3 | AI soạn lại tài liệu dựa trên mã nguồn và tài liệu trước đó; nhóm xác nhận nội dung, phân công và minh chứng | Nhóm |

Hợp đồng API ban đầu và bản triển khai tham chiếu có hỗ trợ từ Claude. Quá trình phát triển và tích hợp tiếp theo có hỗ trợ từ ChatGPT.

## Kiểm chứng và bảo mật

- Thành viên phụ trách xác nhận mức độ AI và các minh chứng kiểm thử thực tế trước khi nộp.
- Nhóm chịu trách nhiệm về tính chính xác, khả năng hoạt động và nội dung cuối cùng của sản phẩm, kể cả các phần do AI gợi ý hoặc sinh ra.
- Không đưa API key, mật khẩu, signing keystore hoặc dữ liệu cá nhân của người tham gia thử nghiệm vào mã nguồn công khai hay tài liệu khai báo.
- Phân biệt kết quả kiểm thử tự động, kiểm thử với mock và kiểm thử live/native; không công bố kết quả hoặc số liệu chưa được xác minh.
