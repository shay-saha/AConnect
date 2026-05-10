import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../lib/db';
import { syncMessages } from '../services/sync';

const isDebugEnabled = process.env.NODE_ENV === 'development';

/** Log hook diagnostics only in development builds. */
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

/** Normalize supported date-like values into epoch milliseconds. */
const toDateTimeMillis = (value: unknown): number | null => {
  if (value instanceof Date) {
    const timestamp = value.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const timestamp = new Date(normalized).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

/** Constrain poll results visibility to the supported local message values. */
const normalizePollResultsVisibility = (value: unknown): LocalMessage['pollResultsVisibility'] => {
  const normalized = String(value || 'after_vote').trim().toLowerCase();
  return normalized === 'always' || normalized === 'after_close' || normalized === 'after_vote'
    ? (normalized as LocalMessage['pollResultsVisibility'])
    : 'after_vote';
};

type DbMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  type: string | null;
  body: string | null;
  pollOptionsJson?: string | null;
  pollVoteCountsJson?: string | null;
  pollTotalVotes?: number | null;
  pollResultsVisibility?: string | null;
  pollAllowUnvote?: number | null;
  pollClosesAt?: string | null;
  createdAt: string;
  createdAtMs: number;
  hasAttachments: number;
};

type DbAttachment = {
  id: string;
  messageId: string;
  bucketId: string;
  fileId: string;
  fileType: string | null;
  mimeType: string | null;
  fileName: string | null;
  fileSize: number | null;
  localPath: string | null;
  downloadStatus: string | null;
};

export type LocalMessage = {
  $id: string;
  $createdAt: string;
  conversationId: string;
  senderId: string;
  type: 'text' | 'image' | 'video' | 'audio' | 'file' | 'post_share' | 'poll';
  body: string;
  createdAtMs: number;
  hasAttachments: boolean;
  attachment: DbAttachment | null;
  pollOptions?: string[] | null;
  pollVoteCounts?: number[] | null;
  pollTotalVotes?: number | null;
  pollResultsVisibility?: 'after_vote' | 'always' | 'after_close' | null;
  pollAllowUnvote?: boolean | null;
  pollClosesAt?: string | null;
  bucketId?: string;
  fileId?: string;
  mimeType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  localPath?: string | null;
  downloadStatus?: string | null;
};

/** Load local chat messages and attachments for a conversation, then expose refresh helpers. */
export const useLocalChat = (conversationId: string) => {
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const messagesRef = useRef<LocalMessage[]>([]);

  /** Parse a JSON string into an array while swallowing malformed payloads. */
  const safeJsonArray = useCallback((raw: unknown): unknown[] => {
    if (typeof raw !== 'string') return [];
    const text = raw.trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, []);

  /** Load cached messages and attachments from SQLite into local hook state. */
  const loadFromDb = useCallback(async (showLoading = false) => {
    debugLog('[useLocalChat] loadFromDb called, showLoading:', showLoading);
    if (showLoading) {
      setLoading(true);
    }

    const rows = await db.getAllAsync<DbMessage>(
      'SELECT * FROM messages WHERE conversationId = ? ORDER BY createdAtMs ASC;',
      [conversationId]
    );

    const messageIds = rows.map((row) => row.id);
    let attachments: DbAttachment[] = [];

    if (messageIds.length > 0) {
      const placeholders = messageIds.map(() => '?').join(',');
      attachments = await db.getAllAsync<DbAttachment>(
        `SELECT * FROM attachments WHERE messageId IN (${placeholders});`,
        messageIds
      );
      
      if (attachments.length > 0) {
        debugLog('[useLocalChat] Raw attachments from DB:', 
          attachments.map((a) => ({
            id: a.id.slice(-5),
            status: a.downloadStatus,
            path: a.localPath,
          }))
        );
      }
    }

    const attachmentMap = new Map<string, DbAttachment[]>();
    for (const attachment of attachments) {
      const list = attachmentMap.get(attachment.messageId) ?? [];
      list.push(attachment);
      attachmentMap.set(attachment.messageId, list);
    }

    const mapped = rows.map((row) => ({
      $id: row.id,
      $createdAt: row.createdAt,
      conversationId: row.conversationId,
      senderId: row.senderId,
      type:
        row.type === 'image' ||
        row.type === 'video' ||
        row.type === 'audio' ||
        row.type === 'file' ||
        row.type === 'post_share' ||
        row.type === 'poll'
          ? (row.type as LocalMessage['type'])
          : 'text',
      body: row.body ?? '',
      pollOptions:
        row.type === 'poll'
          ? safeJsonArray(row.pollOptionsJson).map((v) => String(v ?? '').trim()).filter(Boolean)
          : null,
      pollVoteCounts:
        row.type === 'poll'
          ? safeJsonArray(row.pollVoteCountsJson).map((v) => {
              const n = typeof v === 'number' ? v : Number(v);
              return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
            })
          : null,
      pollTotalVotes:
        row.type === 'poll'
          ? (() => {
              const n = typeof row.pollTotalVotes === 'number' ? row.pollTotalVotes : Number(row.pollTotalVotes ?? NaN);
              return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
            })()
          : null,
      pollResultsVisibility:
        row.type === 'poll'
          ? (row.pollResultsVisibility === 'always' ||
            row.pollResultsVisibility === 'after_close' ||
            row.pollResultsVisibility === 'after_vote'
              ? (row.pollResultsVisibility as LocalMessage['pollResultsVisibility'])
              : 'after_vote')
          : null,
      pollAllowUnvote: row.type === 'poll' ? (row.pollAllowUnvote ?? 1) !== 0 : null,
      pollClosesAt: row.type === 'poll' ? row.pollClosesAt ?? null : null,
      createdAtMs: row.createdAtMs,
      hasAttachments: row.hasAttachments === 1,
      attachment: (attachmentMap.get(row.id) ?? [])[0] ?? null,
      bucketId: (attachmentMap.get(row.id) ?? [])[0]?.bucketId,
      fileId: (attachmentMap.get(row.id) ?? [])[0]?.fileId,
      mimeType: (attachmentMap.get(row.id) ?? [])[0]?.mimeType ?? null,
      fileName: (attachmentMap.get(row.id) ?? [])[0]?.fileName ?? null,
      fileSize: (attachmentMap.get(row.id) ?? [])[0]?.fileSize ?? null,
      localPath: (attachmentMap.get(row.id) ?? [])[0]?.localPath ?? null,
      downloadStatus: (attachmentMap.get(row.id) ?? [])[0]?.downloadStatus ?? null,
    }));

    const mediaMessages = mapped.filter((m) => m.attachment);
    if (mediaMessages.length > 0) {
      debugLog('[useLocalChat] Media messages loaded from DB:', 
        mediaMessages.map((m) => ({
          id: m.$id.slice(-5),
          type: m.type,
          downloadStatus: m.downloadStatus,
          localPath: m.localPath,
        }))
      );
    }

    setMessages(mapped);

    if (showLoading) {
      setLoading(false);
    }
  }, [conversationId, safeJsonArray]);

  /** Keep a ref to the latest messages so realtime handlers avoid stale closures. */
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  /** Merge realtime poll updates into both local state and the cached SQLite row. */
  const applyRealtimePollMessageUpdate = useCallback(
    async (payload: Record<string, unknown>): Promise<LocalMessage | null> => {
      const messageId = String(payload?.$id || '').trim();
      const payloadConversationId = String(payload?.conversationId || '').trim();
      const payloadType = String(payload?.type || '').trim().toLowerCase();

      if (!messageId || payloadConversationId !== conversationId || payloadType !== 'poll') {
        return null;
      }

      const existingMessage = messagesRef.current.find((message) => message.$id === messageId);
      if (!existingMessage) {
        return null;
      }

      const pollOptions = Array.isArray(payload?.pollOptions)
        ? payload.pollOptions.map((entry) => String(entry ?? '').trim()).filter(Boolean)
        : [];
      const pollResultsVisibility = normalizePollResultsVisibility(payload?.pollResultsVisibility);
      const pollAllowUnvote =
        payload?.pollAllowUnvote === false ||
        payload?.pollAllowUnvote === 0 ||
        payload?.pollAllowUnvote === '0' ||
        (typeof payload?.pollAllowUnvote === 'string' && payload.pollAllowUnvote.trim().toLowerCase() === 'false')
          ? false
          : true;
      const pollClosesAt =
        typeof payload?.pollClosesAt === 'string'
          ? payload.pollClosesAt
          : payload?.pollClosesAt instanceof Date
            ? payload.pollClosesAt.toISOString()
            : null;
      const pollClosed = (() => {
        const closeTimeMs = toDateTimeMillis(pollClosesAt);
        return closeTimeMs !== null && closeTimeMs <= Date.now();
      })();
      const pollResultsPubliclyVisible =
        pollResultsVisibility === 'always' || (pollResultsVisibility === 'after_close' && pollClosed);
      const rawVoteCounts = Array.isArray(payload?.pollVoteCounts)
        ? payload.pollVoteCounts.map((entry) => toSafeInteger(entry, 0))
        : [];
      const pollVoteCounts = pollOptions.map((_option, idx) =>
        pollResultsPubliclyVisible ? toSafeInteger(rawVoteCounts[idx], 0) : 0
      );
      const pollTotalVotes = pollResultsPubliclyVisible
        ? toSafeInteger(payload?.pollTotalVotes, pollVoteCounts.reduce((sum, count) => sum + count, 0))
        : 0;
      const nextMessage: LocalMessage = {
        ...existingMessage,
        senderId: String(payload?.senderId || existingMessage.senderId || '').trim() || existingMessage.senderId,
        type: 'poll',
        body: typeof payload?.body === 'string' ? payload.body : existingMessage.body,
        pollOptions,
        pollVoteCounts,
        pollTotalVotes,
        pollResultsVisibility,
        pollAllowUnvote,
        pollClosesAt,
      };

      const updateResult = await db.runAsync(
        `UPDATE messages
         SET senderId = ?,
             type = ?,
             body = ?,
             pollOptionsJson = ?,
             pollVoteCountsJson = ?,
             pollTotalVotes = ?,
             pollResultsVisibility = ?,
             pollAllowUnvote = ?,
             pollClosesAt = ?
         WHERE id = ? AND conversationId = ?;`,
        [
          nextMessage.senderId,
          nextMessage.type,
          nextMessage.body,
          JSON.stringify(nextMessage.pollOptions || []),
          JSON.stringify(nextMessage.pollVoteCounts || []),
          nextMessage.pollTotalVotes ?? 0,
          nextMessage.pollResultsVisibility ?? 'after_vote',
          nextMessage.pollAllowUnvote === false ? 0 : 1,
          nextMessage.pollClosesAt ?? null,
          messageId,
          conversationId,
        ]
      );

      if (!updateResult?.changes) {
        return null;
      }

      setMessages((prev) =>
        prev.map((message) => (message.$id === messageId ? nextMessage : message))
      );

      return nextMessage;
    },
    [conversationId]
  );

  /** Load cached messages, attempt a sync, and refresh local state afterward. */
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        await loadFromDb(true);
      } catch (err) {
        console.warn('[useLocalChat] Failed to load local messages:', err);
        if (!cancelled) {
          setSyncError('Failed to load local messages.');
          setLoading(false);
        }
        return;
      }

      try {
        await syncMessages(conversationId);
        if (!cancelled) {
          setSyncError(null);
        }
      } catch (err) {
        console.warn('[useLocalChat] Sync failed; showing cached messages:', err);
        if (!cancelled) {
          setSyncError('Sync failed. Showing cached messages.');
        }
      } finally {
        if (!cancelled) {
          try {
            await loadFromDb(false);
          } catch (err) {
            console.warn('[useLocalChat] Failed to refresh local messages after sync:', err);
            setSyncError('Failed to refresh messages.');
          } finally {
            setLoading(false);
          }
        }
      }
    };

    run();

    return () => {
      cancelled = true;
    };
  }, [conversationId, loadFromDb]);

  return useMemo(
    () => ({
      messages,
      loading,
      syncError,
      refresh: loadFromDb,
      applyRealtimePollMessageUpdate,
    }),
    [messages, loading, syncError, loadFromDb, applyRealtimePollMessageUpdate]
  );
};
