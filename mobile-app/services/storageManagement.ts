import * as FileSystem from 'expo-file-system/legacy';
import { db } from '../lib/db';
import { getAbsolutePath, ensureDirExists, getMediaDirectory } from '../utils/fileSystem';

export interface ChatStorageItem {
  conversationId: string;
  conversationName: string;
  totalSize: number;
  imageSize: number;
  videoSize: number;
  fileSize: number;
  lastActive: number;
}

export interface StorageBreakdown {
  totalUsed: number;
  cacheSize: number;
  chatBreakdown: ChatStorageItem[];
}

/** Convert a value into a finite number, falling back when conversion fails. */
const toNumber = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const RECONCILE_IO_CONCURRENCY = 6;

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

/**
 * Recursively lists all files in a directory using the legacy FileSystem API.
 * @param dirUri - The directory URI to list files from.
 * @returns Array of file URIs with their sizes.
 */
const listFilesRecursive = async (dirUri: string): Promise<{ uri: string; size: number }[]> => {
  try {
    const dirInfo = await FileSystem.getInfoAsync(dirUri);
    if (!dirInfo.exists) return [];

    const entries = await FileSystem.readDirectoryAsync(dirUri);
    const files: { uri: string; size: number }[] = [];

    for (const entry of entries) {
      const entryUri = `${dirUri}${entry}`;
      const entryInfo = await FileSystem.getInfoAsync(entryUri);
      
      if (entryInfo.exists) {
        if (entryInfo.isDirectory) {
          const subFiles = await listFilesRecursive(`${entryUri}/`);
          files.push(...subFiles);
        } else {
          files.push({ uri: entryUri, size: entryInfo.size ?? 0 });
        }
      }
    }

    return files;
  } catch {
    return [];
  }
};

/**
 * Calculates the total size of all files in a directory.
 * @param dirUri - The directory URI to calculate size for.
 * @returns Total size in bytes.
 */
const getFolderSizeBytes = async (dirUri: string): Promise<number> => {
  try {
    const files = await listFilesRecursive(dirUri);
    return files.reduce((total, file) => total + file.size, 0);
  } catch {
    return 0;
  }
};

export const calculateStorageUsage = async (opts?: {
  resolveConversationName?: (conversationId: string) => Promise<string>;
  verifyOnDisk?: boolean;
}): Promise<StorageBreakdown> => {
  await ensureDirExists();
  const mediaDir = getMediaDirectory();

  if (opts?.verifyOnDisk) {
    await reconcileDBWithDisk(mediaDir);
  }

  const rows = await db.getAllAsync<{
    conversationId: string;
    totalSize: number | null;
    imageSize: number | null;
    videoSize: number | null;
    fileSize: number | null;
    lastActive: number | null;
  }>(
    `SELECT
      m.conversationId AS conversationId,
      COALESCE(SUM(a.fileSize), 0) AS totalSize,
      COALESCE(SUM(CASE WHEN a.fileType = 'image' THEN a.fileSize ELSE 0 END), 0) AS imageSize,
      COALESCE(SUM(CASE WHEN a.fileType = 'video' THEN a.fileSize ELSE 0 END), 0) AS videoSize,
      COALESCE(SUM(CASE WHEN a.fileType NOT IN ('image','video') THEN a.fileSize ELSE 0 END), 0) AS fileSize,
      COALESCE(MAX(m.createdAtMs), 0) AS lastActive
    FROM attachments a
    JOIN messages m ON a.messageId = m.id
    WHERE a.downloadStatus = 'completed' AND a.localPath IS NOT NULL AND a.fileSize IS NOT NULL
    GROUP BY m.conversationId
    ORDER BY totalSize DESC;`
  );

  const chatBreakdown: ChatStorageItem[] = [];
  for (const row of rows) {
    const conversationName = opts?.resolveConversationName
      ? await opts.resolveConversationName(row.conversationId)
      : row.conversationId;

    chatBreakdown.push({
      conversationId: row.conversationId,
      conversationName,
      totalSize: toNumber(row.totalSize),
      imageSize: toNumber(row.imageSize),
      videoSize: toNumber(row.videoSize),
      fileSize: toNumber(row.fileSize),
      lastActive: toNumber(row.lastActive),
    });
  }

  const totalUsed = chatBreakdown.reduce((sum, it) => sum + it.totalSize, 0);

  return {
    totalUsed,
    cacheSize: 0,
    chatBreakdown,
  };
};

/**
 * Reconciles DB attachment records with actual files on disk.
 * - If DB says 'completed' but file doesn't exist → reset to 'pending'
 * - If DB has absolute path but file exists → fix to relative path
 * - Updates fileSize from actual disk if different
 * - Resets stuck 'downloading' status to 'pending' (app was killed mid-download)
 */
