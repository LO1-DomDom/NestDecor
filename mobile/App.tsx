import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Image,
  ImageBackground,
  ActivityIndicator,
  BackHandler,
  Platform,
  Linking,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Picker from 'expo-image-picker';
import NetInfo from '@react-native-community/netinfo';
import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRoomFlow } from './src/hooks/useRoomFlow';
import { useJobPoller } from './src/hooks/useJobPoller';
import { useDraftAutoSave } from './src/hooks/useDraftAutoSave';
import { createEmptyDraft, RoomDraft } from './src/types/draft';
import { Saved, Result, cost, money } from './src/types/plan';
import {
  loadDraftWithCheck,
  saveDraftJson,
  discardUnusedImage,
} from './src/services/draftStorage';
import { preparePhoto } from './src/services/photos';
import {
  API_BASE_URL,
  ApiRequestError,
  JobStatusResponse,
  retryAnalysisJob,
  uploadRoomJob,
} from './src/services/analysisApi';
import { transitionDraft } from './src/state/flowMachine';
import {
  Button,
  green,
  hero,
  ink,
  Link,
  mint,
  muted,
  paper,
  s,
  Styles,
} from './src/ui/kit';
import Plan from './src/ui/Plan';
import Progress, { statusText } from './src/ui/Progress';
import Form from './src/ui/Form';
import { initMonitoring, loadConfig, track, wrapRootComponent, MonitoringDebugPanel } from './src/monitoring';

