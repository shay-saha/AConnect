import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import { storage, CHAT_BUCKET_ID } from '../src/lib/appwrite';
import { db } from '../lib/db';
import { ensureDirExists, getAbsolutePath, getMediaDirectory } from '../utils/fileSystem';
import { getStorageSettings } from '../hooks/useStorageSettings';

type Attachment = {
  id: string;
  bucketId?: string | null;
  fileId?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  localPath?: string | null;
  downloadStatus?: string | null;
};

/** Check whether a file size value is usable when validating media integrity. */
const hasExpectedFileSize = (size?: number | null): size is number =>
  typeof size === 'number' && Number.isFinite(size) && size > 0;

let mediaDirPromise: Promise<string> | null = null;
const ensureMediaInFlight = new Map<string, Promise<string>>();

/** Lazily create the shared media directory once and reuse the same promise. */
const getMediaDirOnce = async (): Promise<string> => {
  if (!mediaDirPromise) {
    mediaDirPromise = ensureDirExists().catch((error) => {
      mediaDirPromise = null;
      throw error;
    });
  }
  return mediaDirPromise;
};

/** Extract a numeric file size from an Expo file info object when available. */
const getFileSize = (fileInfo: unknown): number | null => {
  if (!fileInfo || typeof fileInfo !== 'object') return null;
  const size = (fileInfo as { size?: unknown }).size;
  return typeof size === 'number' ? size : null;
};

/** Normalize local and content URIs into a consistent format for file operations. */
const normalizeUri = (uri?: string | null): string | null => {
  if (!uri) return null;
  if (uri.startsWith('file://') || uri.startsWith('content://')) return uri;
  if (uri.startsWith('file:')) {
    const pathPart = uri.slice('file:'.length);
    return `file://${pathPart}`;
  }
  if (uri.startsWith('/')) return `file://${uri}`;
  return uri;
};

