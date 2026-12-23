import { useEffect, useState } from 'react';
import { Image, Text, View, StyleSheet } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { green, mint, line, muted, s } from './kit';
import { money } from '../types/plan';
import type { JobStatusResponse } from '../services/analysisApi';
import { Thumb } from './Product';

const stages: Record<string, string> = {
  queued: 'Đang chờ máy chủ',
  analyzing: 'Đang phân tích ảnh và yêu cầu',
  searching: 'Đang tìm sản phẩm',
  evaluating: 'Đang chọn sản phẩm',
  optimizing: 'Đang cân đối ngân sách',
  validating: 'Đang kiểm tra phương án',
};
export function statusText(job?: JobStatusResponse) {
  const p = job?.progress;
  if (!p) return stages[job?.stage ?? 'queued'] ?? 'Đang chuẩn bị gợi ý';
  const name = (p.label ?? 'sản phẩm').toLowerCase();
  switch (p.phase) {
    case 'planning':
      return 'Đang cân đối ngân sách cho ' + name;
    case 'searching':
      return (
        'Đang tìm ' +
        name +
        ' · Đã xử lý ' +
        p.finished +
        '/' +
        p.searches +
        ' truy vấn'
      );
    case 'comparing':
      return 'Đang so sánh ' + p.candidates + ' mẫu ' + name;
    case 'placing':
      return 'Đang bố trí ' + p.chosen.length + ' món trên ảnh phòng';
  }
}

