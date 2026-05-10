import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type StorageSettings = {
  autoDownloadWiFiOnly: boolean;
  maxAutoDownloadSizeMB: number;
  autoDownloadImages: boolean;
  autoDownloadVideos: boolean;
};

const STORAGE_SETTINGS_KEY = 'storage_settings_v1';

export const DEFAULT_STORAGE_SETTINGS: StorageSettings = {
  autoDownloadWiFiOnly: true,
  maxAutoDownloadSizeMB: 10,
  autoDownloadImages: true,
  autoDownloadVideos: false,
};

/** Load persisted media download settings, falling back to defaults when needed. */
export const getStorageSettings = async (): Promise<StorageSettings> => {
  const raw = await AsyncStorage.getItem(STORAGE_SETTINGS_KEY);
  if (!raw) return DEFAULT_STORAGE_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<StorageSettings>;
    return {
      ...DEFAULT_STORAGE_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_STORAGE_SETTINGS;
  }
};

/** Merge partial storage settings into the persisted settings record. */
export const setStorageSettings = async (partial: Partial<StorageSettings>): Promise<StorageSettings> => {
  const current = await getStorageSettings();
  const next: StorageSettings = {
    ...current,
    ...partial,
  };
  await AsyncStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
  return next;
};

/** Expose storage settings state together with refresh and update helpers. */
export const useStorageSettings = () => {
  const [settings, setSettingsState] = useState<StorageSettings>(DEFAULT_STORAGE_SETTINGS);
  const [loading, setLoading] = useState(true);

  /** Reload the latest persisted storage settings into local hook state. */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getStorageSettings();
      setSettingsState(s);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Persist a partial settings update and mirror it into hook state. */
  const update = useCallback(async (partial: Partial<StorageSettings>) => {
    const next = await setStorageSettings(partial);
    setSettingsState(next);
    return next;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    settings,
    loading,
    refresh,
    update,
  };
};
