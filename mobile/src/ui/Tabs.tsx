import { View, Text, Pressable } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { green, mint, muted, s } from './kit';

const tabs = [
  { id: 'home', icon: 'home', label: 'Trang chủ' },
  { id: 'room', icon: 'camera', label: 'Thiết kế' },
  { id: 'saved', icon: 'bookmark', label: 'Đã lưu' },
] as const;
export type Tab = (typeof tabs)[number]['id'];

export default function Tabs({
  screen,
  navigate,
}: {
  screen: Tab;
  navigate: (tab: Tab) => void;
}) {
  return (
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
      {tabs.map(({ id: tab, icon, label }) => (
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
          onPress={() => navigate(tab)}
        >
          <Feather
            name={icon}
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
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
