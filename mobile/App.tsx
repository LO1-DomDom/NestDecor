import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { createEmptyDraft, RoomDraft } from './src/types/draft';
import {
  clearDraftAndImage,
  copyImageToDrafts,
  loadDraftWithCheck,
  saveDraftJson,
} from './src/services/draftStorage';
import { useDraftAutoSave } from './src/hooks/useDraftAutoSave';
import { useRoomFlow } from './src/hooks/useRoomFlow';

export default function App() {
  const [bootLoaded, setBootLoaded] = useState(false);
  const [logText, setLogText] = useState('Ready');

  const { draft, setDraft, dispatch, triggerUpload, isUploadLocked } = useRoomFlow(
    createEmptyDraft()
  );

  // Task 1: auto-save debounce 400ms + flush khi xuống nền
  useDraftAutoSave(bootLoaded ? draft : null, 400);

  useEffect(() => {
    (async () => {
      try {
        const restored = await loadDraftWithCheck();
        if (restored) {
          setDraft(restored);
          setLogText(`Restored: step=${restored.step}, missing=${restored.imageMissing}`);
        } else {
          setLogText('No draft found');
        }
      } catch (err) {
        setLogText(`Restore error: ${String(err)}`);
      } finally {
        setBootLoaded(true);
      }
    })();
  }, [setDraft]);

  const handlePickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setLogText('Permission denied');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
    });
    if (res.canceled || !res.assets[0]) return;

    const savedUri = await copyImageToDrafts(res.assets[0].uri, draft.imageUri);
    const ok = dispatch({ type: 'IMAGE_SET', imageUri: savedUri });
    setLogText(`IMAGE_SET (${ok}): ${savedUri}`);
  };

  const handleUpload = async () => {
    const jobId = await triggerUpload(async () => {
      // Mock upload 1.5s để test khóa double-tap khi Uploading
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return { jobId: `job_${Date.now()}` };
    });
    if (jobId) {
      setLogText(`Uploaded -> Analyzing (${jobId})`);
    } else {
      setLogText(`Upload blocked (step=${draft.step}, consent=${draft.consentAccepted})`);
    }
  };

  const handleClear = async () => {
    await clearDraftAndImage(draft.imageUri);
    const fresh = createEmptyDraft();
    setDraft(fresh);
    await saveDraftJson(fresh);
    setLogText('Cleared draft & managed image');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>NestDecor — Task 1 & 2 Test UI</Text>

        <Text style={styles.meta}>
          Step: <Text style={styles.bold}>{draft.step}</Text> | Consent:{' '}
          {String(draft.consentAccepted)} | Missing: {String(draft.imageMissing)}
        </Text>
        <Text style={styles.meta}>JobId: {draft.jobId ?? '-'}</Text>
        <Text style={styles.meta}>Idempotency: {draft.idempotencyKey ?? '-'}</Text>

        {draft.imageUri ? (
          <Image source={{ uri: draft.imageUri }} style={styles.preview} />
        ) : (
          <View style={styles.placeholder}>
            <Text>{draft.imageMissing ? 'Ảnh draft đã mất (imageMissing)' : 'Chưa có ảnh'}</Text>
          </View>
        )}

        <TextInput
          style={styles.input}
          placeholder="Prompt (test debounce 400ms)"
          value={draft.prompt}
          onChangeText={(prompt) => setDraft((prev: RoomDraft) => ({ ...prev, prompt }))}
        />

        <View style={styles.row}>
          <Btn label="Chọn ảnh" onPress={handlePickImage} />
          <Btn
            label="Consent OK"
            onPress={() => dispatch({ type: 'ACCEPT_CONSENT' })}
          />
        </View>

        <View style={styles.row}>
          <Btn
            label={isUploadLocked ? 'Uploading...' : 'Upload (test 2x tap)'}
            disabled={isUploadLocked}
            onPress={handleUpload}
          />
          <Btn
            label="Pause"
            onPress={() => dispatch({ type: 'PAUSE_FLOW' })}
          />
        </View>

        <View style={styles.row}>
          <Btn label="Resume" onPress={() => dispatch({ type: 'RESUME_FLOW' })} />
          <Btn label="Fail" onPress={() => dispatch({ type: 'ANALYSIS_FAILED' })} />
          <Btn label="Reset" onPress={() => dispatch({ type: 'RESET_TO_EDITING' })} />
        </View>

        <Btn label="Xóa Draft" onPress={handleClear} />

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
  safe: { flex: 1, backgroundColor: '#111' },
  container: { padding: 16, gap: 10 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  meta: { color: '#ccc', fontSize: 13 },
  bold: { color: '#ffd166', fontWeight: '700' },
  preview: { width: '100%', height: 200, borderRadius: 8, backgroundColor: '#222' },
  placeholder: {
    height: 140,
    borderRadius: 8,
    backgroundColor: '#222',
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    borderWidth: 1,
    borderColor: '#444',
    borderRadius: 8,
    padding: 10,
  },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btn: {
    backgroundColor: '#2b6cb0',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  btnDisabled: { backgroundColor: '#555', opacity: 0.6 },
  btnText: { color: '#fff', fontWeight: '600' },
  logBox: { backgroundColor: '#181818', padding: 12, borderRadius: 8, marginTop: 6 },
  logText: { color: '#9ae6b4', fontSize: 12 },
});