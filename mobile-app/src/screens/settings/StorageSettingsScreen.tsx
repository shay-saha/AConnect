import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Alert, Switch, type DimensionValue } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { useStorageSettings } from '../../../hooks/useStorageSettings';
import { calculateStorageUsage, clearGlobalCache } from '../../../services/storageManagement';

/**
 * Format byte counts for the storage summary UI.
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
  onBack: () => void;
  onManageChats: () => void;
};

/**
 * Show storage usage, cache controls, and auto-download preferences.
 */
export default function StorageSettingsScreen({ onBack, onManageChats }: Props) {
  const { settings, loading: settingsLoading, update } = useStorageSettings();
  const [loading, setLoading] = useState(true);
  const [totalUsed, setTotalUsed] = useState(0);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);

  /**
   * Refresh device storage metrics and local chat-media usage totals.
   */
  const refreshUsage = useCallback(async () => {
    setLoading(true);
    try {
      const usage = await calculateStorageUsage({ verifyOnDisk: true });
      setTotalUsed(usage.totalUsed);

      try {
        const freeSpace = await FileSystem.getFreeDiskStorageAsync();
        const totalSpace = await FileSystem.getTotalDiskCapacityAsync();
        setFreeBytes(freeSpace);
        setTotalBytes(totalSpace);
      } catch {
        setFreeBytes(null);
        setTotalBytes(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUsage();
  }, [refreshUsage]);

  const usedRatio = useMemo(() => {
    if (!totalBytes || totalBytes <= 0) return 0;
    return Math.min(1, Math.max(0, totalUsed / totalBytes));
  }, [totalUsed, totalBytes]);

  const usedWidth = useMemo(() => `${(usedRatio * 100).toFixed(1)}%` as DimensionValue, [usedRatio]);

  /**
   * Confirm and clear orphaned cached files from local storage.
   */
  const onClearCache = async () => {
    Alert.alert(
      'Clear cache?',
      'This removes orphaned/unlinked downloaded files to free space. It will not delete messages from the server.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setClearing(true);
            try {
              const res = await clearGlobalCache();
              await refreshUsage();
              Alert.alert('Done', `Deleted ${res.deletedFiles} file(s) (${formatBytes(res.deletedBytes)}).`);
            } catch (e: any) {
              Alert.alert('Error', e?.message || 'Failed to clear cache');
            } finally {
              setClearing(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <View className="flex-row items-center">
          <TouchableOpacity onPress={onBack} className="mr-4">
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-xl">Storage</Text>
        </View>
      </View>

      <View className="p-4">
        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-5">
          <Text className="text-white font-semibold text-lg">Device storage</Text>

          {loading ? (
            <View className="py-6 items-center">
              <ActivityIndicator color="#5eb3f8" />
            </View>
          ) : (
            <>
              <Text className="text-slate-300 mt-2">Chat media used: {formatBytes(totalUsed)}</Text>
              {totalBytes != null && freeBytes != null ? (
                <Text className="text-slate-500 text-xs mt-1">
                  Free: {formatBytes(freeBytes)} • Total: {formatBytes(totalBytes)}
                </Text>
              ) : null}

              <View className="mt-4 h-3 rounded-full bg-white/10 overflow-hidden">
                <View
                  style={{ width: usedWidth }}
                  className="h-3 bg-[#5eb3f8]"
                />
              </View>
            </>
          )}

          <View className="flex-row mt-5">
            <TouchableOpacity
              onPress={onClearCache}
              disabled={clearing}
              className={`flex-1 mr-2 rounded-xl py-3 items-center ${clearing ? 'bg-red-600/40' : 'bg-red-600/20 border border-red-500/30'}`}
            >
              <Text className="text-red-300 font-medium">{clearing ? 'Clearing…' : 'Clear Cache'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onManageChats}
              className="flex-1 ml-2 rounded-xl py-3 items-center bg-[#01294D]"
            >
              <Text className="text-[#5eb3f8] font-medium">Manage Chat Data</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-5 mt-4">
          <Text className="text-white font-semibold text-lg">Auto-download</Text>

          <View className="flex-row items-center justify-between mt-4">
            <View className="flex-1 pr-4">
              <Text className="text-slate-200">Wi‑Fi only</Text>
              <Text className="text-slate-500 text-xs mt-1">Only auto-download when on Wi‑Fi.</Text>
            </View>
            {settingsLoading ? <ActivityIndicator color="#5eb3f8" /> : (
              <Switch
                value={settings.autoDownloadWiFiOnly}
                onValueChange={(v) => {
                  void update({ autoDownloadWiFiOnly: v });
                }}
              />
            )}
          </View>

          <View className="flex-row items-center justify-between mt-4">
            <View className="flex-1 pr-4">
              <Text className="text-slate-200">Auto-download images</Text>
              <Text className="text-slate-500 text-xs mt-1">Downloads small images automatically in chat.</Text>
            </View>
            {settingsLoading ? <ActivityIndicator color="#5eb3f8" /> : (
              <Switch
                value={settings.autoDownloadImages}
                onValueChange={(v) => {
                  void update({ autoDownloadImages: v });
                }}
              />
            )}
          </View>

          <View className="flex-row items-center justify-between mt-4">
            <View className="flex-1 pr-4">
              <Text className="text-slate-200">Auto-download videos</Text>
              <Text className="text-slate-500 text-xs mt-1">Default off (videos can be large).</Text>
            </View>
            {settingsLoading ? <ActivityIndicator color="#5eb3f8" /> : (
              <Switch
                value={settings.autoDownloadVideos}
                onValueChange={(v) => {
                  void update({ autoDownloadVideos: v });
                }}
              />
            )}
          </View>

          <View className="flex-row items-center justify-between mt-5 pt-4 border-t border-white/10">
            <View className="flex-1 pr-4">
              <Text className="text-slate-200">Max auto-download size</Text>
              <Text className="text-slate-500 text-xs mt-1">Current: {settings.maxAutoDownloadSizeMB} MB</Text>
            </View>
            <View className="flex-row items-center">
              <TouchableOpacity
                onPress={() => update({ maxAutoDownloadSizeMB: Math.max(1, settings.maxAutoDownloadSizeMB - 1) })}
                disabled={settingsLoading}
                className="w-10 h-10 rounded-full bg-white/10 items-center justify-center"
              >
                <Text className="text-white text-lg">−</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => update({ maxAutoDownloadSizeMB: Math.min(200, settings.maxAutoDownloadSizeMB + 1) })}
                disabled={settingsLoading}
                className="ml-2 w-10 h-10 rounded-full bg-white/10 items-center justify-center"
              >
                <Text className="text-white text-lg">＋</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <TouchableOpacity onPress={refreshUsage} className="mt-4 items-center py-3">
          <Text className="text-[#5eb3f8]">Refresh usage</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
