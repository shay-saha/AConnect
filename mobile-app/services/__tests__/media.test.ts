import {
  cacheUploadedMediaFromLocal,
  getExpectedFileUri,
  shouldAutoDownload,
  checkMediaExists,
  ensureMedia,
} from '../media';

const mockGetInfoAsync = jest.fn();
const mockDownloadAsync = jest.fn();
const mockCopyAsync = jest.fn();
const mockDeleteAsync = jest.fn();
const mockGetNetworkStateAsync = jest.fn();
const mockGetFileDownloadURL = jest.fn();
const mockRunAsync = jest.fn();
const mockEnsureDirExists = jest.fn();
const mockGetMediaDirectory = jest.fn();
const mockGetStorageSettings = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: (...args: any[]) => mockGetInfoAsync(...args),
  downloadAsync: (...args: any[]) => mockDownloadAsync(...args),
  copyAsync: (...args: any[]) => mockCopyAsync(...args),
  deleteAsync: (...args: any[]) => mockDeleteAsync(...args),
}));

jest.mock('expo-network', () => ({
  getNetworkStateAsync: (...args: any[]) => mockGetNetworkStateAsync(...args),
  NetworkStateType: {
    WIFI: 'WIFI',
    CELLULAR: 'CELLULAR',
  },
}));

jest.mock('../../src/lib/appwrite', () => ({
  storage: {
    getFileDownloadURL: (...args: any[]) => mockGetFileDownloadURL(...args),
  },
  CHAT_BUCKET_ID: 'chat_bucket',
}));

jest.mock('../../lib/db', () => ({
  db: {
    runAsync: (...args: any[]) => mockRunAsync(...args),
  },
}));

jest.mock('../../utils/fileSystem', () => ({
  ensureDirExists: (...args: any[]) => mockEnsureDirExists(...args),
  getMediaDirectory: (...args: any[]) => mockGetMediaDirectory(...args),
  getAbsolutePath: jest.fn((p: string) => `file:///mock/${p}`),
}));

jest.mock('../../hooks/useStorageSettings', () => ({
  getStorageSettings: (...args: any[]) => mockGetStorageSettings(...args),
}));

