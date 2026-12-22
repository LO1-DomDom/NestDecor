import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';
import { copyImageToDrafts } from './draftStorage';

export async function preparePhoto(asset: ImagePickerAsset) {
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > 1536)
    ctx.resize(
      asset.width >= asset.height ? { width: 1536 } : { height: 1536 },
    );
  const img = await ctx.renderAsync();
  const file = await img.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.82,
    base64: Platform.OS === 'web',
  });
  const uri =
    Platform.OS === 'web' && file.base64
      ? 'data:image/jpeg;base64,' + file.base64
      : await copyImageToDrafts(file.uri);
  return { uri, ratio: file.width / file.height };
}
