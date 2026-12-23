import { useState } from 'react';
import { View, Image, Linking, Alert } from 'react-native';
import { green, s, Link } from './kit';
import type { Offer } from '../types/plan';
import Feather from '@expo/vector-icons/Feather';

export function Thumb({ url }: { url?: string }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  return url && url !== failedUrl ? (
    <Image
      source={{ uri: url }}
      onError={() => setFailedUrl(url)}
      style={s.photo}
      resizeMode="contain"
    />
  ) : (
    <View style={[s.photo, { alignItems: 'center', justifyContent: 'center' }]}>
      <Feather name="shopping-bag" size={22} color={green} />
    </View>
  );
}

export function ShopLink({ product }: { product: Offer }) {
  if (!/^https:\/\//i.test(product.productUrl)) return null;
  return (
    <Link
      text={'Xem giá tại ' + product.source}
      onPress={() => {
        Linking.openURL(product.productUrl).catch(() =>
          Alert.alert('Không mở được liên kết'),
        );
      }}
    />
  );
}
