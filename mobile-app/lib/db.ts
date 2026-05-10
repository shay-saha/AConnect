import * as SQLite from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * SafeDatabase wraps the raw expo-sqlite instance to strictly serialize
 * all database operations, preventing INVALID_STATE_ERR race conditions.
 */
class SafeDatabase {
  private rawDb: SQLite.SQLiteDatabase;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(db: SQLite.SQLiteDatabase) {
    this.rawDb = db;
  }

  /**
   * Enqueues an async task to ensure sequential execution.
   * Even if the previous task fails, the next one still runs.
   */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => {},
      () => {}
    );
    return next;
  }

  getAllAsync<T>(sql: string, params?: SQLite.SQLiteBindParams): Promise<T[]> {
    return this.enqueue(() =>
      params !== undefined
        ? this.rawDb.getAllAsync<T>(sql, params)
        : this.rawDb.getAllAsync<T>(sql)
    );
  }

  getFirstAsync<T>(sql: string, params?: SQLite.SQLiteBindParams): Promise<T | null> {
    return this.enqueue(() =>
      params !== undefined
        ? this.rawDb.getFirstAsync<T>(sql, params)
        : this.rawDb.getFirstAsync<T>(sql)
    );
  }

  runAsync(sql: string, params?: SQLite.SQLiteBindParams): Promise<SQLite.SQLiteRunResult> {
    return this.enqueue(() =>
      params !== undefined
        ? this.rawDb.runAsync(sql, params)
        : this.rawDb.runAsync(sql)
    );
  }

  execAsync(sql: string): Promise<void> {
    return this.enqueue(() => this.rawDb.execAsync(sql));
  }

  /**
   * Executes a transaction. The callback receives the raw database handle
   * to avoid nested queue locking (deadlock). Use `tx` for all operations
   * inside the transaction instead of `db`.
   */
  withTransactionAsync<T>(task: (tx: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      let result: T;
      await this.rawDb.withTransactionAsync(async () => {
        result = await task(this.rawDb);
      });
      return result!;
    });
  }
}

const rawDb = SQLite.openDatabaseSync('chat_vault.db');
const db = new SafeDatabase(rawDb);
const RECONCILE_IO_CONCURRENCY = 6;

