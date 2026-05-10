/**
 * Tests for storageManagement service
 * Uses simplified mocks that simulate SQL query results directly
 */

import {
  calculateStorageUsage,
  clearGlobalCache,
  deleteChatMedia,
  cleanupOrphanedMedia,
} from '../storageManagement';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock/document/directory/',
  getInfoAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

jest.mock('../utils/fileSystem', () => ({
  getAbsolutePath: jest.fn((path: string) => `file:///mock/document/directory/${path}`),
  ensureDirExists: jest.fn().mockResolvedValue(undefined),
  getMediaDirectory: jest.fn(() => 'file:///mock/document/directory/chat_media/'),
}));

let mockQueryResults: any[] = [];
let mockRunAsyncResults: { changes: number; lastInsertRowId: number } = { changes: 0, lastInsertRowId: 0 };

jest.mock('../lib/db', () => ({
  db: {
    getAllAsync: jest.fn((_sql: string, _params?: unknown[]) => {
      return Promise.resolve(mockQueryResults);
    }),
    runAsync: jest.fn(() => Promise.resolve(mockRunAsyncResults)),
    withTransactionAsync: jest.fn((fn: Function) => fn({
      getAllAsync: jest.fn(() => Promise.resolve(mockQueryResults)),
      runAsync: jest.fn(() => Promise.resolve(mockRunAsyncResults)),
    })),
  },
}));

