import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
  Platform,
  StatusBar,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { createEmptyDraft, RoomDraft } from './src/types/draft';
import {
  clearDraftAndImage,
  copyImageToDrafts,
  loadDraftWithCheck,
  saveDraftJson,
} from './src/services/draftStorage';
import {
  ApiRequestError,
  fetchHealth,
  retryAnalysisJob,
  uploadRoomJob,
} from './src/services/analysisApi';
import { useDraftAutoSave } from './src/hooks/useDraftAutoSave';
import { useRoomFlow } from './src/hooks/useRoomFlow';
import { useJobPoller } from './src/hooks/useJobPoller';
import { transitionDraft } from './src/state/flowMachine';
import { initMonitoring, loadConfig, track, wrapRootComponent } from './src/monitoring';

const DEBUG_SCENARIOS = [
  '',
  'ok',
  'slow',
  'rejected_dark',
  'ai_timeout',
  'http_429',
  'http_503',
  'http_504',
];

function App() {
  const [bootLoaded, setBootLoaded] = useState(false);
  const [serverWarming, setServerWarming] = useState(false);
  const [debugScenario, setDebugScenario] = useState('');
  const [logText, setLogText] = useState('Ready');

  const { draft, setDraft, dispatch, triggerUpload, isUploadLocked, telemetry } = useRoomFlow(
    createEmptyDraft()
  );

  useEffect(() => {
    void initMonitoring();
  }, []);

  const latestDraftRef = useRef<RoomDraft>(draft);
  latestDraftRef.current = draft;

  useDraftAutoSave(bootLoaded ? draft : null, 400);

  // 1. Khôi phục draft & kiểm tra file ảnh
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const restored = await loadDraftWithCheck();
        if (!active) return;
        if (restored) {
          setDraft(restored);
          track('draft_restored', { step: restored.step, image_missing: restored.imageMissing });
          setLogText(
            `Restored: step=${restored.step}, missing=${restored.imageMissing}, jobId=${restored.jobId ?? '-'}`
          );
        } else {
          setLogText('No draft found');
        }
      } catch (err) {
        if (!active) return;
        setLogText(`Restore error: ${String(err)}`);
      } finally {
        if (active) setBootLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [setDraft]);

  // 2. Warm-up GET /health & phát hiện bootId đổi (cold start / restart)
  useEffect(() => {
    if (!bootLoaded) return;
    let active = true;
    const slowTimer = setTimeout(() => {
      if (active) setServerWarming(true);
    }, 3000);

    fetchHealth()
      .then((health) => {
        if (!active || !health.bootId) return;
        setDraft((prev) => {
          const res = transitionDraft(prev, { type: 'SET_BOOT_ID', bootId: health.bootId });
          if (prev.bootId && prev.bootId !== health.bootId && prev.jobId) {
            track('server_restart_detected');
            setLogText(
              'Server restarted (bootId changed) -> cleared stale jobId, will re-send with same key'
            );
          }
          return res.draft;
        });
      })
      .catch(() => {
        // Không chặn người dùng nhập form khi đang wake-up
      })
      .finally(() => {
        clearTimeout(slowTimer);
        if (active) setServerWarming(false);
      });

    return () => {
      active = false;
      clearTimeout(slowTimer);
    };
  }, [bootLoaded, setDraft]);

  // 3. Poll jobId theo foreground + backoff
  const { isPolling, isForeground, attempt, lastError } = useJobPoller({
    jobId: draft.jobId,
    deviceId: draft.deviceId,
    step: draft.step,
    enabled: bootLoaded,
    onStatus: (res) => {
      telemetry.onPoll();
      setLogText(`Poll ${res.jobId}: ${res.status} (stage=${res.stage}, attempt=${res.attempt})`);
    },
    onSucceeded: async (res) => {
      dispatch({ type: 'ANALYSIS_SUCCEEDED' });
      const next: RoomDraft = { ...latestDraftRef.current, step: 'Succeeded' };
      await saveDraftJson(next);
      setLogText(`Succeeded: ${res.jobId}`);
    },
    onFailed: async (res) => {
      dispatch({ type: 'ANALYSIS_FAILED', errorMessage: res.error?.code });
      const next: RoomDraft = { ...latestDraftRef.current, step: 'Failed' };
      await saveDraftJson(next);
      setLogText(`Failed (${res.error?.code ?? 'ERR'}): ${res.error?.message ?? 'unknown'}`);
    },
    onRejected: async (res) => {
      dispatch({ type: 'ANALYSIS_REJECTED', reason: res.rejection?.code });
      const next: RoomDraft = {
        ...latestDraftRef.current,
        jobId: null,
        idempotencyKey: null,
        step: 'Rejected',
      };
      await saveDraftJson(next);
      setLogText(
        `Rejected (${res.rejection?.code ?? 'ERR'}): ${res.rejection?.message ?? 'unknown'}`
      );
    },
    onJobLost: async () => {
      const recovered = transitionDraft(latestDraftRef.current, { type: 'REUPLOAD_LOST_JOB' }).draft;
      setDraft(recovered);
      await saveDraftJson(recovered);
      setLogText('404 JOB_NOT_FOUND -> ready to re-send POST with same Idempotency-Key');
    },
  });

  const handlePickImage = useCallback(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setLogText('Media library permission denied');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.75,
    });
    if (res.canceled || !res.assets[0]) return;

    try {
      const savedUri = await copyImageToDrafts(res.assets[0].uri, draft.imageUri);
      console.log('SAVED_DRAFT_URI:', savedUri);
      dispatch({ type: 'IMAGE_SET', imageUri: savedUri });
      setLogText('IMAGE_SET -> consent reset, ConsentPending');
    } catch (err) {
      setLogText(`Copy image error: ${String(err)}`);
    }
  }, [dispatch, draft.imageUri]);

  const handleUpload = useCallback(async () => {
    try {
      const jobId = await triggerUpload(async (currentDraft) => {
        const resp = await uploadRoomJob(currentDraft, {
          debugScenario: debugScenario || undefined,
        });
        setLogText(
          `Uploaded (${resp.replayed ? '200 replay' : '202 new'}) -> ${resp.jobId}`
        );
        return { jobId: resp.jobId };
      });
      if (!jobId) {
        setLogText(`Upload blocked (step=${draft.step}, consent=${draft.consentAccepted})`);
      }
    } catch (err) {
      if (err instanceof ApiRequestError) {
        console.log('UPLOAD_ERR', err.status, err.code, err.retryAfterMs, err.message);
        setLogText(`API ${err.status} [${err.code ?? 'ERR'}]: ${err.message}`);
      } else {
        console.log('UPLOAD_ERR', err);
        setLogText(`Upload error: ${String(err)}`);
      }
    }
  }, [debugScenario, draft.consentAccepted, draft.step, triggerUpload]);

  const handleRetryServerJob = useCallback(async () => {
    if (!draft.jobId) {
      await handleUpload();
      return;
    }
    try {
      const job = await retryAnalysisJob(
        draft.jobId,
        draft.deviceId,
        debugScenario || undefined
      );
      const next: RoomDraft = { ...draft, step: 'Analyzing', jobId: job.jobId };
      setDraft(next);
      await saveDraftJson(next);
      setLogText(`Retry attempt #${job.attempt} -> Analyzing`);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        const recovered = transitionDraft(draft, { type: 'REUPLOAD_LOST_JOB' }).draft;
        setDraft(recovered);
        await saveDraftJson(recovered);
        setLogText('Job expired/lost on retry -> re-send POST with same key');
      } else {
        setLogText(`Retry error: ${String(err)}`);
      }
    }
  }, [debugScenario, draft, handleUpload, setDraft]);

  const handleSimulateLostFile = useCallback(async () => {
    if (!draft.imageUri) {
      setLogText('No imageUri to delete');
      return;
    }
    try {
      await FileSystem.deleteAsync(draft.imageUri, { idempotent: true });
      setLogText('Deleted physical file! Now force-close & reopen app.');
    } catch (err) {
      setLogText(`Simulate lost file error: ${String(err)}`);
    }
  }, [draft.imageUri]);

  const handleClear = useCallback(async () => {
    await clearDraftAndImage(draft.imageUri);
    const fresh = createEmptyDraft(undefined, draft.deviceId);
    setDraft(fresh);
    await saveDraftJson(fresh);
    setLogText('Cleared draft & managed image');
  }, [draft.deviceId, draft.imageUri, setDraft]);

  const canUpload =
    !isUploadLocked &&
    draft.step !== 'Uploading' &&
    draft.step !== 'Analyzing' &&
    Boolean(draft.imageUri) &&
    !draft.imageMissing &&
    draft.consentAccepted;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>NestDecor — Contract v1.1.0 Test UI</Text>
        {serverWarming ? (
          <Text style={styles.warn}>Waking up the server on Render...</Text>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.meta}>
            Step: <Text style={styles.bold}>{draft.step}</Text> | FG: {String(isForeground)} | Poll:{' '}
            {String(isPolling)} | ErrAttempt: {attempt}
          </Text>
          <Text style={styles.meta}>
            Consent: {String(draft.consentAccepted)} | Missing: {String(draft.imageMissing)}
          </Text>
          <Text style={styles.meta}>DeviceId: {draft.deviceId}</Text>
          <Text style={styles.meta}>BootId: {draft.bootId ?? '-'}</Text>
          <Text style={styles.meta}>JobId: {draft.jobId ?? '-'}</Text>
          <Text style={styles.meta}>Idempotency-Key: {draft.idempotencyKey ?? '-'}</Text>
          {lastError ? <Text style={styles.errText}>LastError: {lastError}</Text> : null}
        </View>

        {draft.imageUri ? (
          <Image source={{ uri: draft.imageUri }} style={styles.preview} />
        ) : (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderText}>
              {draft.imageMissing ? 'Ảnh draft đã mất (imageMissing = true)' : 'Chưa có ảnh'}
            </Text>
          </View>
        )}

        <TextInput
          style={styles.input}
          placeholder="Budget VND (e.g. 3000000)"
          placeholderTextColor="#777"
          keyboardType="numeric"
          value={draft.budget ? String(draft.budget) : ''}
          onChangeText={(t) =>
            setDraft((prev) => ({ ...prev, budget: t ? Number(t.replace(/\D/g, '')) : null }))
          }
        />

        <View style={styles.row}>
          <TextInput
            style={[styles.input, styles.half]}
            placeholder="minItems (1-20)"
            placeholderTextColor="#777"
            keyboardType="numeric"
            value={draft.minItems ? String(draft.minItems) : ''}
            onChangeText={(t) =>
              setDraft((prev) => ({ ...prev, minItems: t ? Number(t.replace(/\D/g, '')) : null }))
            }
          />
          <TextInput
            style={[styles.input, styles.half]}
            placeholder="maxItems (1-20)"
            placeholderTextColor="#777"
            keyboardType="numeric"
            value={draft.maxItems ? String(draft.maxItems) : ''}
            onChangeText={(t) =>
              setDraft((prev) => ({ ...prev, maxItems: t ? Number(t.replace(/\D/g, '')) : null }))
            }
          />
        </View>

        <TextInput
          style={styles.input}
          placeholder="Style: auto | minimalism | scandinavian | vintage"
          placeholderTextColor="#777"
          value={draft.style}
          onChangeText={(style) => setDraft((prev) => ({ ...prev, style }))}
        />

        <TextInput
          style={styles.input}
          placeholder="Prompt (<= 500 chars)"
          placeholderTextColor="#777"
          value={draft.prompt}
          onChangeText={(prompt) => setDraft((prev) => ({ ...prev, prompt }))}
        />

        <Text style={styles.meta}>X-Debug-Scenario (test only):</Text>
        <View style={styles.row}>
          {DEBUG_SCENARIOS.map((sc) => (
            <TouchableOpacity
              key={sc || 'none'}
              style={[styles.chip, debugScenario === sc && styles.chipActive]}
              onPress={() => setDebugScenario(sc)}
            >
              <Text style={styles.chipText}>{sc || 'off'}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.row}>
          <Btn label="Chọn ảnh" onPress={handlePickImage} />
          <Btn label="Consent OK" onPress={() => dispatch({ type: 'ACCEPT_CONSENT' })} />
        </View>

        <View style={styles.row}>
          <Btn
            label={draft.step === 'Uploading' ? 'Uploading...' : 'Upload'}
            disabled={!canUpload}
            onPress={handleUpload}
          />
          <Btn
            label="Retry Job"
            disabled={draft.step !== 'Failed' || isUploadLocked}
            onPress={handleRetryServerJob}
          />
          <Btn label="Pause" onPress={() => dispatch({ type: 'PAUSE_FLOW' })} />
          <Btn label="Resume" onPress={() => dispatch({ type: 'RESUME_FLOW' })} />
        </View>

        <View style={styles.row}>
          <Btn label="Simulate Lost File" onPress={handleSimulateLostFile} disabled={!draft.imageUri} />
          <Btn label="Reset" onPress={() => dispatch({ type: 'RESET_TO_EDITING' })} />
          <Btn label="Xóa Draft" onPress={handleClear} />
        </View>

        <View style={styles.logBox}>
          <Text style={styles.logText}>{logText}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Btn({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.btn, disabled && styles.btnDisabled]}
      onPress={onPress}
      disabled={disabled}
    >
      <Text style={styles.btnText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#111',
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight ?? 24 : 0,
  },
  container: { padding: 16, gap: 10 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  warn: { color: '#fbd38d', fontSize: 12 },
  card: {
    backgroundColor: '#181818',
    padding: 12,
    borderRadius: 8,
    gap: 4,
    borderWidth: 1,
    borderColor: '#2c2c2c',
  },
  meta: { color: '#ccc', fontSize: 12 },
  bold: { color: '#ffd166', fontWeight: '700' },
  errText: { color: '#fc8181', fontSize: 12 },
  preview: { width: '100%', height: 190, borderRadius: 8, backgroundColor: '#222' },
  placeholder: {
    height: 130,
    borderRadius: 8,
    backgroundColor: '#222',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: { color: '#aaa', fontSize: 13 },
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    borderWidth: 1,
    borderColor: '#444',
    borderRadius: 8,
    padding: 10,
  },
  half: { flex: 1, minWidth: 120 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: {
    backgroundColor: '#222',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#444',
  },
  chipActive: { backgroundColor: '#744210', borderColor: '#f6ad55' },
  chipText: { color: '#fff', fontSize: 11 },
  btn: {
    backgroundColor: '#2b6cb0',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  btnDisabled: { backgroundColor: '#555', opacity: 0.6 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  logBox: { backgroundColor: '#181818', padding: 12, borderRadius: 8, marginTop: 4 },
  logText: { color: '#9ae6b4', fontSize: 12 },
});

export default wrapRootComponent(App, loadConfig());