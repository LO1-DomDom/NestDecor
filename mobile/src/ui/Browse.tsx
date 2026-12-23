import { View, Text, Image, ImageBackground, Pressable } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Button, green, hero, Link, paper, s, Styles } from './kit';
import { statusText } from './Progress';
import type { RoomDraft } from '../types/draft';
import type { JobStatusResponse } from '../services/analysisApi';
import { Saved, cost, money } from '../types/plan';

type Props = {
  screen: 'home' | 'saved';
  d: RoomDraft;
  running: boolean;
  resume: boolean;
  job?: JobStatusResponse;
  saved: Saved[];
  savedError: boolean;
  start: (style?: string) => void;
  newRoom: () => void;
  showSaved: (entry?: Saved) => void;
};

export default function Browse({
  screen,
  d,
  running,
  resume,
  job,
  saved,
  savedError,
  start,
  newRoom,
  showSaved,
}: Props) {
  return (
    <>
      {' '}
      {screen === 'home' ? (
        <>
          <View style={{ gap: 4 }}>
            <Text style={s.h}>Làm mới không gian</Text>
            <Text style={s.body}>
              Từ một bức ảnh đến danh sách đồ vừa túi tiền.
            </Text>
          </View>
          <ImageBackground
            source={hero}
            imageStyle={{ borderRadius: 24, width: '100%', height: '100%' }}
            style={{
              width: '100%',
              height: 224,
              justifyContent: 'space-between',
              padding: 16,
            }}
          >
            <View
              style={[
                s.row,
                {
                  alignSelf: 'flex-start',
                  paddingVertical: 7,
                  paddingHorizontal: 12,
                  borderRadius: 20,
                  backgroundColor: paper,
                },
              ]}
            >
              <Feather name="sun" size={15} color={green} />
              <Text style={s.small}>GỢI Ý TỪ GEMINI</Text>
            </View>
            <Button
              icon={running ? 'activity' : 'camera'}
              text={
                running
                  ? 'Xem tiến trình'
                  : resume
                    ? 'Tiếp tục phòng'
                    : 'Chụp hoặc chọn ảnh phòng'
              }
              onPress={() => start()}
            />
          </ImageBackground>
          {resume && (
            <View style={[s.card, s.row]}>
              {d.imageUri && (
                <Image source={{ uri: d.imageUri }} style={s.photo} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={s.label}>
                  {running
                    ? d.step === 'Uploading'
                      ? 'Đang gửi ảnh'
                      : d.phase === 'observe'
                        ? 'Đang nhận diện đồ vật'
                        : d.phase === 'needs'
                          ? 'Đang phân tích nhu cầu'
                          : statusText(job)
                    : d.imageMissing
                      ? 'Cần chọn lại ảnh'
                      : d.step === 'Succeeded'
                        ? 'Kế hoạch gần nhất'
                        : 'Bản nháp của bạn'}
                </Text>
                <Text style={s.body}>
                  {running && job?.progress
                    ? 'Đã chọn ' +
                      job.progress.chosen.length +
                      ' món · Còn ' +
                      money(job.progress.remainingVnd)
                    : money(d.budget ?? 0)}
                </Text>
              </View>
              {!running && (
                <Link
                  text="Tạo mới"
                  onPress={() => {
                    newRoom();
                  }}
                />
              )}
            </View>
          )}
          <Text style={s.title}>Tìm phong cách của bạn</Text>
          <Styles value={d.style} onPick={(style) => start(style)} />
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.title}>Phòng đã lưu</Text>
            <Link text="Xem tất cả" onPress={() => showSaved()} />
          </View>
        </>
      ) : (
        <>
          <Text style={s.h}>Phòng đã lưu</Text>
          <Text style={s.body}>Các phương án trên thiết bị này.</Text>
        </>
      )}
      {savedError ? (
        <Text style={s.body}>Không đọc được dữ liệu trên thiết bị.</Text>
      ) : !saved.length ? (
        <View style={[s.card, s.row]}>
          <Feather name="bookmark" size={24} color={green} />
          <Text style={[s.body, { flex: 1 }]}>
            Chưa lưu phương án nào. Nhấn Lưu sau khi chọn được món ưng ý.
          </Text>
        </View>
      ) : (
        saved.slice(0, screen === 'home' ? 1 : saved.length).map((entry) => (
          <Pressable
            accessibilityRole="button"
            key={entry.id}
            style={[s.row, s.card]}
            onPress={() => {
              showSaved(entry);
            }}
          >
            <Image source={{ uri: entry.image }} style={s.photo} />
            <View style={{ flex: 1 }}>
              <Text style={s.title}>
                {money(cost(entry.result.plan?.items ?? [], entry.choices))}
              </Text>
              <Text style={s.body}>
                {new Date(entry.date).toLocaleDateString('vi-VN')}
              </Text>
            </View>
            <Feather name="chevron-right" color={green} size={22} />
          </Pressable>
        ))
      )}
    </>
  );
}
