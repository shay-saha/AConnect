import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import {
  DEFAULT_STORAGE_SETTINGS,
  getStorageSettings,
  setStorageSettings,
  useStorageSettings,
} from '../useStorageSettings';

const mockGetItem = jest.fn();
const mockSetItem = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (...args: any[]) => mockGetItem(...args),
    setItem: (...args: any[]) => mockSetItem(...args),
  },
}));

type HookSnapshot = ReturnType<typeof useStorageSettings>;

/** Wait until a test condition becomes true or fail after the timeout. */
const waitForCondition = async (condition: () => boolean, timeoutMs = 2000): Promise<void> => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (condition()) return;
    await act(async () => {
      await Promise.resolve();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Timed out waiting for condition');
};

describe('useStorageSettings', () => {
  let latest: HookSnapshot | null = null;
  let consoleErrorSpy: jest.SpyInstance;

  /** Render the hook under test and expose its latest snapshot to each assertion. */
  const Probe = () => {
    latest = useStorageSettings();
    return null;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    latest = null;
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockSetItem.mockResolvedValue(undefined);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('returns defaults when AsyncStorage has no value', async () => {
    mockGetItem.mockResolvedValue(null);

    await expect(getStorageSettings()).resolves.toEqual(DEFAULT_STORAGE_SETTINGS);
    expect(mockGetItem).toHaveBeenCalledWith('storage_settings_v1');
  });

  it('merges stored partial values with defaults', async () => {
    mockGetItem.mockResolvedValue(
      JSON.stringify({
        autoDownloadVideos: true,
        maxAutoDownloadSizeMB: 25,
      })
    );

    await expect(getStorageSettings()).resolves.toEqual({
      autoDownloadWiFiOnly: true,
      maxAutoDownloadSizeMB: 25,
      autoDownloadImages: true,
      autoDownloadVideos: true,
    });
  });

  it('falls back to defaults for invalid JSON', async () => {
    mockGetItem.mockResolvedValue('not-valid-json');

    await expect(getStorageSettings()).resolves.toEqual(DEFAULT_STORAGE_SETTINGS);
  });

  it('setStorageSettings merges with current settings and persists', async () => {
    mockGetItem.mockResolvedValue(
      JSON.stringify({
        autoDownloadWiFiOnly: false,
        autoDownloadImages: false,
      })
    );

    const result = await setStorageSettings({
      autoDownloadVideos: true,
      maxAutoDownloadSizeMB: 5,
    });

    expect(result).toEqual({
      autoDownloadWiFiOnly: false,
      maxAutoDownloadSizeMB: 5,
      autoDownloadImages: false,
      autoDownloadVideos: true,
    });
    expect(mockSetItem).toHaveBeenCalledWith(
      'storage_settings_v1',
      JSON.stringify({
        autoDownloadWiFiOnly: false,
        maxAutoDownloadSizeMB: 5,
        autoDownloadImages: false,
        autoDownloadVideos: true,
      })
    );
  });

  it('hook loads settings on mount and clears loading', async () => {
    mockGetItem.mockResolvedValue(JSON.stringify({ autoDownloadVideos: true }));

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });

    await waitForCondition(() => Boolean(latest && !latest.loading));

    expect(latest?.settings).toEqual({
      ...DEFAULT_STORAGE_SETTINGS,
      autoDownloadVideos: true,
    });
    expect(latest?.loading).toBe(false);

    await act(async () => {
      renderer.unmount();
    });
  });

  it('hook update persists and updates in-memory state', async () => {
    mockGetItem.mockResolvedValue(null);

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });

    await waitForCondition(() => Boolean(latest && !latest.loading));

    await act(async () => {
      await latest?.update({
        autoDownloadWiFiOnly: false,
        autoDownloadVideos: true,
      });
    });

    expect(latest?.settings).toEqual({
      autoDownloadWiFiOnly: false,
      maxAutoDownloadSizeMB: 10,
      autoDownloadImages: true,
      autoDownloadVideos: true,
    });
    expect(mockSetItem).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer.unmount();
    });
  });

  it('hook refresh re-reads latest storage state', async () => {
    let raw: string | null = JSON.stringify({ autoDownloadImages: true, autoDownloadVideos: false });
    mockGetItem.mockImplementation(() => Promise.resolve(raw));

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });

    await waitForCondition(() => Boolean(latest && !latest.loading));
    expect(latest?.settings.autoDownloadVideos).toBe(false);

    raw = JSON.stringify({
      autoDownloadWiFiOnly: false,
      maxAutoDownloadSizeMB: 50,
      autoDownloadImages: false,
      autoDownloadVideos: true,
    });

    await act(async () => {
      await latest?.refresh();
    });

    expect(latest?.settings).toEqual({
      autoDownloadWiFiOnly: false,
      maxAutoDownloadSizeMB: 50,
      autoDownloadImages: false,
      autoDownloadVideos: true,
    });

    await act(async () => {
      renderer.unmount();
    });
  });
});
