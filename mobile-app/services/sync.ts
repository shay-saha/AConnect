import { databases, storage, DATABASE_ID, MESSAGES_COLLECTION_ID, CHAT_BUCKET_ID } from '../src/lib/appwrite';
import { Query } from 'react-native-appwrite';
import { db } from '../lib/db';

let syncQueue: Promise<unknown> = Promise.resolve();
const inFlightByConversation = new Map<string, Promise<boolean>>();
const INITIAL_SYNC_LIMIT = 50;
const EXTRA_OLDER_MESSAGES_LIMIT = 25;
const SYNC_PAGE_SIZE = 100;
const MAX_SYNC_PAGES = 200;
const isDebugEnabled = process.env.NODE_ENV === 'development';

/** Log sync diagnostics only in development builds. */
const debugLog = (...args: unknown[]): void => {
  if (isDebugEnabled) {
    console.log(...args);
  }
};

/** Convert a value into a non-negative integer with a safe fallback. */
const toSafeInteger = (value: unknown, fallback = 0): number => {
  const numberValue = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numberValue)) return fallback;
  return Math.max(0, Math.floor(numberValue));
};

/** Normalize a date-like value into epoch milliseconds when possible. */
const toDateTimeMillis = (value: unknown): number | null => {
  if (value instanceof Date) {
    const timestamp = value.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const timestamp = new Date(normalized).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

/** Serialize sync tasks so database work does not overlap unexpectedly. */
const enqueue = async <T>(fn: () => Promise<T>): Promise<T> => {
  const run = syncQueue.then(fn, fn);
  syncQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

type MessageType = 'text' | 'image' | 'video' | 'audio' | 'file' | 'post_share' | 'poll';

/** Infer a supported local message type from a storage MIME type. */
const inferTypeFromMime = (mimeType?: string | null): MessageType => {
  const m = (mimeType || '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'file';
};

type StorageFileInfo = {
  mimeType?: string;
  name?: string;
  sizeOriginal?: number;
};

type ConversationBounds = {
  oldestCreatedAt: string | null;
  newestCreatedAt: string | null;
};

type CountRow = {
  count: number | null;
};

type SeenAnchorRow = {
  oldestSeenCreatedAt: string | null;
};

/** Read the current oldest and newest local message timestamps for a conversation. */
const getConversationBounds = async (conversationId: string): Promise<ConversationBounds> => {
  const row = await db.getFirstAsync<ConversationBounds>(
    `SELECT
      (SELECT createdAt FROM messages WHERE conversationId = ? ORDER BY createdAtMs ASC LIMIT 1) AS oldestCreatedAt,
      (SELECT createdAt FROM messages WHERE conversationId = ? ORDER BY createdAtMs DESC LIMIT 1) AS newestCreatedAt;`,
    [conversationId, conversationId]
  );

  return {
    oldestCreatedAt: row?.oldestCreatedAt ?? null,
    newestCreatedAt: row?.newestCreatedAt ?? null,
  };
};

/** Read the oldest seen-message anchor stored for viewed-history backfill. */
const getOldestSeenCreatedAt = async (conversationId: string): Promise<string | null> => {
  const row = await db.getFirstAsync<SeenAnchorRow>(
    'SELECT oldestSeenCreatedAt FROM conversation_sync_state WHERE conversationId = ? LIMIT 1;',
    [conversationId]
  );
  return row?.oldestSeenCreatedAt ?? null;
};

/** Count how many messages older than a given timestamp already exist locally. */
const getLocalOlderMessageCount = async (
  conversationId: string,
  createdAtExclusive: string
): Promise<number> => {
  const row = await db.getFirstAsync<CountRow>(
    'SELECT COUNT(*) AS count FROM messages WHERE conversationId = ? AND createdAt < ?;',
    [conversationId, createdAtExclusive]
  );
  const count = Number(row?.count ?? 0);
  return Number.isFinite(count) ? count : 0;
};

/** Persist the oldest seen-message anchor for a conversation when it moves earlier. */
export const noteSeenMessage = async (
  conversationId: string,
  createdAt: string
): Promise<boolean> => {
  const createdAtMs = Date.parse(createdAt);
  if (!Number.isFinite(createdAtMs)) return false;

  const result = await db.runAsync(
    `INSERT INTO conversation_sync_state (conversationId, oldestSeenCreatedAt, oldestSeenCreatedAtMs, updatedAt)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(conversationId) DO UPDATE SET
       oldestSeenCreatedAt = excluded.oldestSeenCreatedAt,
       oldestSeenCreatedAtMs = excluded.oldestSeenCreatedAtMs,
       updatedAt = excluded.updatedAt
     WHERE conversation_sync_state.oldestSeenCreatedAtMs IS NULL
        OR excluded.oldestSeenCreatedAtMs < conversation_sync_state.oldestSeenCreatedAtMs;`,
    [conversationId, createdAt, createdAtMs, new Date().toISOString()]
  );

  return (result?.changes ?? 0) > 0;
};

/** Fetch conversation messages page by page while honoring cursor and safety limits. */
const listConversationMessagesPaginated = async (
  conversationId: string,
  extraQueries: any[]
): Promise<any[]> => {
  const docs: any[] = [];
  const seenCursors = new Set<string>();
  let cursorAfter: string | null = null;
  let pageCount = 0;

  while (pageCount < MAX_SYNC_PAGES) {
    const queries: any[] = [
      Query.equal('conversationId', conversationId),
      Query.orderDesc('$createdAt'),
      Query.limit(SYNC_PAGE_SIZE),
      ...extraQueries,
    ];

    if (cursorAfter) {
      queries.push(Query.cursorAfter(cursorAfter));
    }

    const page = await databases.listDocuments(
      DATABASE_ID,
      MESSAGES_COLLECTION_ID,
      queries
    );

    if (page.documents.length === 0) break;
    pageCount += 1;
    docs.push(...page.documents);

    if (page.documents.length < SYNC_PAGE_SIZE) break;
    const nextCursor = String(page.documents[page.documents.length - 1]?.$id || '');
    if (!nextCursor || seenCursors.has(nextCursor)) break;
    seenCursors.add(nextCursor);
    cursorAfter = nextCursor;
  }

  if (pageCount >= MAX_SYNC_PAGES) {
    console.warn(
      '[Sync] Reached pagination safety cap; sync may be partial for conversation:',
      conversationId.slice(-5)
    );
  }

  return docs;
};

export const syncMessages = async (conversationId: string): Promise<boolean> => {
  const existing = inFlightByConversation.get(conversationId);
  if (existing) return existing;

  const task = enqueue(async () => {
    debugLog('[Sync] Starting sync for conversation:', conversationId.slice(-5));
    const fileInfoCache = new Map<string, StorageFileInfo>();
    const conversationBounds = await getConversationBounds(conversationId);
    const oldestSeenCreatedAt = await getOldestSeenCreatedAt(conversationId);
    const viewedStartCreatedAt = oldestSeenCreatedAt ?? conversationBounds.oldestCreatedAt;

    const docsById = new Map<string, any>();
    const addDocs = (docs: any[]) => {
      for (const doc of docs) {
        docsById.set(String(doc.$id), doc);
      }
    };

    if (conversationBounds.newestCreatedAt) {
      const newerDocs = await listConversationMessagesPaginated(
        conversationId,
        [Query.greaterThanEqual('$createdAt', conversationBounds.newestCreatedAt)]
      );
      addDocs(newerDocs);
    } else if (viewedStartCreatedAt) {
      const viewedDocs = await listConversationMessagesPaginated(
        conversationId,
        [Query.greaterThanEqual('$createdAt', viewedStartCreatedAt)]
      );
      addDocs(viewedDocs);
    } else {
      const latestResponse = await databases.listDocuments(
        DATABASE_ID,
        MESSAGES_COLLECTION_ID,
        [
          Query.equal('conversationId', conversationId),
          Query.orderDesc('$createdAt'),
          Query.limit(INITIAL_SYNC_LIMIT),
        ]
      );
      addDocs(latestResponse.documents);
    }

    const localOldestCreatedAtMs = conversationBounds.oldestCreatedAt
      ? Date.parse(conversationBounds.oldestCreatedAt)
      : NaN;
    const viewedStartCreatedAtMs = viewedStartCreatedAt
      ? Date.parse(viewedStartCreatedAt)
      : NaN;
    const hasValidBackfillBounds =
      Number.isFinite(localOldestCreatedAtMs) &&
      Number.isFinite(viewedStartCreatedAtMs);

    if (
      viewedStartCreatedAt &&
      conversationBounds.oldestCreatedAt &&
      !hasValidBackfillBounds
    ) {
      console.warn(
        '[Sync] Skipping viewed backfill due to invalid createdAt bounds:',
        conversationBounds.oldestCreatedAt,
        viewedStartCreatedAt
      );
    }

    if (
      viewedStartCreatedAt &&
      conversationBounds.oldestCreatedAt &&
      hasValidBackfillBounds &&
      localOldestCreatedAtMs > viewedStartCreatedAtMs
    ) {
      const viewedBackfillDocs = await listConversationMessagesPaginated(
        conversationId,
        [
          Query.greaterThanEqual('$createdAt', viewedStartCreatedAt),
          Query.lessThan('$createdAt', conversationBounds.oldestCreatedAt),
        ]
      );
      addDocs(viewedBackfillDocs);
    }

    if (oldestSeenCreatedAt) {
      const localOlderCount = await getLocalOlderMessageCount(
        conversationId,
        oldestSeenCreatedAt
      );
      const remainingOlderCount = Math.max(
        0,
        EXTRA_OLDER_MESSAGES_LIMIT - localOlderCount
      );
      if (remainingOlderCount > 0) {
        const olderResponse = await databases.listDocuments(
          DATABASE_ID,
          MESSAGES_COLLECTION_ID,
          [
            Query.equal('conversationId', conversationId),
            Query.orderDesc('$createdAt'),
            Query.lessThan('$createdAt', oldestSeenCreatedAt),
            Query.limit(remainingOlderCount),
          ]
        );
        addDocs(olderResponse.documents);
      }
    }

    const docsToSync = Array.from(docsById.values());
    debugLog(
      '[Sync] Fetched',
      docsToSync.length,
      'messages from server (anchor:',
      viewedStartCreatedAt ?? 'latest-only',
      ')'
    );

    const messagesToUpsert: Array<{
      docId: string;
      conversationId: string;
      senderId: string;
      effectiveType: MessageType;
      body: string | null;
      pollOptionsJson: string | null;
      pollVoteCountsJson: string | null;
      pollTotalVotes: number;
      pollResultsVisibility: string | null;
      pollAllowUnvote: number;
      pollClosesAt: string | null;
      createdAt: string;
      createdAtMs: number;
      hasAttachment: boolean;
    }> = [];

    const attachmentsToSync: Array<{
      docId: string;
      bucketId: string;
      fileId: string;
      effectiveType: MessageType;
      mimeType: string | null;
      fileName: string | null;
      fileSize: number | null;
    }> = [];

    for (const doc of docsToSync) {
      const createdAt = doc.$createdAt as string;
      const createdAtMs = Date.parse(createdAt);

      const rawType = (doc.type as string | undefined) ?? undefined;
      const normalizedType = (rawType || 'text').toLowerCase() as MessageType;
      const type: MessageType =
        normalizedType === 'image' ||
        normalizedType === 'video' ||
        normalizedType === 'audio' ||
        normalizedType === 'file' ||
        normalizedType === 'post_share' ||
        normalizedType === 'poll' ||
        normalizedType === 'text'
          ? normalizedType
          : 'text';

      const legacyAttachments = (doc.attachments as string[] | undefined) || [];
      const bucketId = (doc.bucketId as string | undefined) || CHAT_BUCKET_ID;
      const fileId = (doc.fileId as string | undefined) || legacyAttachments[0];
      let mimeType = (doc.mimeType as string | undefined) || null;
      let fileName = (doc.fileName as string | undefined) || null;
      let fileSize = (doc.fileSize as number | undefined) ?? null;

      if (fileId && (!mimeType || !fileName || fileSize == null)) {
        const cached = fileInfoCache.get(fileId);
        let info: StorageFileInfo | undefined = cached;
        if (!info) {
          try {
            const f = (await storage.getFile(bucketId, fileId)) as any;
            info = {
              mimeType: f?.mimeType,
              name: f?.name,
              sizeOriginal: f?.sizeOriginal,
            };
            fileInfoCache.set(fileId, info);
          } catch {
          }
        }

        mimeType = mimeType || info?.mimeType || null;
        fileName = fileName || info?.name || null;
        fileSize = fileSize ?? info?.sizeOriginal ?? null;
      }

      const effectiveType: MessageType =
        type !== 'text'
          ? type
          : fileId
            ? inferTypeFromMime(mimeType)
            : 'text';

      const hasAttachment =
        Boolean(fileId) &&
        (effectiveType === 'image' ||
          effectiveType === 'video' ||
          effectiveType === 'audio' ||
          effectiveType === 'file');

      const pollOptions: string[] =
        effectiveType === 'poll' && Array.isArray(doc.pollOptions)
          ? (doc.pollOptions as unknown[])
              .map((entry) => String(entry ?? '').trim())
              .filter(Boolean)
          : [];
      const pollResultsVisibility =
        effectiveType === 'poll'
          ? (() => {
              const raw = String(doc.pollResultsVisibility || 'after_vote').trim().toLowerCase();
              return raw === 'always' || raw === 'after_close' || raw === 'after_vote' ? raw : 'after_vote';
            })()
          : null;
      const pollAllowUnvote =
        effectiveType === 'poll'
          ? (() => {
              const v = (doc as any).pollAllowUnvote;
              if (v === false || v === 0 || v === '0') return 0;
              if (typeof v === 'string' && v.trim().toLowerCase() === 'false') return 0;
              return 1;
            })()
          : 1;
      const pollClosesAt =
        effectiveType === 'poll'
          ? typeof doc.pollClosesAt === 'string'
            ? doc.pollClosesAt
            : doc.pollClosesAt instanceof Date
              ? doc.pollClosesAt.toISOString()
              : null
          : null;
      const pollClosed =
        effectiveType === 'poll'
          ? (() => {
              const closeTimeMs = toDateTimeMillis(doc.pollClosesAt);
              return closeTimeMs !== null && closeTimeMs <= Date.now();
            })()
          : false;
      const pollResultsPubliclyVisible =
        effectiveType === 'poll' &&
        (pollResultsVisibility === 'always' || (pollResultsVisibility === 'after_close' && pollClosed));
      const pollVoteCounts: number[] =
        effectiveType === 'poll' && Array.isArray(doc.pollVoteCounts)
          ? (doc.pollVoteCounts as unknown[]).map((entry) => toSafeInteger(entry, 0))
          : [];
      const pollVoteCountsNormalized =
        effectiveType === 'poll'
          ? pollOptions.map((_option: string, idx: number) =>
              pollResultsPubliclyVisible ? toSafeInteger(pollVoteCounts[idx], 0) : 0
            )
          : [];
      const pollTotalVotes =
        effectiveType === 'poll'
          ? pollResultsPubliclyVisible
            ? toSafeInteger(
                typeof doc.pollTotalVotes === 'number' ? doc.pollTotalVotes : NaN,
                pollVoteCountsNormalized.reduce((sum: number, count: number) => sum + count, 0)
              )
            : 0
          : 0;

      messagesToUpsert.push({
        docId: doc.$id,
        conversationId: doc.conversationId,
        senderId: doc.senderId,
        effectiveType,
        body: doc.body ?? null,
        pollOptionsJson: effectiveType === 'poll' ? JSON.stringify(pollOptions) : null,
        pollVoteCountsJson: effectiveType === 'poll' ? JSON.stringify(pollVoteCountsNormalized) : null,
        pollTotalVotes,
        pollResultsVisibility,
        pollAllowUnvote,
        pollClosesAt,
        createdAt,
        createdAtMs,
        hasAttachment,
      });

      if (hasAttachment && fileId) {
        attachmentsToSync.push({
          docId: doc.$id,
          bucketId,
          fileId,
          effectiveType,
          mimeType,
          fileName,
          fileSize,
        });
      }
    }

    await db.withTransactionAsync(async (tx) => {
      for (const message of messagesToUpsert) {
        await tx.runAsync(
          `INSERT INTO messages (
             id,
             conversationId,
             senderId,
             type,
             body,
             pollOptionsJson,
             pollVoteCountsJson,
             pollTotalVotes,
             pollResultsVisibility,
             pollAllowUnvote,
             pollClosesAt,
             createdAt,
             createdAtMs,
             hasAttachments
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET 
             type = excluded.type,
             body = excluded.body,
             pollOptionsJson = excluded.pollOptionsJson,
             pollVoteCountsJson = excluded.pollVoteCountsJson,
             pollTotalVotes = excluded.pollTotalVotes,
             pollResultsVisibility = excluded.pollResultsVisibility,
             pollAllowUnvote = excluded.pollAllowUnvote,
             pollClosesAt = excluded.pollClosesAt,
             hasAttachments = excluded.hasAttachments;`,
          [
            message.docId,
            message.conversationId,
            message.senderId,
            message.effectiveType,
            message.body,
            message.pollOptionsJson,
            message.pollVoteCountsJson,
            message.pollTotalVotes,
            message.pollResultsVisibility,
            message.pollAllowUnvote,
            message.pollClosesAt,
            message.createdAt,
            message.createdAtMs,
            message.hasAttachment ? 1 : 0,
          ]
        );
      }
    });

    for (const att of attachmentsToSync) {
      await db.runAsync(
        'DELETE FROM attachments WHERE messageId = ? AND id != ?;',
        [att.docId, att.docId]
      );

      const existing = await db.getFirstAsync<{ id: string; localPath: string | null; downloadStatus: string | null }>(
        'SELECT id, localPath, downloadStatus FROM attachments WHERE id = ?;',
        [att.docId]
      );

      if (existing) {
        await db.runAsync(
          `UPDATE attachments SET 
             bucketId = ?, fileId = ?, fileType = ?, mimeType = ?, fileName = ?, fileSize = ?
           WHERE id = ?;`,
          [att.bucketId, att.fileId, att.effectiveType, att.mimeType, att.fileName, att.fileSize, att.docId]
        );
        debugLog(
          '[Sync] Updated existing attachment, preserved:',
          att.docId.slice(-5),
          existing.downloadStatus,
          existing.localPath?.slice(-20)
        );
      } else {
        await db.runAsync(
          `INSERT INTO attachments (id, messageId, bucketId, fileId, fileType, mimeType, fileName, fileSize, downloadStatus, localPath) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL);`,
          [att.docId, att.docId, att.bucketId, att.fileId, att.effectiveType, att.mimeType, att.fileName, att.fileSize]
        );
        debugLog('[Sync] Inserted new attachment:', att.docId.slice(-5));
      }
    }

    debugLog('[Sync] Sync completed for conversation:', conversationId.slice(-5));
    return true;
  }).finally(() => {
    inFlightByConversation.delete(conversationId);
  });

  inFlightByConversation.set(conversationId, task);
  return task;
};
