import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useLocalChat } from '../useLocalChat';

const mockGetAllAsync = jest.fn();
const mockSyncMessages = jest.fn();

jest.mock('../../lib/db', () => ({
  db: {
    getAllAsync: (...args: any[]) => mockGetAllAsync(...args),
  },
}));

jest.mock('../../services/sync', () => ({
  syncMessages: (...args: any[]) => mockSyncMessages(...args),
}));

type HookSnapshot = ReturnType<typeof useLocalChat>;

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

describe('useLocalChat', () => {
  let latest: HookSnapshot | null = null;

  /** Render the hook under test and expose its latest snapshot to each assertion. */
  const Probe = ({ conversationId }: { conversationId: string }) => {
    latest = useLocalChat(conversationId);
    return null;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    latest = null;
    mockSyncMessages.mockResolvedValue(true);
  });

  it('maps DB rows to LocalMessage and joins first attachment', async () => {
    mockGetAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM messages')) {
        return Promise.resolve([
          {
            id: 'msg_1',
            conversationId: 'conv_1',
            senderId: 'user_1',
            type: 'unknown_type',
            body: null,
            createdAt: '2026-01-01T10:00:00.000Z',
            createdAtMs: 1767261600000,
            hasAttachments: 1,
          },
        ]);
      }
      if (sql.includes('FROM attachments WHERE messageId IN')) {
        return Promise.resolve([
          {
            id: 'att_1',
            messageId: 'msg_1',
            bucketId: 'chat_bucket',
            fileId: 'file_1',
            fileType: 'image',
            mimeType: 'image/jpeg',
            fileName: 'photo.jpg',
            fileSize: 1234,
            localPath: 'chat_media/file_1.jpg',
            downloadStatus: 'completed',
          },
        ]);
      }
      return Promise.resolve([]);
    });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe, { conversationId: 'conv_1' }));
    });

    await waitForCondition(() => Boolean(latest && !latest.loading && latest.messages.length === 1));

    expect(mockSyncMessages).toHaveBeenCalledWith('conv_1');
    expect(latest?.messages[0]).toMatchObject({
      $id: 'msg_1',
      conversationId: 'conv_1',
      senderId: 'user_1',
      type: 'text',
      body: '',
      hasAttachments: true,
      fileId: 'file_1',
      localPath: 'chat_media/file_1.jpg',
      downloadStatus: 'completed',
    });

    const attachmentQuery = mockGetAllAsync.mock.calls.find(([sql]) =>
      String(sql).includes('FROM attachments WHERE messageId IN')
    );
    expect(attachmentQuery).toBeDefined();
    expect(String(attachmentQuery?.[0])).toContain('IN (?)');
    expect(attachmentQuery?.[1]).toEqual(['msg_1']);

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('skips attachment query when no messages are found', async () => {
    mockGetAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM messages')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe, { conversationId: 'conv_empty' }));
    });

    await waitForCondition(() => Boolean(latest && !latest.loading));

    const hasAttachmentQuery = mockGetAllAsync.mock.calls.some(([sql]) =>
      String(sql).includes('FROM attachments WHERE messageId IN')
    );
    expect(hasAttachmentQuery).toBe(false);
    expect(mockSyncMessages).toHaveBeenCalledWith('conv_empty');

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('refresh reloads messages without triggering sync again', async () => {
    const messageRowsByCall = [
      [
        {
          id: 'msg_old',
          conversationId: 'conv_refresh',
          senderId: 'user_1',
          type: 'text',
          body: 'old',
          createdAt: '2026-01-01T10:00:00.000Z',
          createdAtMs: 1767261600000,
          hasAttachments: 0,
        },
      ],
      [
        {
          id: 'msg_old',
          conversationId: 'conv_refresh',
          senderId: 'user_1',
          type: 'text',
          body: 'old',
          createdAt: '2026-01-01T10:00:00.000Z',
          createdAtMs: 1767261600000,
          hasAttachments: 0,
        },
      ],
      [
        {
          id: 'msg_new',
          conversationId: 'conv_refresh',
          senderId: 'user_2',
          type: 'text',
          body: 'new',
          createdAt: '2026-01-01T11:00:00.000Z',
          createdAtMs: 1767265200000,
          hasAttachments: 0,
        },
      ],
    ];

    mockGetAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM messages')) {
        return Promise.resolve(messageRowsByCall.shift() ?? []);
      }
      return Promise.resolve([]);
    });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe, { conversationId: 'conv_refresh' }));
    });

    await waitForCondition(
      () => Boolean(latest && !latest.loading && latest.messages[0]?.$id === 'msg_old')
    );

    expect(mockSyncMessages).toHaveBeenCalledTimes(1);

    await act(async () => {
      await latest?.refresh();
    });

    await waitForCondition(
      () => Boolean(latest && !latest.loading && latest.messages[0]?.$id === 'msg_new')
    );

    expect(latest?.loading).toBe(false);
    expect(mockSyncMessages).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('exposes syncError and keeps local messages when sync fails', async () => {
    mockGetAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM messages')) {
        return Promise.resolve([
          {
            id: 'msg_local',
            conversationId: 'conv_sync_fail',
            senderId: 'user_1',
            type: 'text',
            body: 'local cache',
            createdAt: '2026-01-01T10:00:00.000Z',
            createdAtMs: 1767261600000,
            hasAttachments: 0,
          },
        ]);
      }
      return Promise.resolve([]);
    });
    mockSyncMessages.mockRejectedValue(new Error('network down'));

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe, { conversationId: 'conv_sync_fail' }));
    });

    await waitForCondition(
      () => Boolean(latest && !latest.loading && latest.messages[0]?.$id === 'msg_local')
    );

    expect(latest?.syncError).toBe('Sync failed. Showing cached messages.');
    expect(latest?.messages[0]?.body).toBe('local cache');

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('sets syncError when refresh after successful sync fails', async () => {
    let messageQueryCount = 0;
    mockGetAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM messages')) {
        messageQueryCount += 1;
        if (messageQueryCount === 1) {
          return Promise.resolve([
            {
              id: 'msg_local',
              conversationId: 'conv_refresh_fail',
              senderId: 'user_1',
              type: 'text',
              body: 'local cache',
              createdAt: '2026-01-01T10:00:00.000Z',
              createdAtMs: 1767261600000,
              hasAttachments: 0,
            },
          ]);
        }
        return Promise.reject(new Error('sqlite read failed'));
      }
      return Promise.resolve([]);
    });

    let renderer: any;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe, { conversationId: 'conv_refresh_fail' }));
    });

    await waitForCondition(() => Boolean(latest && !latest.loading));

    expect(mockSyncMessages).toHaveBeenCalledWith('conv_refresh_fail');
    expect(latest?.syncError).toBe('Failed to refresh messages.');
    expect(latest?.messages[0]?.$id).toBe('msg_local');

    await act(async () => {
      renderer!.unmount();
    });
  });
});
