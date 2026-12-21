import React, { useCallback, useState } from 'react';
import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getLocalLog } from './monitor';
import { formatSummary, summarizeEvents } from './summary';

/**
 * Hidden developer panel (show it behind a long-press or a debug flag).
 * Lets the team read the metrics on the phone and export the raw log when
 * the participant's phone could not reach the analytics server.
 */
export function MonitoringDebugPanel() {
    const [text, setText] = useState('Nhấn "Cập nhật" để xem số liệu');

    const refresh = useCallback(() => {
        const log = getLocalLog();
        if (!log) {
            setText('Monitoring chưa khởi tạo');
            return;
        }
        const events = log.getEvents();
        setText(events.length === 0 ? 'Chưa có sự kiện nào' : formatSummary(summarizeEvents(events)));
    }, []);

    const exportLog = useCallback(async () => {
        const log = getLocalLog();
        if (!log) return;
        await log.flush();
        await Share.share({ message: log.exportJson(), title: 'nestdecor-monitoring-log.json' });
    }, []);

    const clearLog = useCallback(async () => {
        await getLocalLog()?.clear();
        setText('Đã xóa log cục bộ');
    }, []);

    return (
        <View style={styles.box}>
            <Text style={styles.title}>Monitoring (chỉ dành cho nhóm)</Text>
            <Text style={styles.body}>{text}</Text>
            <View style={styles.row}>
                <Btn label="Cập nhật" onPress={refresh} />
                <Btn label="Xuất log" onPress={exportLog} />
                <Btn label="Xóa log" onPress={clearLog} />
            </View>
        </View>
    );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
    return (
        <TouchableOpacity style={styles.btn} onPress={onPress}>
            <Text style={styles.btnText}>{label}</Text>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    box: { backgroundColor: '#181818', padding: 12, borderRadius: 8, gap: 8 },
    title: { color: '#ffd166', fontWeight: '700' },
    body: { color: '#9ae6b4', fontSize: 12 },
    row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    btn: { backgroundColor: '#2b6cb0', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
    btnText: { color: '#fff', fontWeight: '600' },
});
