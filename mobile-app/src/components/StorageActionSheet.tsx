import React, { useMemo, useState } from 'react';
import { Modal, View, Text, TouchableOpacity } from 'react-native';
import type { ChatStorageItem } from '../../services/storageManagement';

/**
 * Format byte counts for the storage cleanup toggles.
 */
const formatBytes = (bytes: number) => {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

type Props = {
  visible: boolean;
  item: ChatStorageItem | null;
  onClose: () => void;
  onClear: (opts: { clearImages: boolean; clearVideos: boolean; clearFiles: boolean }) => Promise<void>;
};

/**
 * Present per-chat media cleanup options in a bottom sheet.
 */
export default function StorageActionSheet({ visible, item, onClose, onClear }: Props) {
  const [clearImages, setClearImages] = useState(true);
  const [clearVideos, setClearVideos] = useState(true);
  const [clearFiles, setClearFiles] = useState(true);
  const [working, setWorking] = useState(false);

  const sizes = useMemo(() => {
    if (!item) {
      return { image: 0, video: 0, file: 0 };
    }
    return {
      image: item.imageSize,
      video: item.videoSize,
      file: item.fileSize,
    };
  }, [item]);

  /**
   * Run the selected cleanup action and close the sheet on success.
   */
  const doClear = async () => {
    if (!item) return;
    if (!clearImages && !clearVideos && !clearFiles) return;
    setWorking(true);
    try {
      await onClear({ clearImages, clearVideos, clearFiles });
      onClose();
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity activeOpacity={1} onPress={onClose} className="flex-1 bg-black/60 justify-end">
        <TouchableOpacity activeOpacity={1} onPress={() => {}} className="bg-[#050C19] border-t border-white/10 rounded-t-3xl p-5">
          <Text className="text-white text-lg font-bold">Clear chat media</Text>
          <Text className="text-slate-400 text-sm mt-1">
            {item?.conversationName || 'Chat'}
          </Text>

          <View className="mt-4">
            <TouchableOpacity
              onPress={() => setClearImages((v) => !v)}
              className="flex-row items-center justify-between py-3 border-b border-white/10"
              disabled={working || sizes.image <= 0}
            >
              <Text className="text-slate-200">Images ({formatBytes(sizes.image)})</Text>
              <Text className="text-[#5eb3f8] font-medium">{clearImages ? '✓' : ' '}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setClearVideos((v) => !v)}
              className="flex-row items-center justify-between py-3 border-b border-white/10"
              disabled={working || sizes.video <= 0}
            >
              <Text className="text-slate-200">Videos ({formatBytes(sizes.video)})</Text>
              <Text className="text-[#5eb3f8] font-medium">{clearVideos ? '✓' : ' '}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setClearFiles((v) => !v)}
              className="flex-row items-center justify-between py-3"
              disabled={working || sizes.file <= 0}
            >
              <Text className="text-slate-200">Files ({formatBytes(sizes.file)})</Text>
              <Text className="text-[#5eb3f8] font-medium">{clearFiles ? '✓' : ' '}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={doClear}
            disabled={working || (!clearImages && !clearVideos && !clearFiles)}
            className={`mt-4 rounded-xl py-3 items-center ${working ? 'bg-red-600/50' : 'bg-red-600'}`}
          >
            <Text className="text-white font-semibold">{working ? 'Clearing…' : 'Clear Selected'}</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={onClose} disabled={working} className="mt-3 rounded-xl py-3 items-center bg-white/10">
            <Text className="text-slate-200 font-medium">Cancel</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}
