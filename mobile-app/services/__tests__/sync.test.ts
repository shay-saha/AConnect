/**
 * Tests for sync service
 * Tests message synchronization with Appwrite backend
 */

import { noteSeenMessage, syncMessages } from '../sync';

const mockListDocuments = jest.fn();
const mockGetFile = jest.fn();

jest.mock('../../src/lib/appwrite', () => ({
  databases: {
    listDocuments: (...args: any[]) => mockListDocuments(...args),
  },
  storage: {
    getFile: (...args: any[]) => mockGetFile(...args),
  },
  DATABASE_ID: 'test_db',
  MESSAGES_COLLECTION_ID: 'test_messages',
  CHAT_BUCKET_ID: 'test_bucket',
}));

jest.mock('react-native-appwrite', () => ({
  Query: {
    equal: (field: string, value: any) => ({ method: 'equal', field, value }),
    orderDesc: (field: string) => ({ method: 'orderDesc', field }),
    lessThan: (field: string, value: any) => ({ method: 'lessThan', field, value }),
    greaterThanEqual: (field: string, value: any) => ({ method: 'greaterThanEqual', field, value }),
    cursorAfter: (value: string) => ({ method: 'cursorAfter', value }),
    limit: (n: number) => ({ method: 'limit', value: n }),
  },
}));

let mockQueryResults: any = null;
let mockBoundsResult: { oldestCreatedAt: string | null; newestCreatedAt: string | null } | null = null;
let mockSeenAnchorResult: { oldestSeenCreatedAt: string | null } | null = null;
let mockOlderCountResult: { count: number | null } | null = null;
let mockRunCalls: Array<{ sql: string; params: any[] }> = [];
let transactionOpen = false;

jest.mock('../lib/db', () => ({
  db: {
    withTransactionAsync: jest.fn(async (fn: Function) => {
      mockRunCalls = [];
      const tx = {
        runAsync: jest.fn((sql: string, ...params: any[]) => {
          mockRunCalls.push({ sql, params: params.flat() });
          return Promise.resolve({ changes: 1, lastInsertRowId: 1 });
        }),
      };
      transactionOpen = true;
      try {
        return await fn(tx);
      } finally {
        transactionOpen = false;
      }
    }),
    runAsync: jest.fn((sql: string, ...params: any[]) => {
      mockRunCalls.push({ sql, params: params.flat() });
      return Promise.resolve({ changes: 1, lastInsertRowId: 1 });
    }),
    getFirstAsync: jest.fn((sql: string) => {
      if (sql.includes('AS oldestCreatedAt')) {
        return Promise.resolve(mockBoundsResult);
      }
      if (sql.includes('FROM conversation_sync_state')) {
        return Promise.resolve(mockSeenAnchorResult);
      }
      if (sql.includes('COUNT(*) AS count FROM messages WHERE conversationId = ? AND createdAt < ?')) {
        return Promise.resolve(mockOlderCountResult);
      }
      return Promise.resolve(mockQueryResults);
    }),
  },
}));

