/**
 * Mock for the database module
 * Simulates SQLite operations with an in-memory store
 */

export interface MockAttachment {
  id: string;
  messageId: string;
  bucketId: string;
  fileId: string;
  fileType?: string;
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  localPath?: string | null;
  downloadStatus?: string;
}

export interface MockMessage {
  id: string;
  conversationId: string;
  senderId: string;
  type: string;
  body?: string;
  createdAt: string;
  createdAtMs: number;
  hasAttachments?: number;
}

const mockAttachments: Map<string, MockAttachment> = new Map();
const mockMessages: Map<string, MockMessage> = new Map();

let lastQuery = '';
let lastParams: unknown[] = [];

/** Reset the in-memory mock database state and recorded query metadata. */
export function __resetMockDB(): void {
  mockAttachments.clear();
  mockMessages.clear();
  lastQuery = '';
  lastParams = [];
}

/** Return the most recent SQL statement and parameters sent to the mock DB. */
export function __getLastQuery(): { sql: string; params: unknown[] } {
  return { sql: lastQuery, params: lastParams };
}

/** Seed the mock message table with a test message record. */
export function __addMockMessage(message: MockMessage): void {
  console.log('[Mock DB] Adding message:', message.id, 'Total now:', mockMessages.size + 1);
  mockMessages.set(message.id, message);
}

/** Seed the mock attachment table with a test attachment record. */
export function __addMockAttachment(attachment: MockAttachment): void {
  console.log('[Mock DB] Adding attachment:', attachment.id, 'Total now:', mockAttachments.size + 1);
  mockAttachments.set(attachment.id, attachment);
}

/** Return all mock attachments currently stored in memory. */
export function __getMockAttachments(): MockAttachment[] {
  console.log('[Mock DB] Getting attachments, count:', mockAttachments.size);
  return Array.from(mockAttachments.values());
}

/** Return all mock messages currently stored in memory. */
export function __getMockMessages(): MockMessage[] {
  console.log('[Mock DB] Getting messages, count:', mockMessages.size);
  return Array.from(mockMessages.values());
}

/** Parse supported SELECT queries against the in-memory mock tables. */
function parseSelectQuery<T>(sql: string, params?: unknown[]): T[] {
  lastQuery = sql;
  lastParams = params || [];

  const normalizedSql = sql.replace(/\s+/g, ' ').toLowerCase();

  if (normalizedSql.includes('sum(a.filesize)') && normalizedSql.includes('group by')) {
    const results = aggregateByConversation(sql, params);
    return results as T[];
  }

  if (sql.includes('FROM attachments') && sql.includes('JOIN messages')) {
    const results: Array<Record<string, unknown>> = [];

    for (const att of mockAttachments.values()) {
      const message = mockMessages.get(att.messageId);
      if (!message) continue;

      if (sql.includes('m.conversationId = ?') || sql.includes('conversationId = ?')) {
        const filterId = params?.[0];
        if (filterId && message.conversationId !== filterId) continue;
      }

      if (sql.includes("downloadStatus = ?") && params?.includes('completed')) {
        if (att.downloadStatus !== 'completed') continue;
      }

      if (sql.includes('localPath IS NOT NULL') && !att.localPath) {
        continue;
      }

      const typeMatch = sql.match(/fileType = \?/);
      if (typeMatch && params) {
        const typeIndex = params.findIndex(p => ['image', 'video', 'file', 'audio'].includes(p as string));
        if (typeIndex >= 0 && att.fileType !== params[typeIndex]) continue;
      }

      results.push({
        id: att.id,
        localPath: att.localPath,
        messageId: att.messageId,
        conversationId: message.conversationId,
        fileSize: att.fileSize,
        fileType: att.fileType,
      });
    }

    return results as T[];
  }

  if (sql.includes('FROM attachments')) {
    const results: Array<Record<string, unknown>> = [];

    for (const att of mockAttachments.values()) {
      if (sql.includes("downloadStatus = ?")) {
        const statusIndex = params?.findIndex(p => ['completed', 'pending', 'downloading'].includes(p as string));
        if (statusIndex !== undefined && statusIndex >= 0 && params && att.downloadStatus !== params[statusIndex]) continue;
      }

      if (sql.includes('localPath IS NOT NULL') && !att.localPath) {
        continue;
      }

      results.push({ ...att });
    }

    return results as T[];
  }

  return [];
}