const reconcileDBWithDisk = async (mediaDir: string): Promise<void> => {
  await db.runAsync(
    'UPDATE attachments SET downloadStatus = ? WHERE downloadStatus = ?;',
    ['pending', 'downloading']
  );

  const attachments = await db.getAllAsync<{
    id: string;
    localPath: string | null;
    downloadStatus: string | null;
    fileSize: number | null;
    fileName: string | null;
    fileId: string | null;
  }>('SELECT id, localPath, downloadStatus, fileSize, fileName, fileId FROM attachments WHERE downloadStatus = ? AND localPath IS NOT NULL;', ['completed']);

  const attachmentsWithPath = attachments.filter(
    (att): att is {
      id: string;
      localPath: string;
      downloadStatus: string | null;
      fileSize: number | null;
      fileName: string | null;
      fileId: string | null;
    } => Boolean(att.localPath)
  );

  const actions = await mapWithConcurrency(
    attachmentsWithPath,
    RECONCILE_IO_CONCURRENCY,
    async (att) => {
      const parts = att.localPath.split('/');
      const filename = parts[parts.length - 1];

      const correctRelativePath = `chat_media/${filename}`;

      const fileUri = `${mediaDir}${filename}`;

      try {
        const fileInfo = await FileSystem.getInfoAsync(fileUri);

        if (!fileInfo.exists) {
          return {
            id: att.id,
            kind: 'reset_pending' as const,
          };
        }

        const actualSize = fileInfo.size;
        const needsPathFix = att.localPath !== correctRelativePath;
        const needsSizeFix = actualSize !== undefined && actualSize > 0 && att.fileSize !== actualSize;

        if (!needsPathFix && !needsSizeFix) return null;
        return {
          id: att.id,
          kind: 'fix_path_or_size' as const,
          correctRelativePath,
          sizeToStore: needsSizeFix ? actualSize ?? null : null,
        };
      } catch {
        return {
          id: att.id,
          kind: 'reset_pending' as const,
        };
      }
    }
  );

  const effectiveActions = actions.filter((action) => action !== null);
  if (effectiveActions.length === 0) return;

  await db.withTransactionAsync(async (tx) => {
    for (const action of effectiveActions) {
      if (action.kind === 'reset_pending') {
        await tx.runAsync(
          'UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;',
          ['pending', action.id]
        );
      } else {
        await tx.runAsync(
          'UPDATE attachments SET localPath = ?, fileSize = COALESCE(?, fileSize) WHERE id = ?;',
          [action.correctRelativePath, action.sizeToStore, action.id]
        );
      }
    }
  });
};

/** Delete cached files that are no longer referenced by any attachment record. */
export const clearGlobalCache = async (): Promise<{ deletedFiles: number; deletedBytes: number }> => {
  await ensureDirExists();
  const mediaDir = getMediaDirectory();

  const rows = await db.getAllAsync<{ localPath: string }>(
    `SELECT localPath FROM attachments WHERE localPath IS NOT NULL;`
  );

  const keepAbsolutePaths = new Set(
    rows
      .map((r) => r.localPath)
      .filter(Boolean)
      .map((p) => {
        if (p.startsWith('file://')) return p;
        return getAbsolutePath(p);
      })
  );

  const files = await listFilesRecursive(mediaDir);
  let deletedFiles = 0;
  let deletedBytes = 0;

  for (const file of files) {
    if (keepAbsolutePaths.has(file.uri)) continue;

    deletedBytes += file.size;

    try {
      await FileSystem.deleteAsync(file.uri, { idempotent: true });
      deletedFiles += 1;
    } catch {
    }
  }

  return { deletedFiles, deletedBytes };
};

/** Delete cached media for a single conversation and reset attachment states. */
export const deleteChatMedia = async (
  conversationId: string,
  type: 'image' | 'video' | 'file' | 'audio' | 'all' = 'all'
): Promise<{ deletedFiles: number; deletedBytes: number }> => {
  await ensureDirExists();
  const mediaDir = getMediaDirectory();

  const params: any[] = [conversationId];
  let typeClause = '';
  if (type !== 'all') {
    typeClause = ' AND a.fileType = ?';
    params.push(type);
  }

  const rows = await db.getAllAsync<{
    id: string;
    localPath: string | null;
  }>(
    `SELECT a.id as id, a.localPath as localPath
     FROM attachments a
     JOIN messages m ON a.messageId = m.id
     WHERE m.conversationId = ?
       AND a.downloadStatus = 'completed'
       AND a.localPath IS NOT NULL${typeClause};`,
    params
  );

  let deletedFiles = 0;
  let deletedBytes = 0;

  for (const row of rows) {
    if (!row.localPath) continue;

    const pathParts = row.localPath.split('/');
    const filename = pathParts[pathParts.length - 1];
    const fileUri = `${mediaDir}${filename}`;
    
    try {
      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      if (fileInfo.exists) {
        deletedBytes += fileInfo.size ?? 0;
        await FileSystem.deleteAsync(fileUri, { idempotent: true });
        deletedFiles += 1;
      }
    } catch {
    }

    await db.runAsync('UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;', [
      'pending',
      row.id,
    ]);
  }

  return { deletedFiles, deletedBytes };
};

/** Run orphaned-media cleanup using the shared global cache deletion flow. */
export const cleanupOrphanedMedia = async (): Promise<void> => {
  await clearGlobalCache();
};