/** Remove the `file://` prefix so two URIs can be compared by filesystem path. */
const toPathKey = (uri: string): string => uri.replace(/^file:\/\//, '');

/** Decide whether a local file looks complete enough to trust as cached media. */
const isLikelyCompleteLocalFile = (
  fileInfo: { exists: boolean; size?: number | null },
  expectedSize?: number | null
): boolean => {
  if (!fileInfo.exists) return false;
  const actualSize = getFileSize(fileInfo);

  if (actualSize !== null && actualSize <= 0) return false;

  if (!hasExpectedFileSize(expectedSize) || actualSize === null) return true;

  return actualSize >= expectedSize;
};

/** Delete a local media file and ignore cleanup failures. */
const purgeLocalFile = async (fileUri: string): Promise<void> => {
  try {
    await FileSystem.deleteAsync(fileUri, { idempotent: true });
  } catch {
  }
};

/** Reset an attachment row so it can be downloaded again later if needed. */
const resetAttachmentToPending = async (attachmentId: string): Promise<void> => {
  try {
    await db.runAsync(
      'UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;',
      ['pending', attachmentId]
    );
  } catch {
  }
};

/** Extract the file extension from a filename when one is present. */
const getExtensionFromName = (name?: string | null): string | null => {
  if (!name) return null;
  const match = name.match(/\.([a-zA-Z0-9]+)$/);
  return match ? match[1] : null;
};

/**
 * Builds the expected file URI for an attachment.
 * This is a synchronous helper that doesn't check if file exists.
 * Always uses canonical naming: {fileId}.{ext}
 */
export const getExpectedFileUri = (attachment: Attachment): string | null => {
  const fileId = attachment.fileId || attachment.id;
  if (!fileId) return null;
  
  const mediaDir = getMediaDirectory();
  const ext = getExtensionFromName(attachment.fileName) || 'bin';
  return `${mediaDir}${fileId}.${ext}`;
};

/** Decide whether an attachment should auto-download under current user settings. */
export const shouldAutoDownload = async (input: {
  fileType?: 'image' | 'video' | 'audio' | 'file' | 'text' | string | null;
  mimeType?: string | null;
  fileSize?: number | null;
}): Promise<boolean> => {
  const settings = await getStorageSettings();

  const type = (input.fileType || '').toLowerCase();

  if (type === 'text' || !type) return false;

  if (type === 'image' && !settings.autoDownloadImages) return false;
  if (type === 'video' && !settings.autoDownloadVideos) return false;

  const size = typeof input.fileSize === 'number' ? input.fileSize : null;
  if (!size || size <= 0) return false;

  const maxBytes = Math.max(1, settings.maxAutoDownloadSizeMB) * 1024 * 1024;
  if (size > maxBytes) return false;

  if (settings.autoDownloadWiFiOnly) {
    try {
      const state = await Network.getNetworkStateAsync();
      if (!state.isConnected) return false;
      if (state.type !== Network.NetworkStateType.WIFI) return false;
    } catch {
      return false;
    }
  }

  return true;
};

/**
 * Check if a media file exists on disk and reconcile DB state.
 * This is a lightweight check that doesn't download - just verifies existence.
 * Returns the local URI if file exists, null otherwise.
 */
export const checkMediaExists = async (attachment: Attachment): Promise<string | null> => {
  const fileId = attachment.fileId || attachment.id;
  const mediaDir = await getMediaDirOnce();

  const ext = getExtensionFromName(attachment.fileName) || 'bin';
  const filename = `${fileId}.${ext}`;
  const relativePath = `chat_media/${filename}`;
  const fileUri = `${mediaDir}${filename}`;

  try {
    const fileInfo = await FileSystem.getInfoAsync(fileUri);
    if (isLikelyCompleteLocalFile(fileInfo, attachment.fileSize)) {
      if (attachment.downloadStatus !== 'completed' || attachment.localPath !== relativePath) {
        await db.runAsync(
          'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
          [relativePath, 'completed', attachment.id]
        );
      }
      return fileUri;
    }

    if (fileInfo.exists) {
      await purgeLocalFile(fileUri);
      await resetAttachmentToPending(attachment.id);
    }
  } catch {
  }

  return null;
};

/** Copy a freshly uploaded local file into the shared media cache when possible. */
export const cacheUploadedMediaFromLocal = async (input: {
  attachmentId: string;
  fileId?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  sourceUri?: string | null;
}): Promise<string | null> => {
  const fileId = input.fileId || input.attachmentId;
  const sourceUri = normalizeUri(input.sourceUri);
  if (!fileId || !sourceUri) return null;

  const mediaDir = await getMediaDirOnce();
  const ext = getExtensionFromName(input.fileName) || 'bin';
  const filename = `${fileId}.${ext}`;
  const relativePath = `chat_media/${filename}`;
  const fileUri = `${mediaDir}${filename}`;

  try {
    const existingInfo = await FileSystem.getInfoAsync(fileUri);
    if (isLikelyCompleteLocalFile(existingInfo, input.fileSize)) {
      await db.runAsync(
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        [relativePath, 'completed', input.attachmentId]
      );
      return fileUri;
    }
    if (existingInfo.exists) {
      await purgeLocalFile(fileUri);
    }
  } catch {
  }

  try {
    if (toPathKey(sourceUri) !== toPathKey(fileUri)) {
      await FileSystem.copyAsync({ from: sourceUri, to: fileUri });
    }

    const copiedInfo = await FileSystem.getInfoAsync(fileUri);
    if (!isLikelyCompleteLocalFile(copiedInfo, input.fileSize)) {
      if (copiedInfo.exists) {
        await purgeLocalFile(fileUri);
      }
      return null;
    }

    await db.runAsync(
      'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
      [relativePath, 'completed', input.attachmentId]
    );
    return fileUri;
  } catch {
    try {
      const copiedInfo = await FileSystem.getInfoAsync(fileUri);
      if (copiedInfo.exists) {
        await purgeLocalFile(fileUri);
      }
    } catch {
    }
    return null;
  }
};

/** Reject a promise if it does not settle within the given timeout window. */
const withTimeout = <T>(promise: Promise<T>, ms: number, errorMsg: string): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(errorMsg)), ms)),
  ]);
};

