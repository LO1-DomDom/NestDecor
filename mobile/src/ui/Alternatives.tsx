import React from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Feather from '@expo/vector-icons/Feather';
import { Button, green, ink, line, paper, s } from './kit';
import { Item, Offer, labels, money, options } from '../types/plan';
import { ShopLink, Thumb } from './Product';

export function Alternatives({
  item,
  current,
  total,
  budget,
  choose,
  close,
  used,
}: {
  item: Item;
  current: Offer | null;
  total: number;
  budget: number;
  choose: (id: string) => void;
  close: () => void;
  used: Set<string>;
}) {
  const rows = options(item).filter((o) => o.id !== current?.id);
  return (
    <Modal transparent visible animationType="slide" onRequestClose={close}>
      <View style={ui.shade}>
        <Pressable
          accessibilityLabel="Đóng danh sách"
          accessibilityRole="button"
          style={StyleSheet.absoluteFill}
          onPress={close}
        />
        <SafeAreaView edges={['bottom']} style={ui.sheet}>
          <View
            style={[
              s.row,
              { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 12 },
            ]}
          >
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={s.small}>
                THAY SẢN PHẨM ·{' '}
                {(labels[item.category] ?? item.category).toUpperCase()}
              </Text>
              <Text style={s.title}>Các lựa chọn thay thế</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              onPress={close}
              style={ui.close}
            >
              <Feather name="x" size={22} color={ink} />
            </Pressable>
          </View>
          <View style={ui.current}>
            {current && <Thumb url={current.imageUrl} />}
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.body}>
                {current
                  ? 'Đang chọn · ' + money(current.priceVnd)
                  : 'Đã bỏ món này'}
              </Text>
              <Text style={s.label} numberOfLines={1}>
                {current?.title ?? item.title}
              </Text>
              <Text style={s.body}>Ngân sách {money(budget)}</Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            {rows.map((o) => {
              const after = total - (current?.priceVnd ?? 0) + o.priceVnd;
              const left = budget - after;
              const original = o.id === item.id;
              const duplicate = used.has(o.productUrl);
              return (
                <View key={o.id} style={s.card}>
                  <View style={s.row}>
                    <Thumb url={o.imageUrl} />
                    <View style={{ flex: 1, gap: 4 }}>
                      {original && <Text style={s.small}>GỢI Ý BAN ĐẦU</Text>}
                      <Text style={s.label}>{o.title}</Text>
                      <Text style={[s.title, { color: green }]}>
                        {money(o.priceVnd)}
                      </Text>
                    </View>
                  </View>
                  {!!o.fit && <Text style={s.body}>{o.fit}</Text>}
                  <View
                    style={[
                      s.note,
                      { gap: 2 },
                      left < 0 && { backgroundColor: '#FFF1E7' },
                    ]}
                  >
                    <Text style={s.label}>Tổng mới {money(after)}</Text>
                    <Text
                      style={[s.body, { color: left < 0 ? '#993920' : green }]}
                    >
                      {left < 0
                        ? 'Vượt ngân sách ' + money(-left)
                        : 'Còn ' + money(left)}
                    </Text>
                  </View>
                  <View
                    style={[
                      s.row,
                      { flexWrap: 'wrap', justifyContent: 'space-between' },
                    ]}
                  >
                    <ShopLink product={o} />
                    <Button
                      soft={left < 0}
                      disabled={duplicate}
                      text={
                        duplicate
                          ? 'Đã chọn ở nhóm khác'
                          : original
                            ? 'Chọn lại'
                            : left < 0
                              ? 'Thử thay'
                              : 'Chọn món'
                      }
                      onPress={() => choose(o.id)}
                    />
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
const ui = StyleSheet.create({
  shade: {
    flex: 1,
    backgroundColor: 'rgba(12,32,26,0.42)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheet: {
    width: '100%',
    maxWidth: 580,
    maxHeight: '92%',
    backgroundColor: paper,
    borderTopRightRadius: 24,
    borderTopLeftRadius: 24,
    overflow: 'hidden',
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
  },
  current: {
    ...s.row,
    borderBottomWidth: 1,
    borderBottomColor: line,
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
});