describe('media', () => {
  let consoleErrorSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockEnsureDirExists.mockResolvedValue('file:///docs/chat_media/');
    mockGetMediaDirectory.mockReturnValue('file:///docs/chat_media/');
    mockRunAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 0 });
    mockCopyAsync.mockResolvedValue(undefined);
    mockGetFileDownloadURL.mockReturnValue('https://example.com/download');
    mockGetStorageSettings.mockResolvedValue({
      autoDownloadWiFiOnly: true,
      maxAutoDownloadSizeMB: 10,
      autoDownloadImages: true,
      autoDownloadVideos: false,
    });
    mockGetNetworkStateAsync.mockResolvedValue({
      isConnected: true,
      type: 'WIFI',
    });
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('getExpectedFileUri', () => {
    it('builds canonical URI using fileId and extension from fileName', () => {
      const uri = getExpectedFileUri({
        id: 'att_1',
        fileId: 'file_1',
        fileName: 'photo.jpg',
      });

      expect(uri).toBe('file:///docs/chat_media/file_1.jpg');
    });

    it('falls back to id and bin extension', () => {
      const uri = getExpectedFileUri({
        id: 'att_2',
        fileName: 'no_extension',
      });

      expect(uri).toBe('file:///docs/chat_media/att_2.bin');
    });
  });

  describe('shouldAutoDownload', () => {
    it('returns false for text message type', async () => {
      await expect(
        shouldAutoDownload({
          fileType: 'text',
          fileSize: 1024,
        })
      ).resolves.toBe(false);
    });

    it('returns false when size exceeds configured limit', async () => {
      mockGetStorageSettings.mockResolvedValue({
        autoDownloadWiFiOnly: false,
        maxAutoDownloadSizeMB: 1,
        autoDownloadImages: true,
        autoDownloadVideos: true,
      });

      await expect(
        shouldAutoDownload({
          fileType: 'image',
          fileSize: 2 * 1024 * 1024,
        })
      ).resolves.toBe(false);
    });

    it('returns false when Wi-Fi only is enabled and network is cellular', async () => {
      mockGetNetworkStateAsync.mockResolvedValue({
        isConnected: true,
        type: 'CELLULAR',
      });

      await expect(
        shouldAutoDownload({
          fileType: 'image',
          fileSize: 1024,
        })
      ).resolves.toBe(false);
    });

    it('returns true when attachment is allowed and on Wi-Fi', async () => {
      await expect(
        shouldAutoDownload({
          fileType: 'image',
          fileSize: 512 * 1024,
        })
      ).resolves.toBe(true);
    });

    it('returns false when network state check fails under Wi-Fi only mode', async () => {
      mockGetNetworkStateAsync.mockRejectedValue(new Error('network failure'));

      await expect(
        shouldAutoDownload({
          fileType: 'image',
          fileSize: 512 * 1024,
        })
      ).resolves.toBe(false);
    });
  });

  describe('checkMediaExists', () => {
    it('returns local URI and reconciles DB state when file exists', async () => {
      mockGetInfoAsync.mockResolvedValue({ exists: true });

      const uri = await checkMediaExists({
        id: 'att_10',
        fileId: 'file_10',
        fileName: 'image.png',
        localPath: null,
        downloadStatus: 'pending',
      });

      expect(uri).toBe('file:///docs/chat_media/file_10.png');
      expect(mockRunAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_10.png', 'completed', 'att_10']
      );
    });

    it('does not update DB when file exists and state is already correct', async () => {
      mockGetInfoAsync.mockResolvedValue({ exists: true });

      const uri = await checkMediaExists({
        id: 'att_11',
        fileId: 'file_11',
        fileName: 'video.mp4',
        localPath: 'chat_media/file_11.mp4',
        downloadStatus: 'completed',
      });

      expect(uri).toBe('file:///docs/chat_media/file_11.mp4');
      expect(mockRunAsync).not.toHaveBeenCalled();
    });

    it('returns null when file does not exist', async () => {
      mockGetInfoAsync.mockResolvedValue({ exists: false });

      await expect(
        checkMediaExists({
          id: 'att_12',
          fileId: 'file_12',
          fileName: 'doc.pdf',
        })
      ).resolves.toBeNull();
    });

    it('purges undersized files and resets DB state to pending', async () => {
      mockGetInfoAsync.mockResolvedValue({ exists: true, size: 500 });

      const uri = await checkMediaExists({
        id: 'att_13',
        fileId: 'file_13',
        fileName: 'image.jpg',
        fileSize: 5000,
        localPath: 'chat_media/file_13.jpg',
        downloadStatus: 'completed',
      });

      expect(uri).toBeNull();
      expect(mockDeleteAsync).toHaveBeenCalledWith('file:///docs/chat_media/file_13.jpg', {
        idempotent: true,
      });
      expect(mockRunAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;',
        ['pending', 'att_13']
      );
    });
  });

  describe('cacheUploadedMediaFromLocal', () => {
    it('copies source file into cache and marks attachment completed', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true, size: 3000 });

      const uri = await cacheUploadedMediaFromLocal({
        attachmentId: 'att_local_1',
        fileId: 'file_local_1',
        fileName: 'clip.mp4',
        fileSize: 3000,
        sourceUri: 'content://picker/clip',
      });

      expect(uri).toBe('file:///docs/chat_media/file_local_1.mp4');
      expect(mockCopyAsync).toHaveBeenCalledWith({
        from: 'content://picker/clip',
        to: 'file:///docs/chat_media/file_local_1.mp4',
      });
      expect(mockRunAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_local_1.mp4', 'completed', 'att_local_1']
      );
    });

    it('reuses existing local cached file without copy', async () => {
      mockGetInfoAsync.mockResolvedValueOnce({ exists: true, size: 4096 });

      const uri = await cacheUploadedMediaFromLocal({
        attachmentId: 'att_local_2',
        fileId: 'file_local_2',
        fileName: 'voice.m4a',
        fileSize: 4096,
        sourceUri: 'content://picker/voice',
      });

      expect(uri).toBe('file:///docs/chat_media/file_local_2.m4a');
      expect(mockCopyAsync).not.toHaveBeenCalled();
      expect(mockRunAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_local_2.m4a', 'completed', 'att_local_2']
      );
    });

    it('returns null when copy fails', async () => {
      mockGetInfoAsync.mockResolvedValue({ exists: false });
      mockCopyAsync.mockRejectedValueOnce(new Error('copy failed'));

      const uri = await cacheUploadedMediaFromLocal({
        attachmentId: 'att_local_3',
        fileId: 'file_local_3',
        fileName: 'image.jpg',
        fileSize: 1024,
        sourceUri: 'content://picker/image',
      });

      expect(uri).toBeNull();
      expect(mockRunAsync).not.toHaveBeenCalled();
    });
  });

  describe('ensureMedia', () => {
    it('returns immediately when local file already exists', async () => {
      mockGetInfoAsync.mockResolvedValue({ exists: true });

      const uri = await ensureMedia({
        id: 'att_20',
        fileId: 'file_20',
        fileName: 'photo.jpg',
      });

      expect(uri).toBe('file:///docs/chat_media/file_20.jpg');
      expect(mockDownloadAsync).not.toHaveBeenCalled();
      expect(mockRunAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_20.jpg', 'completed', 'att_20']
      );
    });

    it('downloads missing file and updates status from downloading to completed', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///docs/chat_media/file_21.jpg' });

      const uri = await ensureMedia({
        id: 'att_21',
        fileId: 'file_21',
        fileName: 'photo.jpg',
      });

      expect(uri).toBe('file:///docs/chat_media/file_21.jpg');
      expect(mockGetFileDownloadURL).toHaveBeenCalledWith('chat_bucket', 'file_21');
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        1,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['downloading', 'att_21']
      );
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        2,
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_21.jpg', 'completed', 'att_21']
      );
    });

    it('marks as failed and cleans up partial file when download fails', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true });
      mockDownloadAsync.mockResolvedValue({ status: 500, uri: 'file:///docs/chat_media/file_22.jpg' });

      await expect(
        ensureMedia({
          id: 'att_22',
          fileId: 'file_22',
          fileName: 'clip.mp4',
        })
      ).rejects.toThrow('Download failed with status: 500');

      expect(mockDeleteAsync).toHaveBeenCalledWith('file:///docs/chat_media/file_22.mp4', {
        idempotent: true,
      });
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        1,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['downloading', 'att_22']
      );
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        2,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['failed', 'att_22']
      );
    });

    it('uses explicit bucketId when provided', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///docs/chat_media/file_23.bin' });

      await ensureMedia({
        id: 'att_23',
        bucketId: 'legacy_bucket',
        fileId: 'file_23',
      });

      expect(mockGetFileDownloadURL).toHaveBeenCalledWith('legacy_bucket', 'file_23');
    });

    it('dedupes concurrent downloads for the same attachment target', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true, size: 2048 });

      let resolveDownload!: (value: { status: number; uri: string }) => void;
      const pendingDownload = new Promise<{ status: number; uri: string }>((resolve) => {
        resolveDownload = resolve;
      });
      mockDownloadAsync.mockImplementation(() => pendingDownload);

      const input = {
        id: 'att_23b',
        fileId: 'file_23b',
        fileName: 'voice.m4a',
        fileSize: 2048,
      };

      const first = ensureMedia(input);
      const second = ensureMedia(input);

      resolveDownload({ status: 200, uri: 'file:///docs/chat_media/file_23b.m4a' });
      const [firstUri, secondUri] = await Promise.all([first, second]);

      expect(firstUri).toBe('file:///docs/chat_media/file_23b.m4a');
      expect(secondUri).toBe('file:///docs/chat_media/file_23b.m4a');
      expect(mockDownloadAsync).toHaveBeenCalledTimes(1);
      expect(mockGetFileDownloadURL).toHaveBeenCalledTimes(1);
    });

    it('redownloads when an existing file is smaller than expected', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: true, size: 100 })
        .mockResolvedValueOnce({ exists: true, size: 5000 });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///docs/chat_media/file_24.jpg' });

      const uri = await ensureMedia({
        id: 'att_24',
        fileId: 'file_24',
        fileName: 'photo.jpg',
        fileSize: 5000,
      });

      expect(uri).toBe('file:///docs/chat_media/file_24.jpg');
      expect(mockDeleteAsync).toHaveBeenCalledWith('file:///docs/chat_media/file_24.jpg', {
        idempotent: true,
      });
      expect(mockDownloadAsync).toHaveBeenCalled();
    });

    it('accepts valid downloaded file from download result URI when target URI check misses it', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true, size: 4096 });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///tmp/file_26.jpg' });

      const uri = await ensureMedia({
        id: 'att_26',
        fileId: 'file_26',
        fileName: 'photo.jpg',
        fileSize: 4096,
      });

      expect(uri).toBe('file:///tmp/file_26.jpg');
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        1,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['downloading', 'att_26']
      );
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        2,
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_26.jpg', 'completed', 'att_26']
      );
    });

    it('retries verification when downloaded file is not yet observable', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true, size: 4096 });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///docs/chat_media/file_27.jpg' });

      const promise = ensureMedia({
        id: 'att_27',
        fileId: 'file_27',
        fileName: 'photo.jpg',
        fileSize: 4096,
      });

      await jest.advanceTimersByTimeAsync(200);

      const uri = await promise;

      expect(uri).toBe('file:///docs/chat_media/file_27.jpg');
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        1,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['downloading', 'att_27']
      );
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        2,
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        ['chat_media/file_27.jpg', 'completed', 'att_27']
      );
    });

    it('marks as failed when downloaded file is undersized', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true, size: 200 })
        .mockResolvedValueOnce({ exists: true, size: 200 })
        .mockResolvedValueOnce({ exists: true, size: 200 })
        .mockResolvedValueOnce({ exists: true });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///docs/chat_media/file_25.jpg' });

      const promise = ensureMedia({
        id: 'att_25',
        fileId: 'file_25',
        fileName: 'photo.jpg',
        fileSize: 1000,
      });

      const assertion = expect(promise).rejects.toThrow('Downloaded file is incomplete');

      await jest.advanceTimersByTimeAsync(500);

      await assertion;

      expect(mockDeleteAsync).toHaveBeenCalledWith('file:///docs/chat_media/file_25.jpg', {
        idempotent: true,
      });
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        1,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['downloading', 'att_25']
      );
      expect(mockRunAsync).toHaveBeenNthCalledWith(
        2,
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['failed', 'att_25']
      );
    });

    it('rejects when undersized probe is followed by null-size probe', async () => {
      mockGetInfoAsync
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: true, size: 200 })
        .mockResolvedValueOnce({ exists: true })
        .mockResolvedValueOnce({ exists: true })
        .mockResolvedValueOnce({ exists: true });
      mockDownloadAsync.mockResolvedValue({ status: 200, uri: 'file:///docs/chat_media/file_28.jpg' });

      const promise = ensureMedia({
        id: 'att_28',
        fileId: 'file_28',
        fileName: 'photo.jpg',
        fileSize: 1000,
      });

      const assertion = expect(promise).rejects.toThrow('Downloaded file is incomplete');
      await jest.advanceTimersByTimeAsync(500);
      await assertion;

      expect(mockRunAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
        ['failed', 'att_28']
      );

      const completedCalls = mockRunAsync.mock.calls.filter(
        (args: any[]) =>
          typeof args[0] === 'string' &&
          args[0].includes('localPath') &&
          args[0].includes('completed') &&
          Array.isArray(args[1]) &&
          args[1].includes('att_28')
      );
      expect(completedCalls).toHaveLength(0);
    });
  });
});