const PRAGMA_STATEMENTS = [
  'PRAGMA journal_mode = WAL;',
  'PRAGMA synchronous = NORMAL;',
  'PRAGMA foreign_keys = ON;',
];

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY NOT NULL,
    conversationId TEXT NOT NULL,
    senderId TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    body TEXT,
    pollOptionsJson TEXT,
    pollVoteCountsJson TEXT,
    pollTotalVotes INTEGER DEFAULT 0,
    pollResultsVisibility TEXT DEFAULT 'after_vote',
    pollAllowUnvote INTEGER DEFAULT 1,
    pollClosesAt TEXT,
    createdAt TEXT NOT NULL,
    createdAtMs INTEGER NOT NULL,
    hasAttachments INTEGER DEFAULT 0
  );`,
  `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY NOT NULL,
    messageId TEXT NOT NULL,
    bucketId TEXT NOT NULL,
    fileId TEXT NOT NULL,
    fileType TEXT,
    mimeType TEXT,
    fileName TEXT,
    fileSize INTEGER,
    localPath TEXT,
    downloadStatus TEXT DEFAULT 'pending',
    FOREIGN KEY(messageId) REFERENCES messages(id) ON DELETE CASCADE
  );`,
  'CREATE INDEX IF NOT EXISTS idx_attachments_messageId ON attachments(messageId);',
  'CREATE INDEX IF NOT EXISTS idx_messages_conversationId ON messages(conversationId);',
  'CREATE INDEX IF NOT EXISTS idx_messages_createdAtMs ON messages(createdAtMs);',
  'CREATE INDEX IF NOT EXISTS idx_messages_conv_createdAtMs ON messages(conversationId, createdAtMs);',
  `CREATE TABLE IF NOT EXISTS conversation_sync_state (
    conversationId TEXT PRIMARY KEY NOT NULL,
    oldestSeenCreatedAt TEXT,
    oldestSeenCreatedAtMs INTEGER,
    updatedAt TEXT NOT NULL
  );`,
];

/** Check whether a file size value is usable for completion validation. */
const hasExpectedFileSize = (size?: number | null): size is number =>
  typeof size === 'number' && Number.isFinite(size) && size > 0;

/** Decide whether a local file looks complete enough to trust as downloaded media. */
const isLikelyCompleteLocalFile = (
  fileInfo: { exists: boolean; size?: number | null },
  expectedSize?: number | null
): boolean => {
  if (!fileInfo.exists) return false;
  const actualSize = typeof fileInfo.size === 'number' ? fileInfo.size : null;

  if (actualSize !== null && actualSize <= 0) return false;
  if (!hasExpectedFileSize(expectedSize) || actualSize === null) return true;

  return actualSize >= expectedSize;
};

/** Run an async worker across items with a fixed maximum concurrency. */
const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  if (items.length === 0) return [];

  const results = new Array<R>(items.length);
  const workerCount = Math.max(1, Math.min(limit, items.length));
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) break;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
};

/** Add any message columns that may be missing from older local schemas. */
const ensureMessageColumns = async (tx: SQLite.SQLiteDatabase): Promise<void> => {
  const cols = await tx.getAllAsync<{ name: string }>(
    "PRAGMA table_info(messages);"
  );
  const names = new Set(cols.map((c) => c.name));

  if (!names.has('type')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN type TEXT NOT NULL DEFAULT 'text';");
  }

  if (!names.has('pollOptionsJson')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN pollOptionsJson TEXT;");
  }

  if (!names.has('pollVoteCountsJson')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN pollVoteCountsJson TEXT;");
  }

  if (!names.has('pollTotalVotes')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN pollTotalVotes INTEGER DEFAULT 0;");
  }

  if (!names.has('pollResultsVisibility')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN pollResultsVisibility TEXT DEFAULT 'after_vote';");
  }

  if (!names.has('pollAllowUnvote')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN pollAllowUnvote INTEGER DEFAULT 1;");
  }

  if (!names.has('pollClosesAt')) {
    await tx.runAsync("ALTER TABLE messages ADD COLUMN pollClosesAt TEXT;");
  }
};

/** Initialize the local chat vault schema and schedule attachment reconciliation. */
export const initVault = async (): Promise<void> => {
  for (const pragma of PRAGMA_STATEMENTS) {
    await db.execAsync(pragma);
  }

  await db.withTransactionAsync(async (tx) => {
    for (const stmt of SCHEMA_STATEMENTS) {
      await tx.runAsync(stmt);
    }
    
    await ensureMessageColumns(tx);

    await tx.runAsync("UPDATE attachments SET downloadStatus = 'pending' WHERE downloadStatus = 'downloading';");
  });

  setTimeout(() => {
    void reconcileAttachmentState();
  }, 500);
};

/**
 * Reconciles the attachment download states with actual files on disk.
 * - If DB says 'completed' but file doesn't exist → reset to 'pending'
 * - If DB says 'pending' but file exists → update to 'completed'
 */
const reconcileAttachmentState = async (): Promise<void> => {
  try {
    console.log('[DB] Starting attachment reconciliation');
    const mediaDir = `${FileSystem.documentDirectory}chat_media/`;
    const dirInfo = await FileSystem.getInfoAsync(mediaDir);
    if (!dirInfo.exists) {
      console.log('[DB] Media directory does not exist, skipping reconciliation');
      return;
    }

    const attachments = await db.getAllAsync<{
      id: string;
      localPath: string | null;
      downloadStatus: string | null;
      fileSize: number | null;
    }>('SELECT id, localPath, downloadStatus, fileSize FROM attachments WHERE localPath IS NOT NULL;');

    console.log('[DB] Reconciling', attachments.length, 'attachments with localPath');

    const attachmentsWithPath = attachments.filter(
      (att): att is { id: string; localPath: string; downloadStatus: string | null; fileSize: number | null } =>
        Boolean(att.localPath)
    );

    const checks = await mapWithConcurrency(
      attachmentsWithPath,
      RECONCILE_IO_CONCURRENCY,
      async (att) => {
        let fileUri = att.localPath.startsWith('file://')
          ? att.localPath
          : `${FileSystem.documentDirectory}${att.localPath}`;

        let fileExists = false;
        let fileIsComplete = false;
        try {
          let fileInfo = await FileSystem.getInfoAsync(fileUri);

          if (!fileInfo.exists) {
            const parts = att.localPath.split('/');
            const filename = parts[parts.length - 1];
            fileUri = `${mediaDir}${filename}`;
            fileInfo = await FileSystem.getInfoAsync(fileUri);
          }

          fileExists = fileInfo.exists;
          fileIsComplete = isLikelyCompleteLocalFile(fileInfo, att.fileSize);
        } catch {
          fileExists = false;
          fileIsComplete = false;
        }

        return {
          id: att.id,
          localPath: att.localPath,
          downloadStatus: att.downloadStatus,
          fileUri,
          fileExists,
          fileIsComplete,
        };
      }
    );

    const fileUrisToDelete: string[] = [];
    const idsToMarkPending: string[] = [];
    const idsToMarkCompleted: string[] = [];

    for (const check of checks) {
      if (check.downloadStatus === 'completed' && !check.fileIsComplete) {
        console.log('[DB] Reconcile: File invalid for completed attachment:', check.id.slice(-5), check.localPath);
        if (check.fileExists) fileUrisToDelete.push(check.fileUri);
        idsToMarkPending.push(check.id);
      } else if (check.downloadStatus !== 'completed' && check.fileIsComplete) {
        console.log('[DB] Reconcile: Marking as completed:', check.id.slice(-5), check.localPath);
        idsToMarkCompleted.push(check.id);
      } else if (check.downloadStatus !== 'completed' && check.fileExists && !check.fileIsComplete) {
        fileUrisToDelete.push(check.fileUri);
      }
    }

    const uniqueFileUrisToDelete = Array.from(new Set(fileUrisToDelete));
    await mapWithConcurrency(uniqueFileUrisToDelete, RECONCILE_IO_CONCURRENCY, async (fileUri) => {
      try {
        await FileSystem.deleteAsync(fileUri, { idempotent: true });
      } catch {
      }
      return undefined;
    });

    if (idsToMarkPending.length > 0 || idsToMarkCompleted.length > 0) {
      await db.withTransactionAsync(async (tx) => {
        for (const id of idsToMarkPending) {
          await tx.runAsync(
            'UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;',
            ['pending', id]
          );
        }
        for (const id of idsToMarkCompleted) {
          await tx.runAsync(
            'UPDATE attachments SET downloadStatus = ? WHERE id = ?;',
            ['completed', id]
          );
        }
      });
    }

    console.log('[DB] Attachment reconciliation completed');
  } catch (e) {
    console.warn('Attachment reconciliation failed:', e);
  }
};

/**
 * Clears all data from the vault (messages, attachments, and media files).
 * Call this on logout to ensure data isolation between users.
 */
export const clearVault = async (): Promise<void> => {
  try {
    console.log('[DB] Clearing vault...');

    await db.withTransactionAsync(async (tx) => {
      await tx.runAsync('DELETE FROM attachments;');
      await tx.runAsync('DELETE FROM messages;');
      await tx.runAsync('DELETE FROM conversation_sync_state;');
    });

    const mediaDir = `${FileSystem.documentDirectory}chat_media/`;
    const dirInfo = await FileSystem.getInfoAsync(mediaDir);
    if (dirInfo.exists) {
      console.log('[DB] Deleting chat_media directory...');
      await FileSystem.deleteAsync(mediaDir, { idempotent: true });
    }
    
    console.log('[DB] Vault cleared successfully');
  } catch (e) {
    console.warn('[DB] Failed to clear vault:', e);
  }
};

export { db };