// The clock measures time since the server started this attempt. It never drives the steps.
function Clock({ elapsed }: { elapsed?: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now() - (elapsed ?? 0);
    const tick = () => setSeconds(Math.floor((Date.now() - start) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [elapsed]);
  return (
    <View style={[s.row, { gap: 5 }]}>
      <Feather name="clock" size={14} color={green} />
      <Text
        style={{
          color: green,
          fontWeight: '600',
          fontVariant: ['tabular-nums'],
        }}
      >
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </Text>
    </View>
  );
}
const steps = [
  'Nhu cầu đã xác nhận',
  'Tìm và chọn sản phẩm',
  'Bố trí trên ảnh phòng',
];
export default function Progress({
  job,
  phase,
  image,
  uploading,
  paused,
  budget,
}: {
  job?: JobStatusResponse;
  phase: import('../types/draft').JobPhase;
  image: string;
  uploading: boolean;
  paused?: string;
  budget: number;
}) {
  const p = job?.progress;
  const chosen = p?.chosen ?? [];
  const at =
    p?.phase === 'placing' || job?.stage === 'validating'
      ? 2
      : p ||
          ['searching', 'evaluating', 'optimizing'].includes(job?.stage ?? '')
        ? 1
        : 1;
  const active = uploading ? 'Đang gửi ảnh phòng' : job?.progress ? statusText(job) : 'Đang chuẩn bị tìm sản phẩm';
  if (phase !== 'plan') return (
    <View style={s.card}>
      <Text style={s.h}>{phase === 'observe' ? 'Đang nhận diện đồ vật' : 'Đang phân tích nhu cầu'}</Text>
      {image ? <Image source={{ uri: image }} style={s.photo} /> : null}
      <Text style={s.body}>{paused ?? (uploading ? 'Đang gửi ảnh phòng' : 'Đang chờ Gemini trả kết quả')}</Text>
      <Clock elapsed={job?.elapsedMs} />
    </View>
  );
  return (
    <>
      <View style={s.row}>
        <View style={{ flex: 1, gap: 5 }}>
          <View style={[s.row, { gap: 6 }]}>
            <Feather name="star" color={green} size={16} />
            <Text style={s.small}>NESTDECOR AI</Text>
          </View>
          <Text style={s.h}>Đang chuẩn bị gợi ý</Text>
        </View>
        {image ? <Image source={{ uri: image }} style={s.photo} /> : null}
      </View>
      <View style={[s.card, { gap: 0 }]}>
        <View
          style={[s.row, { justifyContent: 'space-between', marginBottom: 17 }]}
        >
          <Text style={s.small}>TIẾN TRÌNH</Text>
          {paused ? (
            <Feather name="wifi-off" color={muted} size={18} />
          ) : (
            <Clock elapsed={job?.elapsedMs} />
          )}
        </View>
        {steps.map((title, index) => {
          const done = index < at,
            current = index === at;
          return (
            <View key={title} style={ui.step}>
              {index < steps.length - 1 && (
                <View
                  style={[ui.stem, { backgroundColor: done ? green : line }]}
                />
              )}
              <View
                style={[
                  ui.dot,
                  done && { backgroundColor: green },
                  current && { borderColor: green, backgroundColor: mint },
                ]}
              >
                {done ? (
                  <Feather name="check" color="white" size={17} />
                ) : (
                  <Text style={[s.label, { color: current ? green : muted }]}>
                    {index + 1}
                  </Text>
                )}
              </View>
              <View
                style={{
                  flex: 1,
                  gap: 4,
                  paddingTop: 4,
                  paddingBottom: index === 2 ? 2 : 20,
                }}
              >
                <Text style={[s.label, { color: current ? green : muted }]}>
                  {title}
                </Text>
                {current && (
                  <View accessibilityLiveRegion="polite" style={{ gap: 3 }}>
                    <Text style={[s.body, paused && { color: '#8A5013' }]}>
                      {paused ?? active}
                    </Text>
                    {p?.round && (
                      <Text style={ui.counter}>
                        Món {p.round}/{p.needs.length}
                        {p.attempt && p.attempt > 1
                          ? '  ·  Lượt tìm thứ ' + p.attempt
                          : ''}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            </View>
          );
        })}
      </View>
      <View style={[s.note, { gap: 5 }]}>
        <View
          style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}
        >
          <Text style={s.label}>Đã chọn {chosen.length} món</Text>
          <Text style={[s.title, { color: green }]}>
            {money(p ? p.budgetVnd - p.remainingVnd : 0)}
          </Text>
        </View>
        <Text style={s.body}>
          Còn {money(p?.remainingVnd ?? budget)} · Chưa tính phí vận chuyển
        </Text>
      </View>
      {p && chosen.length === 0 && (
        <View style={s.card}>
          <Text style={s.small}>NHU CẦU MUA SẮM</Text>
          <View style={s.wrap}>
            {p.needs.map((need, i) => (
              <View
                key={need.id}
                style={{
                  borderRadius: 18,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  backgroundColor: p.round === i + 1 ? green : mint,
                }}
              >
                <Text
                  style={[
                    s.body,
                    { color: p.round === i + 1 ? 'white' : green },
                  ]}
                >
                  {need.label}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      {chosen.length > 0 && (
        <View style={s.card}>
          <Text style={s.small}>MÓN MỚI CHỌN</Text>
          {[...chosen].reverse().map((item, i) => (
            <View style={[s.row, i > 0 && ui.divider]} key={item.id}>
              <Thumb url={item.imageUrl} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={s.body}>
                  {p?.needs.find((n) => n.id === item.needId)?.label ??
                    item.title}
                </Text>
                <Text style={s.label} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={[s.label, { color: green }]}>
                  {money(item.priceVnd)}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
      {!!p?.skipped.length && (
        <Text style={s.body}>
          Chưa tìm được món phù hợp cho nhóm{' '}
          {p.skipped
            .map((id) =>
              (p.needs.find((n) => n.id === id)?.label ?? id).toLowerCase(),
            )
            .join(', ')}
          .
        </Text>
      )}
      <Text style={s.body}>
        {uploading
          ? 'Vui lòng chờ gửi ảnh xong.'
          : 'Bạn có thể về trang chủ và mở lại phòng để xem tiến trình.'}
      </Text>
    </>
  );
}
const ui = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12 },
  stem: { position: 'absolute', left: 14, top: 30, bottom: 0, width: 2 },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: line,
    borderWidth: 1,
  },
  counter: { fontSize: 13, color: green, fontWeight: '600' },
  divider: { borderTopColor: line, borderTopWidth: 1, paddingTop: 12 },
});
