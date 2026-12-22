import React from 'react';
import { Text, TextInput, View, Image } from 'react-native';
import { Button, Chip, s, Styles, Link } from './kit';
import { RoomDraft } from '../types/draft';
import { labels, money } from '../types/plan';
export function invalid(d: RoomDraft) {
  if (!d.budget || d.budget < 100000 || d.budget > 1e9)
    return 'Ngân sách từ 100.000 đến 1.000.000.000 ₫.';
  if (!d.minItems || !d.maxItems || d.minItems > d.maxItems || d.maxItems > 12)
    return 'Chọn 1–12 món, số tối thiểu không vượt số tối đa.';
  return '';
}
export default function Form({
  d,
  edit,
  pick,
  send,
  toggle,
  disabled,
}: {
  d: RoomDraft;
  edit: (v: Partial<RoomDraft>) => void;
  pick: () => void;
  send: () => void;
  toggle: () => void;
  disabled: boolean;
}) {
  const issue = invalid(d);
  const amount = (key: 'minItems' | 'maxItems' | 'budget', name: string) => (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={s.label}>{name}</Text>
      <TextInput
        accessibilityLabel={name}
        maxLength={key === 'budget' ? 10 : 2}
        style={s.input}
        keyboardType="number-pad"
        value={d[key]?.toString() ?? ''}
        onChangeText={(v) =>
          edit({ [key]: Number(v.replace(/\D/g, '')) || null })
        }
      />
    </View>
  );
  const objects = Array.from(
    new Set(d.result?.detectedObjects?.map((o) => o.category) ?? []),
  );
  return (
    <>
      <Text style={s.h}>Phòng của bạn</Text>
      <View style={[s.card, s.row]}>
        {d.imageUri && <Image source={{ uri: d.imageUri }} style={s.photo} />}
        <Text style={[s.label, { flex: 1 }]}>Ảnh đã chọn</Text>
        <Link text="Đổi ảnh" onPress={pick} />
      </View>
      {objects.length > 0 && (
        <View style={s.card}>
          <Text style={s.title}>Đồ hiện có</Text>
          <Text style={s.body}>
            Giữ để tránh mua trùng. Bỏ để loại khỏi gợi ý. Thay để tìm món mới
            khi tạo lại.
          </Text>
          {objects.map((c) => {
            const current = d.excluded?.includes(c)
              ? 'remove'
              : d.keepReplaceAdd[c];
            const canReplace = !['bed', 'wardrobe', 'mattress'].includes(c);
            return (
              <View key={c} style={{ gap: 6 }}>
                <Text style={s.label}>{labels[c] ?? c}</Text>
                <View style={s.wrap}>
                  {(['keep', 'replace', 'remove'] as const)
                    .filter((a) => a !== 'replace' || canReplace)
                    .map((action) => (
                      <Chip
                        key={action}
                        active={current === action}
                        text={
                          { keep: 'Giữ', replace: 'Thay', remove: 'Bỏ' }[action]
                        }
                        onPress={() => {
                          const map = { ...d.keepReplaceAdd },
                            excluded = (d.excluded ?? []).filter(
                              (x) => x !== c,
                            );
                          delete map[c];
                          if (current !== action) {
                            if (action === 'remove') excluded.push(c);
                            else map[c] = action;
                          }
                          edit({ keepReplaceAdd: map, excluded });
                        }}
                      />
                    ))}
                </View>
                {!canReplace && (
                  <Text style={s.body}>Chưa hỗ trợ mua thay thế nhóm này.</Text>
                )}
              </View>
            );
          })}
        </View>
      )}
      <View style={s.card}>
        {amount('budget', 'Ngân sách (VND)')}
        <Text style={s.body}>
          {money(d.budget ?? 0)} · Chưa bao gồm phí vận chuyển
        </Text>
        <View style={s.row}>
          {amount('minItems', 'Tối thiểu')}
          {amount('maxItems', 'Tối đa')}
        </View>
      </View>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.title}>Phong cách</Text>
        <Chip
          text="Tự động"
          active={d.style === 'auto'}
          onPress={() => edit({ style: 'auto' })}
        />
      </View>
      <Styles value={d.style} onPick={(style) => edit({ style })} />
      <Text style={s.label}>Bạn mong muốn gì?</Text>
      <TextInput
        style={[s.input, { minHeight: 90, textAlignVertical: 'top' }]}
        multiline
        maxLength={500}
        placeholder="Ví dụ: Góc đọc sách cạnh cửa sổ…"
        value={d.prompt}
        onChangeText={(prompt) => edit({ prompt })}
      />
      <View style={s.note}>
        <Text style={s.label}>Xử lý ảnh trên đám mây</Text>
        <Text style={s.body}>
          Khi tạo phương án, ảnh và yêu cầu được gửi tới máy chủ NestDecor và
          Gemini. SerpAPI nhận từ khóa tìm sản phẩm. Tránh ảnh chứa thông tin
          riêng tư.
        </Text>
        <Button
          icon={d.consentAccepted ? 'check-square' : 'square'}
          soft
          text={
            d.consentAccepted ? 'Đã đồng ý · Nhấn để hủy' : 'Tôi đồng ý gửi ảnh'
          }
          onPress={toggle}
        />
      </View>
      {!!issue && <Text style={{ color: '#A53626' }}>{issue}</Text>}
      <Button
        icon="zap"
        text={d.result ? 'Tạo lại phương án' : 'Tạo phương án'}
        disabled={!!issue || disabled || !d.consentAccepted}
        onPress={send}
      />
    </>
  );
}
