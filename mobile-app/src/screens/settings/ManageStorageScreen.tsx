import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, ActivityIndicator, Alert } from 'react-native';
import { databases, DATABASE_ID, PROFILES_COLLECTION_ID } from '../../lib/appwrite';
import { useAuth } from '../../lib/AuthContext';
import StorageActionSheet from '../../components/StorageActionSheet';
import {
  calculateStorageUsage,
  deleteChatMedia,
  type ChatStorageItem,
} from '../../../services/storageManagement';

/**
 * Format byte counts for storage summaries in the UI.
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

type SortMode = 'size' | 'recent';

type Props = {
  onBack: () => void;
};

/**
 * Show per-conversation media usage and let the user clear selected downloads.
 */
export default function ManageStorageScreen({ onBack }: Props) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ChatStorageItem[]>([]);
  const [sortMode, setSortMode] = useState<SortMode>('size');
  const [selected, setSelected] = useState<ChatStorageItem | null>(null);

  /**
   * Resolve a readable conversation name, including direct-message profiles.
   */
  const resolveConversationName = useCallback(
    async (conversationId: string) => {
      if (conversationId.startsWith('dm_') && user?.$id) {
        const parts = conversationId.replace(/^dm_/, '').split('_');
        const otherId = parts.find((p) => p && p !== user.$id);
        if (otherId) {
          try {
            const doc = await databases.getDocument(DATABASE_ID, PROFILES_COLLECTION_ID, otherId);
            const name = (doc as any)?.displayName;
            if (name) return String(name);
          } catch {}
        }
      }
      return conversationId;
    },
    [user?.$id]
  );

  /**
   * Reload the storage breakdown for all chat conversations.
   */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const breakdown = await calculateStorageUsage({ resolveConversationName });
      setItems(breakdown.chatBreakdown);
    } finally {
      setLoading(false);
    }
  }, [resolveConversationName]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const sorted = useMemo(() => {
    const copy = [...items];
    if (sortMode === 'recent') {
      copy.sort((a, b) => b.lastActive - a.lastActive);
    } else {
      copy.sort((a, b) => b.totalSize - a.totalSize);
    }
    return copy;
  }, [items, sortMode]);

  /**
   * Clear the selected media categories for the active conversation.
   */
  const onClearSelected = useCallback(
    async (opts: { clearImages: boolean; clearVideos: boolean; clearFiles: boolean }) => {
      if (!selected) return;

      try {
        if (opts.clearImages) await deleteChatMedia(selected.conversationId, 'image');
        if (opts.clearVideos) await deleteChatMedia(selected.conversationId, 'video');
        if (opts.clearFiles) {
          await deleteChatMedia(selected.conversationId, 'file');
          await deleteChatMedia(selected.conversationId, 'audio');
        }
        await refresh();
      } catch (e: any) {
        Alert.alert('Error', e?.message || 'Failed to clear media');
      }
    },
    [selected, refresh]
  );

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={onBack}>
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-xl">Manage Chat Data</Text>
          <View style={{ width: 60 }} />
        </View>

        <View className="mt-3 flex-row">
          <TouchableOpacity
            onPress={() => setSortMode('size')}
            className={`mr-2 px-3 py-2 rounded-full ${sortMode === 'size' ? 'bg-[#01294D]' : 'bg-white/10'}`}
          >
            <Text className={`${sortMode === 'size' ? 'text-[#5eb3f8]' : 'text-slate-300'} text-xs font-medium`}>By Size</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSortMode('recent')}
            className={`px-3 py-2 rounded-full ${sortMode === 'recent' ? 'bg-[#01294D]' : 'bg-white/10'}`}
          >
            <Text className={`${sortMode === 'recent' ? 'text-[#5eb3f8]' : 'text-slate-300'} text-xs font-medium`}>By Recent</Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5eb3f8" />
        </View>
      ) : (
        <FlatList
          data={sorted}
          keyExtractor={(it) => it.conversationId}
          contentContainerStyle={{ padding: 16 }}
          ListEmptyComponent={
            <View className="py-12 items-center">
              <Text className="text-slate-400">No downloaded chat media yet.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              onPress={() => setSelected(item)}
              className="bg-[#050C19] border border-white/10 rounded-2xl p-4 mb-3"
            >
              <View className="flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-white font-semibold" numberOfLines={1}>
                    {item.conversationName}
                  </Text>
                  <Text className="text-slate-500 text-xs mt-1">
                    Images {formatBytes(item.imageSize)} • Videos {formatBytes(item.videoSize)} • Files {formatBytes(item.fileSize)}
                  </Text>
                </View>
                <Text className="text-[#5eb3f8] font-semibold">{formatBytes(item.totalSize)}</Text>
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      <StorageActionSheet
        visible={!!selected}
        item={selected}
        onClose={() => setSelected(null)}
        onClear={onClearSelected}
      />
    </View>
  );
}
