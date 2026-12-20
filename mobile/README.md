# NestDecor Mobile (`mobile/`)

Ứng dụng React Native / Expo cho **NestDecor** (môn CO3043 Mobile Application Development, ĐH Bách Khoa — ĐHQG TP.HCM), hỗ trợ chụp/chọn ảnh phòng, quản lý draft bền vững trên thiết bị, điều phối máy trạng thái upload/phân tích và đồng bộ với API v1.1.0 của backend.

## 1. Cấu trúc thư mục gợi ý

```text
mobile/
├── App.tsx                          # Màn hình test & tích hợp luồng Task 1, 2, 3
└── src/
    ├── types/
    │   └── draft.ts                 # RoomDraft, FlowStep, DecorAction, createEmptyDraft
    ├── state/
    │   └── flowMachine.ts           # Máy trạng thái & guard chuyển bước (transitionDraft)
    ├── services/
    │   ├── draftStorage.ts          # Lưu/khôi phục draft JSON & copy/xóa ảnh trong drafts/
    │   └── analysisApi.ts           # Gọi /health, /api/analysis-jobs, poll, retry (multipart)
    └── hooks/
        ├── useDraftAutoSave.ts      # Auto-save debounce + flush khi app xuống nền
        ├── useRoomFlow.ts           # Hook bọc flowMachine + khóa chống double-tap upload
        └── useJobPoller.ts          # Poll job theo foreground, backoff, xử lý 429/50x/404
```

## 2. Cấu hình môi trường

Tạo file `.env` (hoặc truyền biến khi chạy Expo):

```env
EXPO_PUBLIC_API_BASE_URL=https://nestdecor-api.onrender.com
```

* Khi chạy backend local (`server.js` cổng `3000`), trỏ `EXPO_PUBLIC_API_BASE_URL` sang IP LAN của máy (ví dụ `http://192.168.x.x:3000`) để Expo Go trên điện thoại truy cập được.
* Với Render free tier, lần gọi `GET /health` đầu sau khi ngủ có thể mất 30–60 giây để wake-up.

## 3. Hợp đồng API & State Machine (v1.1.0)

* **Headers bắt buộc/khuyến nghị:** `Idempotency-Key` (16–64 ký tự `[A-Za-z0-9_-]+`, sinh 1 key cho mỗi lượt phân tích) và `X-Device-Id` (cô lập job theo thiết bị).
* **Multipart `POST /api/analysis-jobs`:** Gửi file ảnh qua field `photo` (JPEG/PNG/WebP, tối đa 3 MB), kèm `consentAcceptedAt`, `budgetVnd`, `minItems`, `maxItems`, `style` (`auto`, `minimalism`, `scandinavian`, `vintage`), `prompt`, `keepItems`, `replaceItems`, `addItems`, `roomId`.
* **Polling `GET /api/analysis-jobs/{jobId}`:** Chỉ poll khi app ở foreground (`active`), bắt đầu từ `pollAfterMs` / 2s, tăng dần `1.5x` tối đa 8s.
* **Retry `POST /api/analysis-jobs/{jobId}/retry`:** Dùng cho job `failed` có thể retry mà không upload lại ảnh.
* **Xử lý lỗi & cold-start:**
  * `429` / `502` / `503` / `504`: Tôn trọng `Retry-After` hoặc backoff transport, giữ nguyên `Idempotency-Key`.
  * `404 JOB_NOT_FOUND` hoặc `bootId` đổi sau khi gọi `GET /health`: Xóa `jobId` cũ, giữ `Idempotency-Key` để gửi lại `POST`.
  * `Rejected` hoặc đổi ảnh: Reset `jobId` và `idempotencyKey` để tạo key mới.

## 4. Chạy & kiểm thử nhanh

1. Cài dependencies và khởi động Metro:
   ```bash
   npm install
   npx expo start
   ```
2. Kiểm tra 3 nhóm ca test chính trên `App.tsx`:
   * **Task 1 (Draft & File):** Auto-save debounce, flush khi xuống nền, đổi ảnh reset consent/key, `Simulate Lost File` → force-close & mở lại kiểm tra `imageMissing: true`.
   * **Task 2 (State Machine):** Chặn upload khi thiếu ảnh/consent, khóa double-tap khi `Uploading`, chuyển `Pause`/`Resume`/`Reset`.
   * **Task 3 (API & Interruption):** Upload `202`/replay `200`, poll foreground, test `X-Debug-Scenario` (`http_429`, `http_503`, `http_504`, `rejected_dark`, `ai_timeout`) khi server bật debug.

## 5. Lưu ý trước khi gộp bản nộp

* Gỡ hoặc ẩn sau `__DEV__` nút test tạm **`Simulate Lost File`** và thanh chọn **`X-Debug-Scenario`**.
* Đảm bảo backend trên Render đã deploy đúng bản v1.1.0 (xác nhận `GET /health` trả `bootId` và `/api/analysis-jobs` tồn tại).
