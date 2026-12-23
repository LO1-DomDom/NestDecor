import { styles } from '../types/preferences';
import React from 'react';
import {
  View,
  Pressable,
  Text,
  StyleSheet,
  Image,
  ImageSourcePropType,
} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
export type Icon = React.ComponentProps<typeof Feather>['name'];
export const green = '#146B55',
  ink = '#1B302B',
  muted = '#5B6862',
  mint = '#EAF2EB',
  paper = '#F6F8F4',
  line = '#D9E3DA';
export const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  h: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.8,
    color: ink,
  },
  title: { fontSize: 18, fontWeight: '700', color: ink, letterSpacing: -0.35 },
  label: { fontSize: 15, fontWeight: '600', color: ink, lineHeight: 21 },
  body: { fontSize: 14, color: muted, lineHeight: 21 },
  small: { color: green, fontWeight: '700', fontSize: 11, letterSpacing: 1.2 },
  card: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#E5EAE4',
    padding: 16,
    borderRadius: 20,
    gap: 12,
  },
  input: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#BFCEC3',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 50,
    fontSize: 16,
    color: ink,
  },
  note: { padding: 14, backgroundColor: mint, borderRadius: 14, gap: 8 },
  photo: { width: 62, height: 62, borderRadius: 13, backgroundColor: mint },
});
export function Button({
  text,
  onPress,
  icon,
  soft = false,
  disabled = false,
  flex = false,
}: {
  text: string;
  onPress: () => void;
  icon?: Icon;
  soft?: boolean;
  disabled?: boolean;
  flex?: boolean;
}) {
  const color = soft ? green : 'white';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        {
          justifyContent: 'center',
          paddingHorizontal: 12,
          paddingVertical: 12,
          minHeight: 48,
          borderRadius: 15,
          backgroundColor: soft ? mint : green,
          opacity: disabled ? 0.45 : pressed ? 0.76 : 1,
          flex: flex ? 1 : undefined,
        },
      ]}
    >
      {icon && <Feather name={icon} size={18} color={color} />}
      <Text style={[s.label, { color, flexShrink: 1, textAlign: 'center' }]}>
        {text}
      </Text>
    </Pressable>
  );
}
export function Chip({
  text,
  active,
  onPress,
}: {
  text: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: 14,
        justifyContent: 'center',
        borderRadius: 22,
        borderWidth: 1,
        borderColor: active ? green : line,
        backgroundColor: active ? green : 'white',
      }}
    >
      <Text style={[s.label, { color: active ? 'white' : ink, fontSize: 14 }]}>
        {text}
      </Text>
    </Pressable>
  );
}
export function Link({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: 'center' }}
    >
      <Text style={[s.label, { color: green, fontSize: 14 }]}>{text}</Text>
    </Pressable>
  );
}
export const hero: ImageSourcePropType = require('../../assets/rooms/home.jpg');
export const stylesList = [
  {
    id: 'minimalism',
    name: styles.minimalism,
    image: require('../../assets/rooms/clean.jpg'),
  },
  {
    id: 'vintage',
    name: styles.vintage,
    image: require('../../assets/rooms/vintage.jpg'),
  },
  {
    id: 'scandinavian',
    name: styles.scandinavian,
    image: require('../../assets/rooms/nordic.jpg'),
  },
];
export function Styles({
  value,
  onPick,
}: {
  value: string;
  onPick: (id: string) => void;
}) {
  return (
    <View style={s.row}>
      {stylesList.map(({ id, name, image }) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityState={{ selected: id === value }}
          onPress={() => onPick(id)}
          style={{ flex: 1, gap: 7 }}
        >
          <Image
            source={image}
            style={{
              width: '100%',
              height: 102,
              borderRadius: 16,
              borderWidth: id === value ? 3 : 0,
              borderColor: green,
            }}
          />
          <Text
            style={[
              s.label,
              {
                color: id === value ? green : ink,
                textAlign: 'center',
                fontSize: 14,
              },
            ]}
          >
            {name}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