/** Aggregate attachment storage metrics by conversation for storage-usage queries. */
function aggregateByConversation(sql: string, params?: unknown[]): Array<Record<string, unknown>> {
  const aggregations = new Map<string, {
    conversationId: string;
    totalSize: number;
    imageSize: number;
    videoSize: number;
    fileSize: number;
    lastActive: number;
  }>();

  if (debugMode) {
    console.log('[Aggregate] Processing', mockAttachments.size, 'attachments');
  }

  for (const att of mockAttachments.values()) {
    const shouldInclude = att.downloadStatus === 'completed' && att.localPath && att.fileSize != null;

    if (debugMode) {
      console.log('[Aggregate] Attachment:', att.id, 'include:', shouldInclude, 'status:', att.downloadStatus, 'localPath:', att.localPath, 'fileSize:', att.fileSize);
    }

    if (!shouldInclude) {
      continue;
    }

    const message = mockMessages.get(att.messageId);
    if (!message) {
      if (debugMode) console.log('[Aggregate] No message found for', att.messageId);
      continue;
    }

    const convId = message.conversationId;
    const existing = aggregations.get(convId);

    const isImage = att.fileType === 'image';
    const isVideo = att.fileType === 'video';
    const isOtherFile = att.fileType && !isImage && !isVideo;

    if (existing) {
      existing.totalSize += att.fileSize!;
      if (isImage) existing.imageSize += att.fileSize!;
      if (isVideo) existing.videoSize += att.fileSize!;
      if (isOtherFile) existing.fileSize += att.fileSize!;
      if (message.createdAtMs > existing.lastActive) {
        existing.lastActive = message.createdAtMs;
      }
    } else {
      aggregations.set(convId, {
        conversationId: convId,
        totalSize: att.fileSize!,
        imageSize: isImage ? att.fileSize! : 0,
        videoSize: isVideo ? att.fileSize! : 0,
        fileSize: isOtherFile ? att.fileSize! : 0,
        lastActive: message.createdAtMs,
      });
    }
  }

  const results = Array.from(aggregations.values())
    .sort((a, b) => b.totalSize - a.totalSize);

  if (debugMode) {
    console.log('[Aggregate] Results:', results);
  }

  return results;
}

let debugMode = false;
/** Enable verbose logging to help debug mock DB behavior in tests. */
export function __enableDebug() {
  debugMode = true;
}

export const db = {
  getAllAsync: jest.fn(<T>(sql: string, params?: unknown[]): Promise<T[]> => {
    console.log('[DB Mock] Query:', sql.substring(0, 150));
    console.log('[DB Mock] Params:', params);
    console.log('[DB Mock] Attachments count:', mockAttachments.size);
    console.log('[DB Mock] Messages count:', mockMessages.size);
    const results = parseSelectQuery<T>(sql, params);
    console.log('[DB Mock] Results:', results);
    return Promise.resolve(results);
  }),

  getFirstAsync: jest.fn(<T>(sql: string, params?: unknown[]): Promise<T | null> => {
    const results = parseSelectQuery<T>(sql, params);
    return Promise.resolve(results[0] || null);
  }),

  runAsync: jest.fn((sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowId: number }> => {
    lastQuery = sql;
    lastParams = params || [];

    if (sql.startsWith('UPDATE attachments')) {
      let updated = 0;
      const id = params?.find(p => typeof p === 'string' && p.startsWith('att_'));

      if (id && mockAttachments.has(id as string)) {
        const att = mockAttachments.get(id as string)!;

        if (sql.includes('localPath')) {
          const pathIndex = params?.findIndex(p => p === null || (typeof p === 'string' && p.includes('chat_media')));
          if (pathIndex !== undefined && pathIndex >= 0 && params) {
            att.localPath = params[pathIndex] as string | null;
          }
        }

        const statusIndex = params?.findIndex(p => ['pending', 'completed', 'downloading'].includes(p as string));
        if (statusIndex !== undefined && statusIndex >= 0 && params) {
          att.downloadStatus = params[statusIndex] as string;
        }

        updated = 1;
      }

      return Promise.resolve({ changes: updated, lastInsertRowId: 0 });
    }

    return Promise.resolve({ changes: 0, lastInsertRowId: 0 });
  }),

  execAsync: jest.fn((_sql: string): Promise<void> => {
    return Promise.resolve();
  }),

  withTransactionAsync: jest.fn(<T>(task: (tx: unknown) => Promise<T>): Promise<T> => {
    return task({
      getAllAsync: db.getAllAsync,
      getFirstAsync: db.getFirstAsync,
      runAsync: db.runAsync,
    });
  }),
};

export const __mockDb = {
  reset: __resetMockDB,
  getLastQuery: __getLastQuery,
  addMessage: __addMockMessage,
  addAttachment: __addMockAttachment,
  getAttachments: __getMockAttachments,
  getMessages: __getMockMessages,
};