describe('storageManagement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueryResults = [];
    mockRunAsyncResults = { changes: 1, lastInsertRowId: 0 };
  });

  describe('calculateStorageUsage', () => {
    it('should return empty breakdown when no attachments exist', async () => {
      mockQueryResults = [];

      const result = await calculateStorageUsage();
      const { db } = jest.requireMock('../lib/db');

      expect(result.totalUsed).toBe(0);
      expect(result.cacheSize).toBe(0);
      expect(result.chatBreakdown).toHaveLength(0);
      expect(db.getAllAsync).toHaveBeenCalledWith(
        expect.stringContaining("WHERE a.downloadStatus = 'completed'")
      );
      expect(db.getAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('FROM attachments a')
      );
    });

    it('should calculate storage for completed attachments', async () => {
      mockQueryResults = [
        {
          conversationId: 'conv_1',
          totalSize: 1024,
          imageSize: 1024,
          videoSize: 0,
          fileSize: 0,
          lastActive: Date.now(),
        },
      ];

      const result = await calculateStorageUsage();
      const { db } = jest.requireMock('../lib/db');

      expect(result.totalUsed).toBe(1024);
      expect(result.chatBreakdown).toHaveLength(1);
      expect(result.chatBreakdown[0]).toMatchObject({
        conversationId: 'conv_1',
        totalSize: 1024,
        imageSize: 1024,
        videoSize: 0,
        fileSize: 0,
      });
      expect(db.getAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('GROUP BY m.conversationId')
      );
    });

    it('should separate storage by file type', async () => {
      mockQueryResults = [
        {
          conversationId: 'conv_1',
          totalSize: 8000,
          imageSize: 1000,
          videoSize: 5000,
          fileSize: 2000,
          lastActive: Date.now(),
        },
      ];

      const result = await calculateStorageUsage();

      expect(result.totalUsed).toBe(8000);
      expect(result.chatBreakdown[0].imageSize).toBe(1000);
      expect(result.chatBreakdown[0].videoSize).toBe(5000);
      expect(result.chatBreakdown[0].fileSize).toBe(2000);
    });

    it('should use conversation name resolver when provided', async () => {
      mockQueryResults = [
        {
          conversationId: 'conv_special',
          totalSize: 500,
          imageSize: 500,
          videoSize: 0,
          fileSize: 0,
          lastActive: Date.now(),
        },
      ];

      const resolveName = jest.fn().mockResolvedValue('My Special Chat');
      const result = await calculateStorageUsage({
        resolveConversationName: resolveName,
      });

      expect(resolveName).toHaveBeenCalledWith('conv_special');
      expect(result.chatBreakdown[0].conversationName).toBe('My Special Chat');
    });

    it('should default to conversationId when no resolver provided', async () => {
      mockQueryResults = [
        {
          conversationId: 'conv_default',
          totalSize: 100,
          imageSize: 100,
          videoSize: 0,
          fileSize: 0,
          lastActive: Date.now(),
        },
      ];

      const result = await calculateStorageUsage();

      expect(result.chatBreakdown[0].conversationName).toBe('conv_default');
    });
  });

  describe('clearGlobalCache', () => {
    const { getInfoAsync, readDirectoryAsync, deleteAsync } = jest.requireMock('expo-file-system/legacy');

    beforeEach(() => {
      getInfoAsync.mockResolvedValue({ exists: true, isDirectory: true });
      readDirectoryAsync.mockResolvedValue([]);
      deleteAsync.mockResolvedValue(undefined);
    });

    it('should return zero when media directory is empty', async () => {
      mockQueryResults = [];
      readDirectoryAsync.mockResolvedValue([]);

      const result = await clearGlobalCache();
      const { db } = jest.requireMock('../lib/db');

      expect(result.deletedFiles).toBe(0);
      expect(result.deletedBytes).toBe(0);
      expect(db.getAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('SELECT localPath FROM attachments')
      );
    });

    it('should delete orphaned files not in database', async () => {
      mockQueryResults = [];

      const { getMediaDirectory } = jest.requireMock('../utils/fileSystem');
      const mediaDir = getMediaDirectory();

      getInfoAsync.mockImplementation((uri: string) => {
        if (uri === mediaDir) return Promise.resolve({ exists: true, isDirectory: true });
        if (uri === `${mediaDir}orphan.jpg`) {
          return Promise.resolve({ exists: true, isDirectory: false, size: 1000 });
        }
        return Promise.resolve({ exists: false });
      });

      readDirectoryAsync.mockImplementation((uri: string) => {
        if (uri === mediaDir) return Promise.resolve(['orphan.jpg']);
        return Promise.resolve([]);
      });

      const result = await clearGlobalCache();

      expect(result.deletedFiles).toBe(1);
      expect(result.deletedBytes).toBe(1000);
      expect(deleteAsync).toHaveBeenCalledWith(`${mediaDir}orphan.jpg`, { idempotent: true });
    });

    it('should keep tracked files and delete only orphans', async () => {
      mockQueryResults = [{ localPath: 'chat_media/tracked.jpg' }];

      const { getMediaDirectory } = jest.requireMock('../utils/fileSystem');
      const mediaDir = getMediaDirectory();

      getInfoAsync.mockImplementation((uri: string) => {
        if (uri === mediaDir) return Promise.resolve({ exists: true, isDirectory: true });
        if (uri === `${mediaDir}tracked.jpg`) {
          return Promise.resolve({ exists: true, isDirectory: false, size: 2000 });
        }
        if (uri === `${mediaDir}orphan.jpg`) {
          return Promise.resolve({ exists: true, isDirectory: false, size: 1000 });
        }
        return Promise.resolve({ exists: false });
      });

      readDirectoryAsync.mockImplementation((uri: string) => {
        if (uri === mediaDir) return Promise.resolve(['tracked.jpg', 'orphan.jpg']);
        return Promise.resolve([]);
      });

      const result = await clearGlobalCache();

      expect(result.deletedFiles).toBe(1);
      expect(result.deletedBytes).toBe(1000);
      expect(deleteAsync).toHaveBeenCalledWith(`${mediaDir}orphan.jpg`, { idempotent: true });
      expect(deleteAsync).not.toHaveBeenCalledWith(`${mediaDir}tracked.jpg`, expect.anything());
    });
  });

  describe('deleteChatMedia', () => {
    const { getInfoAsync, deleteAsync } = jest.requireMock('expo-file-system/legacy');

    beforeEach(() => {
      getInfoAsync.mockResolvedValue({ exists: true, isDirectory: false, size: 1000 });
      deleteAsync.mockResolvedValue(undefined);
    });

    it('should delete media for a specific conversation', async () => {
      mockQueryResults = [
        { id: 'att_1', localPath: 'chat_media/file1.jpg' },
      ];

      const { getMediaDirectory } = jest.requireMock('../utils/fileSystem');
      const mediaDir = getMediaDirectory();

      const result = await deleteChatMedia('conv_delete');
      const { db } = jest.requireMock('../lib/db');

      expect(result.deletedFiles).toBe(1);
      expect(result.deletedBytes).toBe(1000);
      expect(deleteAsync).toHaveBeenCalledWith(`${mediaDir}file1.jpg`, { idempotent: true });
      expect(db.getAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('WHERE m.conversationId = ?'),
        ['conv_delete']
      );

      const deleteSql = (db.getAllAsync as jest.Mock).mock.calls[0][0] as string;
      expect(deleteSql).toContain("AND a.downloadStatus = 'completed'");
      expect(deleteSql).toContain('AND a.localPath IS NOT NULL');
    });

    it('should filter by file type when specified', async () => {
      mockQueryResults = [
        { id: 'att_image', localPath: 'chat_media/image.jpg' },
      ];

      const { getMediaDirectory } = jest.requireMock('../utils/fileSystem');
      const mediaDir = getMediaDirectory();

      const result = await deleteChatMedia('conv_1', 'image');
      const { db } = jest.requireMock('../lib/db');

      expect(result.deletedFiles).toBe(1);
      expect(deleteAsync).toHaveBeenCalledWith(`${mediaDir}image.jpg`, { idempotent: true });
      expect(db.getAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('AND a.fileType = ?'),
        ['conv_1', 'image']
      );
    });

    it('should handle non-existent files gracefully', async () => {
      mockQueryResults = [
        { id: 'att_1', localPath: 'chat_media/nonexistent.jpg' },
      ];

      getInfoAsync.mockResolvedValue({ exists: false });

      const result = await deleteChatMedia('conv_1');

      expect(result.deletedFiles).toBe(0);
      expect(result.deletedBytes).toBe(0);
    });

    it('should update attachment status to pending after deletion', async () => {
      mockQueryResults = [
        { id: 'att_1', localPath: 'chat_media/file.jpg' },
      ];

      await deleteChatMedia('conv_1');

      const { db } = jest.requireMock('../lib/db');
      expect(db.runAsync).toHaveBeenCalledWith(
        'UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;',
        ['pending', 'att_1']
      );
    });
  });

  describe('cleanupOrphanedMedia', () => {
    it('should delete orphaned files via clearGlobalCache', async () => {
      mockQueryResults = [];

      const { getInfoAsync, readDirectoryAsync, deleteAsync } = jest.requireMock('expo-file-system/legacy');
      const { getMediaDirectory } = jest.requireMock('../utils/fileSystem');
      const mediaDir = getMediaDirectory();

      getInfoAsync.mockImplementation((uri: string) => {
        if (uri === mediaDir) return Promise.resolve({ exists: true, isDirectory: true });
        if (uri === `${mediaDir}orphan.jpg`) {
          return Promise.resolve({ exists: true, isDirectory: false, size: 123 });
        }
        return Promise.resolve({ exists: false });
      });

      readDirectoryAsync.mockImplementation((uri: string) => {
        if (uri === mediaDir) return Promise.resolve(['orphan.jpg']);
        return Promise.resolve([]);
      });

      await cleanupOrphanedMedia();

      expect(deleteAsync).toHaveBeenCalledWith(`${mediaDir}orphan.jpg`, { idempotent: true });
    });
  });
});
