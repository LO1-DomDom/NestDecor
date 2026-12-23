import { z } from 'zod';

export const observationScope = 'Chỉ liệt kê các món nội thất, đồ trang trí hoặc đồ dùng phục vụ không gian đang thực sự có trong ảnh và có thể được giữ, thay hoặc bỏ độc lập mà không cần sửa chữa hay thay đổi kết cấu, bề mặt hoàn thiện hoặc hệ thống cố định của phòng. Những thành phần thuộc bản thân căn phòng chỉ là bối cảnh để thiết kế, không phải đồ hiện có để mua sắm. Nếu không có món nào đáp ứng tiêu chí, trả detectedObjects: [] với verdict OK cho ảnh phòng hợp lệ. Không đoán đồ bị khuất và không thêm mục chỉ để danh sách có phần tử.';

const verdicts = ['OK', 'NOT_A_ROOM', 'TOO_DARK', 'TOO_BLURRY'];

const observation = z.object({
  detectedObjects: z.array(z.object({
    label: z.string().trim().min(1).max(100)
  })).max(40)
});

export const observationJson = {
  verdict: {
    type: 'string',
    enum: verdicts
  },
  observation: {
    type: 'object',
    properties: {
      detectedObjects: {
        type: 'array',
        description: observationScope,
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' }
          },
          required: ['label']
        }
      }
    },
    required: ['detectedObjects']
  }
};

export function readObservation(raw) {
  const verdict = z.enum(verdicts).parse(raw.verdict);

  if (verdict !== 'OK')
    throw Object.assign(new Error(verdict), {
      rejection: verdict
    });

  const v = observation.parse(raw.observation);

  return {
    detectedObjects: v.detectedObjects.map((o, i) => ({
      ...o,
      id: `o${i + 1}`
    }))
  };
}