const storage = 'nestdecor.saved.v1';
function empty(deviceId?: string): RoomDraft {
  return {
    ...createEmptyDraft(undefined, deviceId),
    budget: 3000000,
    minItems: 4,
    maxItems: 6,
    style: 'minimalism',
  };
}
function message(e: unknown) {
  if (e instanceof Error && e.message === 'DRAFT_STORAGE')
    return 'Không lưu được bản nháp. Hãy kiểm tra dung lượng.';
  if (e instanceof ApiRequestError)
    return e.status === 429
      ? 'Đã gửi nhiều yêu cầu. Vui lòng đợi rồi thử lại.'
      : e.message;
  return 'Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ API.';
}
function App() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const screen = tab === 'saved' ? 'saved' : tab === 'room' ? 'room' : 'home';
  const { draft: d, setDraft, triggerUpload, dispatch, telemetry } = useRoomFlow(empty());
  const resultSeen = useRef<string | null>(null);
  const interrupted = useRef(false);
  const [monitorPanel, setMonitorPanel] = useState(false);
  const monitoringDebug = __DEV__ || process.env.EXPO_PUBLIC_MONITORING_DEBUG === 'true';
  useEffect(() => { void initMonitoring().catch(() => {}); }, []);
  const [loaded, load] = useState(false),
    [offline, network] = useState(false),
    [lastJob, setLastJob] = useState<JobStatusResponse>();
  const job = lastJob?.jobId === d.jobId ? lastJob : undefined;
  const [busy, wait] = useState(false),
    lock = useRef(false),
    scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [notice, tell] = useState(''),
    [denied, deny] = useState(false),
    [saved, setSaved] = useState<Saved[]>([]);
  const [opened, open] = useState<Saved | null>(null),
    [choosing, choose] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [savedError, saveError] = useState(false);
  const running = d.step === 'Uploading' || d.step === 'Analyzing';
  const go = (next: string) => {
    router.setParams({ tab: next });
    open(null);
    setFresh(false);
    choose(false);
    tell('');
    deny(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  function back() {
    if (opened) {
      open(null);
      tell('');
    } else if (choosing && d.imageUri) {
      choose(false);
      setFresh(false);
    } else go('home');
  }
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true;
      if (screen === 'home') return false;
      back();
      return true;
    });
    return () => handler.remove();
  });
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const refresh = () => network(window.navigator.onLine === false);
      refresh();
      window.addEventListener('online', refresh);
      window.addEventListener('offline', refresh);
      return () => {
        window.removeEventListener('online', refresh);
        window.removeEventListener('offline', refresh);
      };
    }
    return NetInfo.addEventListener((n) =>
      network(n.isConnected === false || n.isInternetReachable === false),
    );
  }, []);
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const old = await loadDraftWithCheck();
        if (old && active) {
          let restored = { ...empty(old.deviceId), ...old };
          if (
            old.step === 'Uploading' ||
            old.step === 'Paused' ||
            (old.step === 'Succeeded' && !old.result)
          ) {
            restored = {
              ...restored,
              step: old.jobId
                ? 'Analyzing'
                : old.consentAccepted
                  ? 'Ready'
                  : 'Editing',
            };
          }
          if (!old.imageUri && !old.jobId) restored.step = 'Editing';
          if (restored.step === 'Ready' && !restored.consentAccepted)
            restored.step = 'ConsentPending';
          setDraft(restored);
          track('draft_restored', { step: restored.step, image_missing: restored.imageMissing });
        }
      } catch {
        if (active) tell('Không đọc được bản nháp. Hãy chọn lại ảnh.');
      }
      try {
        const data = await AsyncStorage.getItem(storage);
        if (active && data) {
          const list = JSON.parse(data);
          if (!Array.isArray(list)) throw Error();
          setSaved(list);
        }
      } catch {
        if (active) saveError(true);
      }
      if (active) load(true);
    }
    void init();
    return () => {
      active = false;
    };
  }, [setDraft]);
  useDraftAutoSave(loaded ? d : null, 400, () =>
    tell('Không lưu được bản nháp. Kiểm tra dung lượng trên máy.'),
  );
  const finish = (res: JobStatusResponse) => {
    setDraft((old) => {
      if (old.jobId !== res.jobId || old.step !== 'Analyzing') return old;
      const event = res.status === 'succeeded'
        ? { type: 'ANALYSIS_SUCCEEDED' as const }
        : res.status === 'rejected'
          ? { type: 'ANALYSIS_REJECTED' as const, reason: res.rejection?.code }
          : { type: 'ANALYSIS_FAILED' as const, errorMessage: res.error?.code };
      const transition = transitionDraft(old, event);
      telemetry.onTransition(old, event, transition);
      const next = transition.draft;
      return {
        ...next,
        result:
          res.status === 'succeeded' ? (res.result as Result) : old.result,
        choices: res.status === 'succeeded' ? {} : old.choices,
        failure:
          res.status === 'succeeded'
            ? undefined
            : (res.error ?? {
                message: res.rejection?.message ?? 'Không phân tích được ảnh.',
                retryable: false,
              }),
      };
    });
    scroll.current?.scrollTo({ y: 0 });
  };
  const lost = () => {
    if (!d.imageUri)
      setDraft({ ...d, step: 'Editing', jobId: null, idempotencyKey: null });
    else dispatch({ type: 'REUPLOAD_LOST_JOB' });
    tell('Phiên xử lý đã hết hạn. Kiểm tra yêu cầu rồi gửi lại.');
  };
  const poller = useJobPoller({
    jobId: d.jobId,
    deviceId: d.deviceId,
    step: d.step,
    enabled: loaded && !offline,
    onPoll: telemetry.onPoll,
    onStatus: (r) =>
      setLastJob(
        r.status === 'running' || r.status === 'queued' ? r : undefined,
      ),
    onSucceeded: finish,
    onFailed: finish,
    onRejected: finish,
    onJobLost: lost,
  });
  useEffect(() => {
    if (!poller.isForeground && running && !interrupted.current) {
      interrupted.current = true;
      track('flow_interrupted', { step: d.step });
    } else if (poller.isForeground && interrupted.current) {
      interrupted.current = false;
      track('flow_resumed', { to_step: d.step });
    }
  }, [poller.isForeground, running, d.step]);
  useEffect(() => {
    if (loaded && screen === 'room' && d.step === 'Succeeded' && d.result && !choosing && d.jobId && resultSeen.current !== d.jobId) {
      resultSeen.current = d.jobId;
      telemetry.onResultViewed();
    }
  }, [loaded, screen, d.step, d.result, d.jobId, choosing, telemetry]);
  async function task(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    tell('');
    try {
      await fn();
    } catch (e) {
      tell(message(e));
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  function pick(camera: boolean) {
    void task(async () => {
      try {
        if (
          camera &&
          Platform.OS !== 'web' &&
          !(await Picker.requestCameraPermissionsAsync()).granted
        ) {
          deny(true);
          return;
        }
        const selected = await (
          camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync
        )({ mediaTypes: ['images'], quality: 0.9 });
        if (selected.canceled) return;
        const photo = await preparePhoto(selected.assets[0]);
        const next = transitionDraft(fresh ? empty(d.deviceId) : d, {
          type: 'IMAGE_SET',
          imageUri: photo.uri,
        }).draft;
        const value = {
          ...next,
          ratio: photo.ratio,
          result: undefined,
          failure: undefined,
          choices: {},
          excluded: [],
          keepReplaceAdd: {},
        };
        await saveDraftJson(value);
        setDraft(value);
        track('photo_selected', { step: d.step });
        choose(false);
        setFresh(false);
        deny(false);
        if (
          !savedError &&
          d.imageUri &&
          !saved.some((v) => v.image === d.imageUri)
        )
          void discardUnusedImage(d.imageUri);
      } catch {
        tell('Không đọc được ảnh. Thử chọn ảnh JPEG hoặc PNG khác.');
      }
    });
  }
  function edit(values: Partial<RoomDraft>) {
    setDraft((old) => ({
      ...old,
      ...values,
      step: old.consentAccepted ? 'Ready' : 'ConsentPending',
      jobId: null,
      idempotencyKey: null,
      failure: undefined,
      updatedAt: new Date().toISOString(),
    }));
  }
  function submit() {
    scroll.current?.scrollTo({ y: 0 });
    if (!API_BASE_URL) {
      tell('Chưa cấu hình EXPO_PUBLIC_API_BASE_URL trong mobile/.env.');
      return;
    }
    setLastJob(undefined);
    void task(async () => {
      if (d.step === 'Failed' && d.jobId) {
        try {
          await retryAnalysisJob(d.jobId, d.deviceId);
          const next: RoomDraft = { ...d, step: 'Analyzing', failure: undefined };
          telemetry.onTransition(d, { type: 'RETRY_UPLOAD' }, { accepted: true, draft: next });
          setDraft(next);
        } catch (e) {
          if (e instanceof ApiRequestError && e.status === 404) lost();
          else if (e instanceof ApiRequestError && e.status === 409) {
            edit({});
            tell('Hết hạn thử lại. Hãy gửi yêu cầu mới.');
          } else throw e;
        }
      } else await triggerUpload(uploadRoomJob);
    });
  }
  const current: Saved = {
    id: d.jobId ?? d.draftId,
    date: d.updatedAt,
    image: d.imageUri ?? '',
    ratio: d.ratio || 1.5,
    result: d.result ?? {},
    choices: d.choices ?? {},
  };
  function store(entry: Saved, remove = false) {
    void task(async () => {
      if (savedError) {
        tell('Không đọc được kho đã lưu. Hãy mở lại ứng dụng.');
        return;
      }
      const next = saved.filter((p) => p.id !== entry.id);
      if (!remove) next.unshift({ ...entry, date: new Date().toISOString() });
      try {
        await AsyncStorage.setItem(storage, JSON.stringify(next));
        setSaved(next);
        if (!remove) track('plan_saved');
        if (remove) {
          open(null);
          if (
            entry.image !== d.imageUri &&
            !next.some((v) => v.image === entry.image)
          )
            void discardUnusedImage(entry.image);
        }
        tell(
          remove ? 'Đã xóa phương án khỏi danh sách.' : 'Đã lưu trên thiết bị.',
        );
      } catch {
        tell(
          'Lưu thất bại. Các chỉnh sửa vẫn còn. Kiểm tra dung lượng rồi thử lại.',
        );
      }
      scroll.current?.scrollTo({ y: 0 });
    });
  }
  const resume = !!(d.imageUri || d.imageMissing || d.jobId);
  function start(style?: string) {
    if (running) {
      go('room');
      return;
    }
    if (!resume) setDraft({ ...empty(d.deviceId), style: style ?? d.style });
    else if (style && d.imageUri) edit({ style });
    go('room');
  }
  const browse = screen !== 'room' && !opened;
  const failure = d.step === 'Failed' || d.step === 'Rejected';
  if (!loaded)
    return (
      <SafeAreaView style={{ flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator color={green} />
      </SafeAreaView>
    );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, alignSelf: 'center', width: '100%', maxWidth: 600 }}
      >
        <View style={[s.row, { paddingHorizontal: 20, minHeight: 58 }]}>
          {browse ? (
            <>
              <View
                style={{ backgroundColor: green, borderRadius: 12, padding: 8 }}
              >
                <Feather name="feather" size={20} color="white" />
              </View>
              <Pressable
                style={{ flex: 1 }}
                onPress={
                  monitoringDebug
                    ? () => setMonitorPanel(v => !v)
                    : undefined
                }
              >
                <Text style={[s.title, { fontSize: 22 }]}>
                  NestDecor
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Đã lưu"
                accessibilityRole="button"
                onPress={() => go('saved')}
                style={{ padding: 11 }}
              >
                <Feather name="bookmark" size={22} color={green} />
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                onPress={back}
                accessibilityRole="button"
                accessibilityLabel="Quay lại"
                style={{ width: 44, height: 44, justifyContent: 'center' }}
              >
                <Feather name="arrow-left" size={24} color={ink} />
              </Pressable>
              <Text style={[s.title, { flex: 1 }]}>
                {opened
                  ? 'Phương án đã lưu'
                  : d.step === 'Succeeded'
                    ? 'Kế hoạch của bạn'
                    : 'Thiết kế phòng'}
              </Text>
              <Link text="Trang chủ" onPress={() => go('home')} />
            </>
          )}
        </View>
        {offline && (
          <Text
            style={{
              backgroundColor: '#FFF0CD',
              padding: 12,
              color: '#754300',
            }}
          >
            Đang ngoại tuyến · Bạn vẫn có thể chỉnh bản nháp.
          </Text>
        )}
        <ScrollView
          ref={scroll}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 10,
            paddingBottom: 36,
            gap: 17,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {monitoringDebug && monitorPanel && <MonitoringDebugPanel />}
          {!!notice && (
            <Text accessibilityLiveRegion="polite" style={[s.note, s.label]}>
              {notice}
            </Text>
          )}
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
                        go('room');
                        setFresh(true);
                        choose(true);
                      }}
                    />
                  )}
                </View>
              )}
              <Text style={s.title}>Tìm phong cách của bạn</Text>
              <Styles value={d.style} onPick={(style) => start(style)} />
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={s.title}>Phòng đã lưu</Text>
                <Link text="Xem tất cả" onPress={() => go('saved')} />
              </View>
            </>
          ) : screen === 'saved' && !opened ? (
            <>
              <Text style={s.h}>Phòng đã lưu</Text>
              <Text style={s.body}>Các phương án trên thiết bị này.</Text>
            </>
          ) : null}
          {browse ? (
            <>
              {savedError ? (
                <Text style={s.body}>
                  Không đọc được dữ liệu trên thiết bị.
                </Text>
              ) : !saved.length ? (
                <View style={[s.card, s.row]}>
                  <Feather name="bookmark" size={24} color={green} />
                  <Text style={[s.body, { flex: 1 }]}>
                    Chưa lưu phương án nào. Nhấn Lưu sau khi chọn được món ưng
                    ý.
                  </Text>
                </View>
              ) : (
                saved
                  .slice(0, screen === 'home' ? 1 : saved.length)
                  .map((entry) => (
                    <Pressable
                      accessibilityRole="button"
                      key={entry.id}
                      style={[s.row, s.card]}
                      onPress={() => {
                        go('saved');
                        open(entry);
                      }}
                    >
                      <Image source={{ uri: entry.image }} style={s.photo} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.title}>
                          {money(
                            cost(entry.result.plan?.items ?? [], entry.choices),
                          )}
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
          ) : opened ? (
            <>
              <Plan
                key={opened.id}
                entry={opened}
                change={open}
                save={() => store(opened)}
                waiting={busy}
              />
              <Button
                soft
                text="Xóa khỏi danh sách đã lưu"
                onPress={() => store(opened, true)}
                disabled={busy}
              />
            </>
          ) : running ? (
            <>
              <Progress
                job={job}
                image={current.image}
                budget={d.budget ?? 0}
                uploading={d.step === 'Uploading'}
                paused={
                  offline
                    ? 'Tạm dừng cập nhật đến khi có mạng.'
                    : poller.lastError
                      ? 'Mất kết nối. Đang thử lại…'
                      : undefined
                }
              />
              {poller.attempt >= 3 && (
                <Button soft text="Dừng theo dõi" onPress={() => edit({})} />
              )}
            </>
          ) : choosing || (!d.imageUri && d.step !== 'Succeeded') ? (
            <>
              <Text style={s.h}>
                {d.imageMissing ? 'Cần chọn lại ảnh' : 'Chọn ảnh phòng'}
              </Text>
              <Text style={s.body}>
                {d.imageMissing
                  ? 'Ảnh nháp không còn trên máy. Ngân sách và phong cách vẫn được giữ.'
                  : 'Chụp ngang tầm mắt, đủ sáng và thấy cả sàn lẫn tường.'}
              </Text>
              <Image
                source={hero}
                style={{ width: '100%', height: 236, borderRadius: 20 }}
              />
              {denied && (
                <View style={s.note}>
                  <Text style={s.label}>Chưa có quyền camera</Text>
                  <Text style={s.body}>
                    Mở cài đặt để cấp quyền hoặc chọn từ thư viện.
                  </Text>
                  <Button
                    soft
                    text="Mở cài đặt"
                    onPress={() =>
                      Linking.openSettings().catch(() =>
                        tell('Hãy mở cài đặt thiết bị.'),
                      )
                    }
                  />
                </View>
              )}
              <Button
                icon="camera"
                text="Chụp ảnh"
                onPress={() => pick(true)}
                disabled={busy}
              />
              <Button
                soft
                icon="image"
                text="Chọn từ thư viện"
                onPress={() => pick(false)}
                disabled={busy}
              />
              {busy && <ActivityIndicator color={green} />}
              {choosing && d.imageUri && (
                <Text style={s.body}>
                  Chọn ảnh mới sẽ thay bản nháp hiện tại. Các phương án đã lưu
                  vẫn còn.
                </Text>
              )}
            </>
          ) : failure ? (
            <View style={s.card}>
              <Text style={s.title}>
                {d.step === 'Rejected'
                  ? 'Cần kiểm tra lại ảnh'
                  : 'Chưa tạo được phương án'}
              </Text>
              <Text style={s.body}>
                {d.failure?.message ?? 'Kiểm tra kết nối mạng và thử lại.'}
              </Text>
              {d.step === 'Failed' && d.failure?.retryable !== false && (
                <Button
                  text="Thử lại"
                  disabled={busy || offline}
                  onPress={submit}
                />
              )}
              <Button soft text="Chỉnh yêu cầu" onPress={() => edit({})} />
              <Button soft text="Đổi ảnh" onPress={() => choose(true)} />
            </View>
          ) : d.step === 'Succeeded' ? (
            <Plan
              key={current.id}
              entry={current}
              waiting={busy}
              change={(v) => setDraft({ ...d, choices: v.choices })}
              save={() => store(current)}
              editing={() => {
                if (d.imageUri) edit({});
                else choose(true);
                scroll.current?.scrollTo({ y: 0 });
              }}
            />
          ) : (
            <Form
              d={d}
              edit={edit}
              pick={() => {
                choose(true);
                scroll.current?.scrollTo({ y: 0 });
              }}
              disabled={busy || offline}
              toggle={() =>
                dispatch({
                  type: d.consentAccepted ? 'REVOKE_CONSENT' : 'ACCEPT_CONSENT',
                })
              }
              send={submit}
            />
          )}
        </ScrollView>
        {browse && (
          <View
            style={[
              s.row,
              {
                borderTopWidth: 1,
                borderColor: '#E5EAE4',
                backgroundColor: 'white',
                padding: 8,
              },
            ]}
          >
            {(['home', 'room', 'saved'] as const).map((tab, i) => (
              <Pressable
                key={tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: screen === tab }}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  paddingVertical: 7,
                  gap: 4,
                  borderRadius: 16,
                  backgroundColor: tab === screen ? mint : 'white',
                }}
                onPress={() => (tab === 'room' ? start() : go(tab))}
              >
                <Feather
                  name={
                    tab === 'home'
                      ? 'home'
                      : tab === 'room'
                        ? 'camera'
                        : 'bookmark'
                  }
                  size={20}
                  color={screen === tab ? green : muted}
                />
                <Text
                  style={{
                    color: screen === tab ? green : muted,
                    fontWeight: '600',
                    fontSize: 12,
                  }}
                >
                  {['Trang chủ', 'Thiết kế', 'Đã lưu'][i]}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default wrapRootComponent(App, loadConfig());
