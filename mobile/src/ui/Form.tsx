import { Text, TextInput, View, Image } from 'react-native';
import { Button, Chip, s, Styles, Link } from './kit';
import { RoomDraft } from '../types/draft';
import { money } from '../types/plan';
import { invalid, limits } from '../types/preferences';

export default function Form({ d, edit, pick, send, toggle, disabled }: {
  d: RoomDraft;
  edit: (v: Partial<RoomDraft>) => void;
  pick: () => void;
  send: () => void;
  toggle: () => void;
  disabled: boolean;
}) {
  const objects = d.result?.detectedObjects ?? [];
  const issue = d.phase === 'observe' ? '' : invalid(d);
  const amount = (key: 'minItems' | 'maxItems' | 'budget', name: string) => (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={s.label}>{name}</Text>
      <TextInput accessibilityLabel={name} maxLength={key === 'budget' ? 10 : 2}
        style={s.input} keyboardType="number-pad" value={d[key]?.toString() ?? ''}
        onChangeText={v => edit({ [key]: Number(v.replace(/\D/g, '')) || null })} />
    </View>
  );
  return (
    <>
      <Text style={s.h}>{d.phase === 'observe' ? 'Phân tích phòng' : d.phase === 'needs' ? 'Xác nhận đồ hiện có' : 'Xác nhận nhu cầu'}</Text>
      <View style={[s.card, s.row]}>
        {d.imageUri && <Image source={{ uri: d.imageUri }} style={s.photo} />}
        <Text style={[s.label, { flex: 1 }]}>Ảnh đã chọn</Text>
        <Link text="Đổi ảnh" onPress={pick} />
      </View>
      {d.phase === 'observe' ? (
        <Text style={s.body}>AI nhận diện đồ nội thất và đồ dùng có thể thay đổi từ ảnh. Bạn sẽ xác nhận trước khi lập phương án mua sắm.</Text>
      ) : d.phase === 'needs' ? (
        <>
          <View style={s.card}>
            <Text style={s.title}>Đồ hiện có</Text>
            <Text style={s.body}>Sửa nhận diện và chọn giữ, thay hoặc bỏ. Xóa mục nếu AI nhận diện nhầm.</Text>
            {objects.length === 0 && <Text style={s.body}>Chưa nhận diện được món đồ nào. Bạn có thể tiếp tục với phòng trống hoặc thêm đồ bị bỏ sót.</Text>}
            {objects.map(({ id, label }) => (
              <View key={id} style={{ gap: 6 }}>
                <View style={s.row}>
                  <TextInput accessibilityLabel="Tên đồ vật" maxLength={100} style={[s.input, { flex: 1 }]}
                    value={label} onChangeText={value => edit({ result: { detectedObjects: objects.map(o => o.id === id ? { ...o, label: value } : o) } })} />
                  <Link text="Xóa" onPress={() => {
                    const objectActions = { ...d.objectActions };
                    delete objectActions[id];
                    edit({ result: { detectedObjects: objects.filter(o => o.id !== id) }, objectActions });
                  }} />
                </View>
                <View style={s.wrap}>
                  {(['keep', 'replace', 'remove'] as const).map(action => (
                    <Chip key={action} active={d.objectActions[id] === action}
                      text={{ keep: 'Giữ', replace: 'Thay', remove: 'Bỏ' }[action]}
                      onPress={() => edit({ objectActions: { ...d.objectActions, [id]: action } })} />
                  ))}
                </View>
              </View>
            ))}
            <Button soft text="Thêm vật thể" disabled={objects.length >= 40} onPress={() => {
              const id = 'manual_' + Date.now() + '_' + objects.length;
              edit({ result: { detectedObjects: [...objects, { id, label: '' }] }, objectActions: { ...d.objectActions, [id]: 'keep' } });
            }} />
          </View>
          <View style={s.card}>
            <Text style={s.title}>Cá nhân hóa kế hoạch</Text>
            {amount('budget', 'Ngân sách (VND)')}
            <Text style={s.body}>{money(d.budget ?? 0)} · Chưa bao gồm phí vận chuyển</Text>
            <View style={s.row}>{amount('minItems', 'Tối thiểu')}{amount('maxItems', 'Tối đa')}</View>
          </View>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.title}>Phong cách</Text>
            <Chip text="Tự động" active={d.style === 'auto'} onPress={() => edit({ style: 'auto' })} />
          </View>
          <Styles value={d.style} onPick={style => edit({ style })} />
          <Text style={s.label}>Bạn mong muốn gì?</Text>
          <TextInput style={[s.input, { minHeight: 90, textAlignVertical: 'top' }]} multiline maxLength={limits.prompt}
            placeholder="Ví dụ: Góc đọc sách cạnh cửa sổ…" value={d.prompt} onChangeText={prompt => edit({ prompt })} />
        </>
      ) : (
        <View style={s.card}>
          <Text style={s.title}>AI đã hiểu như sau</Text>
          <Text style={s.body}>{d.result?.design}</Text>
          <Text style={s.body}>Danh sách theo thứ tự ưu tiên. AI sẽ chọn món phù hợp trong giới hạn ngân sách và số lượng.</Text>
          {d.result?.needs?.map(need => (
            <View key={need.id} style={{ gap: 4 }}>
              <Text style={s.label}>{need.action === 'replace' ? 'Thay' : 'Thêm'} · {need.label}</Text>
              <Text style={s.small}>{need.priority === 'required' ? 'Bắt buộc' : 'Gợi ý'}</Text>
            </View>
          ))}
          <Text style={s.label}>Ngân sách {money(d.budget ?? 0)} · {d.minItems}–{d.maxItems} món</Text>
          <Button soft text="Chỉnh đồ vật và yêu cầu" onPress={() => edit({})} />
        </View>
      )}
      <View style={s.note}>
        <Text style={s.label}>Xử lý ảnh trên đám mây</Text>
        <Text style={s.body}>Ảnh và yêu cầu được gửi tới NestDecor và Gemini sau khi bạn đồng ý. SerpAPI nhận từ khóa tìm sản phẩm.</Text>
        <Button icon={d.consentAccepted ? 'check-square' : 'square'} soft
          text={d.consentAccepted ? 'Đã đồng ý · Nhấn để hủy' : 'Tôi đồng ý gửi ảnh'} onPress={toggle} />
      </View>
      {!!issue && <Text style={{ color: '#A53626' }}>{issue}</Text>}
      <Button icon="zap"
        text={d.phase === 'observe' ? 'Phân tích ảnh' : d.phase === 'needs' ? 'Phân tích nhu cầu' : 'Xác nhận và tìm sản phẩm'}
        disabled={!!issue || disabled || !d.consentAccepted || (d.phase === 'plan' && !d.result?.needs?.length)}
        onPress={send} />
    </>
  );
}