/** Ensure an attachment is available on disk, downloading and repairing state when needed. */
export const ensureMedia = async (attachment: Attachment): Promise<string> => {
  const fileId = attachment.fileId || attachment.id;
  const bucketId = attachment.bucketId || CHAT_BUCKET_ID;
  const ext = getExtensionFromName(attachment.fileName) || 'bin';
  const inFlightKey = `${bucketId}:${fileId}.${ext}`;

  const existingTask = ensureMediaInFlight.get(inFlightKey);
  if (existingTask) {
    return existingTask;
  }

  const task = (async (): Promise<string> => {
    const mediaDir = await getMediaDirOnce();

    const filename = `${fileId}.${ext}`;
    const relativePath = `chat_media/${filename}`;
    const fileUri = `${mediaDir}${filename}`;
    let downloadedUriForCleanup: string | null = null;

    try {
      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      if (isLikelyCompleteLocalFile(fileInfo, attachment.fileSize)) {
        await db.runAsync(
          'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
          [relativePath, 'completed', attachment.id]
        );
        return fileUri;
      }

      if (fileInfo.exists) {
        await purgeLocalFile(fileUri);
      }
    } catch {
    }

    void db.runAsync('UPDATE attachments SET downloadStatus = ? WHERE id = ?;', [
      'downloading',
      attachment.id,
    ]).catch(() => {
    });

    try {
      const downloadUrl = storage.getFileDownloadURL(bucketId, fileId).toString();

      const downloadResult = await withTimeout(
        FileSystem.downloadAsync(downloadUrl, fileUri),
        60000,
        'Download timed out after 60 seconds'
      );
      
      if (downloadResult.status !== 200) {
        throw new Error(`Download failed with status: ${downloadResult.status}`);
      }

      const downloadUri = normalizeUri(downloadResult.uri);
      downloadedUriForCleanup = downloadUri;
      const probeCandidates = async (): Promise<{
        verifiedUri: string | null;
        verifiedInfo: { exists: boolean; size?: number | null };
      }> => {
        const primaryInfo = await FileSystem.getInfoAsync(fileUri);
        if (isLikelyCompleteLocalFile(primaryInfo, attachment.fileSize)) {
          return { verifiedUri: fileUri, verifiedInfo: primaryInfo };
        }

        let verifiedInfo: { exists: boolean; size?: number | null } = primaryInfo;

        if (downloadUri && toPathKey(downloadUri) !== toPathKey(fileUri)) {
          const alternateInfo = await FileSystem.getInfoAsync(downloadUri);
          if (isLikelyCompleteLocalFile(alternateInfo, attachment.fileSize)) {
            return { verifiedUri: downloadUri, verifiedInfo: alternateInfo };
          }
          if (alternateInfo.exists && !primaryInfo.exists) {
            verifiedInfo = alternateInfo;
          }
        }

        return { verifiedUri: null, verifiedInfo };
      };

      let observedConcreteSize: number | null = null;

      let { verifiedUri, verifiedInfo } = await probeCandidates();
      if (!verifiedUri && verifiedInfo.exists) {
        const sz = getFileSize(verifiedInfo);
        if (sz !== null) observedConcreteSize = sz;
      }
      if (!verifiedUri) {
        await new Promise(resolve => setTimeout(resolve, 200));
        ({ verifiedUri, verifiedInfo } = await probeCandidates());
        if (!verifiedUri && verifiedInfo.exists) {
          const sz = getFileSize(verifiedInfo);
          if (sz !== null) observedConcreteSize = sz;
        }
      }
      if (!verifiedUri) {
        await new Promise(resolve => setTimeout(resolve, 300));
        ({ verifiedUri, verifiedInfo } = await probeCandidates());
      }

      if (
        verifiedUri &&
        observedConcreteSize !== null &&
        hasExpectedFileSize(attachment.fileSize) &&
        observedConcreteSize < attachment.fileSize &&
        getFileSize(verifiedInfo) === null
      ) {
        verifiedUri = null;
      }

      if (!verifiedUri) {
        const actualSize = getFileSize(verifiedInfo);
        if (hasExpectedFileSize(attachment.fileSize)) {
          throw new Error(
            `Downloaded file is incomplete (expected ${attachment.fileSize} bytes, got ${actualSize ?? 'unknown'})`
          );
        }
        throw new Error('Downloaded file is incomplete');
      }

      await db.runAsync(
        'UPDATE attachments SET localPath = ?, downloadStatus = ? WHERE id = ?;',
        [relativePath, 'completed', attachment.id]
      );

      return verifiedUri;
    } catch (e: any) {
      console.warn('[ensureMedia] Error:', e?.message || e);
      try {
        const fileInfo = await FileSystem.getInfoAsync(fileUri);
        if (fileInfo.exists) {
          await purgeLocalFile(fileUri);
        }
        if (
          downloadedUriForCleanup &&
          toPathKey(downloadedUriForCleanup) !== toPathKey(fileUri)
        ) {
          const altInfo = await FileSystem.getInfoAsync(downloadedUriForCleanup);
          if (altInfo.exists) {
            await purgeLocalFile(downloadedUriForCleanup);
          }
        }
      } catch {
      }
      
      await db.runAsync('UPDATE attachments SET downloadStatus = ? WHERE id = ?;', [
        'failed',
        attachment.id,
      ]);
      throw e;
    }
  })();

  ensureMediaInFlight.set(inFlightKey, task);
  try {
    return await task;
  } finally {
    if (ensureMediaInFlight.get(inFlightKey) === task) {
      ensureMediaInFlight.delete(inFlightKey);
    }
  }
};