describe('sync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListDocuments.mockReset();
    mockGetFile.mockReset();
    mockRunCalls = [];
    mockQueryResults = null;
    mockBoundsResult = null;
    mockSeenAnchorResult = null;
    mockOlderCountResult = { count: 0 };
    transactionOpen = false;
  });

  describe('syncMessages', () => {
    it('should fetch messages from Appwrite', async () => {
      mockListDocuments.mockResolvedValue({
        documents: [],
      });

      await syncMessages('conv_123');

      expect(mockListDocuments).toHaveBeenCalledWith(
        'test_db',
        'test_messages',
        expect.arrayContaining([
          expect.objectContaining({ method: 'equal', field: 'conversationId', value: 'conv_123' }),
          expect.objectContaining({ method: 'orderDesc', field: '$createdAt' }),
          expect.objectContaining({ method: 'limit', value: 50 }),
        ])
      );
    });

    it('should sync from oldest seen message and include 25 older context messages', async () => {
      mockSeenAnchorResult = { oldestSeenCreatedAt: '2024-01-10T00:00:00.000Z' };

      const viewedRangeDoc = {
        $id: 'viewed_msg_1',
        $createdAt: '2024-01-12T00:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_2',
        type: 'text',
        body: 'after anchor',
      };
      const olderContextDoc = {
        $id: 'older_msg_1',
        $createdAt: '2024-01-09T00:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_3',
        type: 'text',
        body: 'older context',
      };

      mockListDocuments
        .mockResolvedValueOnce({ documents: [viewedRangeDoc] })
        .mockResolvedValueOnce({ documents: [olderContextDoc] });

      await syncMessages('conv_123');

      const viewedRangeQuery = mockListDocuments.mock.calls[0]?.[2] ?? [];
      expect(viewedRangeQuery).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ method: 'orderDesc', field: '$createdAt' }),
          expect.objectContaining({ method: 'greaterThanEqual', field: '$createdAt', value: '2024-01-10T00:00:00.000Z' }),
          expect.objectContaining({ method: 'limit', value: 100 }),
        ])
      );

      const olderContextQuery = mockListDocuments.mock.calls[1]?.[2] ?? [];
      expect(olderContextQuery).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ method: 'lessThan', field: '$createdAt', value: '2024-01-10T00:00:00.000Z' }),
          expect.objectContaining({ method: 'limit', value: 25 }),
        ])
      );
    });

    it('should skip older-context fetch when local vault already has 25 older messages', async () => {
      mockSeenAnchorResult = { oldestSeenCreatedAt: '2024-01-10T00:00:00.000Z' };
      const viewedRangeDoc = {
        $id: 'viewed_msg_1',
        $createdAt: '2024-01-12T00:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_2',
        type: 'text',
        body: 'after anchor',
      };

      mockOlderCountResult = { count: 25 };
      mockListDocuments
        .mockResolvedValueOnce({ documents: [viewedRangeDoc] });

      await syncMessages('conv_123');

      expect(mockListDocuments).toHaveBeenCalledTimes(1);
    });

    it('should skip viewed backfill when createdAt bounds are invalid', async () => {
      mockBoundsResult = { oldestCreatedAt: 'not-a-date', newestCreatedAt: null };
      mockSeenAnchorResult = { oldestSeenCreatedAt: '2024-01-10T00:00:00.000Z' };
      mockOlderCountResult = { count: 25 };
      const viewedRangeDoc = {
        $id: 'viewed_msg_1',
        $createdAt: '2024-01-12T00:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_2',
        type: 'text',
        body: 'after anchor',
      };
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      mockListDocuments.mockResolvedValueOnce({ documents: [viewedRangeDoc] });

      try {
        await syncMessages('conv_123');
        expect(mockListDocuments).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledWith(
          '[Sync] Skipping viewed backfill due to invalid createdAt bounds:',
          'not-a-date',
          '2024-01-10T00:00:00.000Z'
        );
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should insert text message into local database', async () => {
      const messageDoc = {
        $id: 'msg_1',
        $createdAt: '2024-01-15T10:30:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_1',
        type: 'text',
        body: 'Hello world',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      await syncMessages('conv_123');

      const { db } = jest.requireMock('../lib/db');
      expect(db.withTransactionAsync).toHaveBeenCalled();

      const upsertCall = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO messages') && call.sql.includes('ON CONFLICT')
      );

      expect(upsertCall).toBeDefined();
      expect(upsertCall?.params).toEqual([
        'msg_1',
        'conv_123',
        'user_1',
        'text',
        'Hello world',
        null,
        null,
        0,
        null,
        1,
        null,
        '2024-01-15T10:30:00.000Z',
        Date.parse('2024-01-15T10:30:00.000Z'),
        0,
      ]);
    });

    it('should handle message with attachment', async () => {
      const messageDoc = {
        $id: 'msg_2',
        $createdAt: '2024-01-15T11:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_2',
        type: 'image',
        body: '',
        bucketId: 'test_bucket',
        fileId: 'file_123',
        mimeType: 'image/jpeg',
        fileName: 'photo.jpg',
        fileSize: 1024000,
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockQueryResults = null;

      await syncMessages('conv_123');

      const upsertCall = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO messages')
      );
      expect(upsertCall?.params[3]).toBe('image');
      expect(upsertCall?.params[13]).toBe(1);

      const attachmentInsert = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO attachments')
      );

      expect(attachmentInsert).toBeDefined();
      expect(attachmentInsert?.params).toEqual([
        'msg_2',
        'msg_2',
        'test_bucket',
        'file_123',
        'image',
        'image/jpeg',
        'photo.jpg',
        1024000,
      ]);
    });

    it('should update existing attachment metadata without overwriting localPath', async () => {
      const messageDoc = {
        $id: 'msg_3',
        $createdAt: '2024-01-15T12:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_3',
        type: 'video',
        bucketId: 'test_bucket',
        fileId: 'file_456',
        mimeType: 'video/mp4',
        fileName: 'video.mp4',
        fileSize: 5000000,
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockQueryResults = {
        id: 'msg_3',
        localPath: 'chat_media/video.mp4',
        downloadStatus: 'completed',
      };

      await syncMessages('conv_123');
      const { db } = jest.requireMock('../lib/db');

      expect(db.getFirstAsync).toHaveBeenCalledWith(
        expect.stringContaining('SELECT id, localPath, downloadStatus'),
        ['msg_3']
      );

      const attachmentUpdate = mockRunCalls.find(call =>
        call.sql.includes('UPDATE attachments SET') && call.sql.includes('bucketId')
      );

      expect(attachmentUpdate).toBeDefined();
      expect(attachmentUpdate?.sql).not.toContain('localPath');
      expect(attachmentUpdate?.sql).not.toContain('downloadStatus');
      expect(attachmentUpdate?.params).toEqual([
        'test_bucket',
        'file_456',
        'video',
        'video/mp4',
        'video.mp4',
        5000000,
        'msg_3',
      ]);

      const attachmentInsert = mockRunCalls.find(call => call.sql.includes('INSERT INTO attachments'));
      expect(attachmentInsert).toBeUndefined();
    });

    it('should fetch file metadata from storage if not provided', async () => {
      const messageDoc = {
        $id: 'msg_4',
        $createdAt: '2024-01-15T13:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_4',
        type: 'text',
        fileId: 'file_789',
        bucketId: 'test_bucket',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockGetFile.mockResolvedValue({
        mimeType: 'application/pdf',
        name: 'document.pdf',
        sizeOriginal: 2048000,
      });

      mockQueryResults = null;

      await syncMessages('conv_123');

      expect(mockGetFile).toHaveBeenCalledWith('test_bucket', 'file_789');

      const upsertCall = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO messages')
      );
      expect(upsertCall?.params[3]).toBe('file');
      expect(upsertCall?.params[13]).toBe(1);

      const attachmentInsert = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO attachments')
      );

      expect(attachmentInsert?.params).toEqual([
        'msg_4',
        'msg_4',
        'test_bucket',
        'file_789',
        'file',
        'application/pdf',
        'document.pdf',
        2048000,
      ]);
    });

    it('should fetch storage metadata before entering transaction', async () => {
      const messageDoc = {
        $id: 'msg_meta_pre_tx',
        $createdAt: '2024-01-15T13:30:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_meta',
        type: 'text',
        fileId: 'file_pre_tx',
        bucketId: 'test_bucket',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      let calledInsideTransaction = false;
      mockGetFile.mockImplementation(async () => {
        if (transactionOpen) calledInsideTransaction = true;
        return {
          mimeType: 'application/pdf',
          name: 'pre_tx.pdf',
          sizeOriginal: 1024,
        };
      });

      await expect(syncMessages('conv_123')).resolves.toBe(true);
      expect(mockGetFile).toHaveBeenCalledWith('test_bucket', 'file_pre_tx');
      expect(calledInsideTransaction).toBe(false);
    });

    it('should infer type from MIME type for legacy messages', async () => {
      const messageDoc = {
        $id: 'msg_5',
        $createdAt: '2024-01-15T14:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_5',
        type: 'text',
        fileId: 'file_abc',
        bucketId: 'test_bucket',
        mimeType: 'audio/mpeg',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockQueryResults = null;

      await syncMessages('conv_123');

      const upsertCall = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO messages')
      );
      expect(upsertCall?.params[3]).toBe('audio');

      const attachmentInsert = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO attachments')
      );
      expect(attachmentInsert?.params[4]).toBe('audio');
    });

    it('should handle legacy attachments array', async () => {
      const messageDoc = {
        $id: 'msg_6',
        $createdAt: '2024-01-15T15:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_6',
        attachments: ['legacy_file_id'],
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockGetFile.mockResolvedValue({
        mimeType: 'image/png',
        name: 'legacy.png',
        sizeOriginal: 100000,
      });

      mockQueryResults = null;

      await syncMessages('conv_123');

      expect(mockGetFile).toHaveBeenCalledWith('test_bucket', 'legacy_file_id');

      const upsertCall = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO messages')
      );
      expect(upsertCall?.params[3]).toBe('image');
      expect(upsertCall?.params[13]).toBe(1);

      const attachmentInsert = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO attachments')
      );
      expect(attachmentInsert?.params).toEqual([
        'msg_6',
        'msg_6',
        'test_bucket',
        'legacy_file_id',
        'image',
        'image/png',
        'legacy.png',
        100000,
      ]);
    });

    it('should deduplicate concurrent syncs for same conversation', async () => {
      mockListDocuments.mockResolvedValue({ documents: [] });

      const sync1Promise = syncMessages('conv_123');
      const sync2Promise = syncMessages('conv_123');

      await Promise.all([sync1Promise, sync2Promise]);

      expect(mockListDocuments).toHaveBeenCalledTimes(1);
    });

    it('should queue syncs for different conversations', async () => {
      mockListDocuments.mockImplementation(() =>
        Promise.resolve({ documents: [] })
      );

      await syncMessages('conv_1');
      await syncMessages('conv_2');

      expect(mockListDocuments).toHaveBeenCalledTimes(2);
      expect(mockListDocuments).toHaveBeenNthCalledWith(
        1,
        'test_db',
        'test_messages',
        expect.arrayContaining([expect.objectContaining({ field: 'conversationId', value: 'conv_1' })])
      );
      expect(mockListDocuments).toHaveBeenNthCalledWith(
        2,
        'test_db',
        'test_messages',
        expect.arrayContaining([expect.objectContaining({ field: 'conversationId', value: 'conv_2' })])
      );
    });

    it('should clean up stale attachments for messages', async () => {
      const messageDoc = {
        $id: 'msg_7',
        $createdAt: '2024-01-15T16:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_7',
        type: 'image',
        fileId: 'file_new',
        bucketId: 'test_bucket',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockQueryResults = null;

      await syncMessages('conv_123');

      const deleteCall = mockRunCalls.find(call =>
        call.sql.includes('DELETE FROM attachments') && call.sql.includes('messageId')
      );

      expect(deleteCall).toBeDefined();
      expect(deleteCall?.params).toEqual(['msg_7', 'msg_7']);
    });

    it('should handle storage metadata fetch failures gracefully', async () => {
      const messageDoc = {
        $id: 'msg_8',
        $createdAt: '2024-01-15T17:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_8',
        type: 'text',
        fileId: 'missing_file',
        bucketId: 'test_bucket',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockGetFile.mockRejectedValue(new Error('File not found'));

      mockQueryResults = null;

      await expect(syncMessages('conv_123')).resolves.toBe(true);

      const attachmentInsert = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO attachments')
      );
      expect(attachmentInsert).toBeDefined();
    });

    it('should use messageId as attachment id', async () => {
      const messageDoc = {
        $id: 'msg_unique_id',
        $createdAt: '2024-01-15T18:00:00.000Z',
        conversationId: 'conv_123',
        senderId: 'user_9',
        type: 'file',
        fileId: 'file_xyz',
        bucketId: 'test_bucket',
      };

      mockListDocuments.mockResolvedValue({
        documents: [messageDoc],
      });

      mockQueryResults = null;

      await syncMessages('conv_123');

      const attachmentInsert = mockRunCalls.find(call =>
        call.sql.includes('INSERT INTO attachments')
      );

      expect(attachmentInsert?.params[0]).toBe('msg_unique_id');
      expect(attachmentInsert?.params[1]).toBe('msg_unique_id');
    });

    it('should normalize message types to valid values', async () => {
      const testCases = [
        { type: 'IMAGE', expected: 'image' },
        { type: 'Video', expected: 'video' },
        { type: 'AuDiO', expected: 'audio' },
        { type: 'unknown', expected: 'text' },
        { type: '', expected: 'text' },
      ];

      for (const testCase of testCases) {
        mockRunCalls = [];

        mockListDocuments.mockResolvedValue({
          documents: [{
            $id: `msg_${testCase.type}`,
            $createdAt: '2024-01-15T19:00:00.000Z',
            conversationId: 'conv_123',
            senderId: 'user_10',
            type: testCase.type,
          }],
        });

        await syncMessages('conv_123');

        const upsertCall = mockRunCalls.find(call =>
          call.sql.includes('INSERT INTO messages')
        );
        expect(upsertCall?.params[3]).toBe(testCase.expected);
      }
    });
  });

  describe('noteSeenMessage', () => {
    it('stores older seen anchors and returns true when anchor changed', async () => {
      const { db } = jest.requireMock('../lib/db');
      db.runAsync.mockResolvedValueOnce({ changes: 1, lastInsertRowId: 1 });

      await expect(noteSeenMessage('conv_123', '2024-01-10T00:00:00.000Z')).resolves.toBe(true);
      expect(db.runAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO conversation_sync_state'),
        expect.arrayContaining(['conv_123', '2024-01-10T00:00:00.000Z'])
      );
    });

    it('returns false when seen anchor does not move older', async () => {
      const { db } = jest.requireMock('../lib/db');
      db.runAsync.mockResolvedValueOnce({ changes: 0, lastInsertRowId: 0 });

      await expect(noteSeenMessage('conv_123', '2024-01-11T00:00:00.000Z')).resolves.toBe(false);
    });
  });
});
