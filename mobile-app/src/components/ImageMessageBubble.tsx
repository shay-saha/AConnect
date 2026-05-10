import React, { useEffect, useMemo, useState, memo, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Dimensions, Platform } from 'react-native';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import { storage, CHAT_BUCKET_ID } from '../lib/appwrite';
import { ensureMedia, shouldAutoDownload } from '../../services/media';
import { normalizeLocalPathToUri } from './utils/imageMessageHelpers';

const IMAGE_CACHE_POLICY = 'disk';

const SCREEN_WIDTH = Dimensions.get('window').width;
const MAX_IMAGE_WIDTH = Math.min(340, SCREEN_WIDTH * 0.85);
const MAX_IMAGE_HEIGHT = 320;

export type ChatAttachment = {
  id: string;
  bucketId?: string | null;
  fileId?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  localPath?: string | null;
  downloadStatus?: string | null;
};

type Props = {
  isOwn: boolean;
  timestamp: string;
  attachment: ChatAttachment;
  isVisible: boolean;
  onDownloaded?: () => void;
  isUploading?: boolean;
};

/** Render a chat image bubble that prefers local media and falls back to remote URLs. */
function ImageMessageBubble({
  isOwn,
  timestamp,
  attachment,
  isVisible,
  onDownloaded,
  isUploading,
}: Props) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const manualDownloadRef = useRef(false);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [renderableLocalUri, setRenderableLocalUri] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [imageLoading, setImageLoading] = useState(true);
  const [localLoadError, setLocalLoadError] = useState(false);
  const [loadedWidth, setLoadedWidth] = useState<number | null>(null);
  const [loadedHeight, setLoadedHeight] = useState<number | null>(null);
  const dimsSetRef = useRef(false);
  const verifiedRef = useRef(false);
  const lastAttachmentId = useRef(attachment.id);
  const activeUriRef = useRef<string | null>(null);

  /** Verify local media on disk and reset cached state when the attachment changes. */
  useEffect(() => {
    let cancelled = false;
    
    console.log('[Image] useEffect start:', {
      id: attachment.id?.slice(-5),
      localPath: attachment.localPath,
      downloadStatus: attachment.downloadStatus,
      verified: verifiedRef.current,
      hasLocalUri: !!localUri,
    });
    
    if (localUri && verifiedRef.current) {
      console.log('[Image] Already have localUri and verified, skipping');
      setChecking(false);
      return;
    }
    
    if (lastAttachmentId.current !== attachment.id) {
      lastAttachmentId.current = attachment.id;
      verifiedRef.current = false;
      setLocalUri(null);
    }

    if (verifiedRef.current) {
      console.log('[Image] Already verified, skipping:', attachment.id?.slice(-5));
      setChecking(false);
      return;
    }

    const verifyFile = async () => {
      setChecking(true);

      if (isUploading && attachment.localPath) {
        if (!cancelled) {
          setLocalUri(attachment.localPath);
          verifiedRef.current = true;
          setChecking(false);
        }
        return;
      }

      const { checkMediaExists } = await import('../../services/media');
      const existingUri = await checkMediaExists({
        id: attachment.id,
        fileId: attachment.fileId,
        fileName: attachment.fileName,
        fileSize: attachment.fileSize,
        localPath: attachment.localPath,
        downloadStatus: attachment.downloadStatus,
      });
      
      if (cancelled) return;
      
      if (existingUri) {
        console.log('[Image] File found:', attachment.id?.slice(-5), existingUri.slice(-30));
        setLocalUri(existingUri);
        verifiedRef.current = true;
        setChecking(false);
        return;
      }

      console.log('[Image] File not found, will need download:', attachment.id?.slice(-5));
      if (!cancelled) {
        setChecking(false);
      }
    };
    
    verifyFile();
    
    return () => {
      cancelled = true;
    };
  }, [attachment.id, attachment.fileId, attachment.localPath, attachment.fileName, attachment.fileSize, isUploading, attachment.downloadStatus]);

  /** Build the remote preview URL for the attachment when a file ID exists. */
  const remoteUri = useMemo(() => {
    if (!attachment.fileId) return null;
    try {
      const bucketId = attachment.bucketId || CHAT_BUCKET_ID;
      return storage.getFileViewURL(bucketId, attachment.fileId).toString();
    } catch {
      return null;
    }
  }, [attachment.bucketId, attachment.fileId]);

  /** Download the image and surface failures only for user-initiated downloads. */
  const doDownload = async (manual = false) => {
    if (downloading) return;
    manualDownloadRef.current = manual;
    setDownloading(true);
    setDownloadError(null);
    try {
      const uri = await ensureMedia({
        id: attachment.id,
        bucketId: attachment.bucketId,
        fileId: attachment.fileId,
        fileName: attachment.fileName,
        fileSize: attachment.fileSize,
        mimeType: attachment.mimeType,
        localPath: attachment.localPath,
        downloadStatus: attachment.downloadStatus,
      });
      verifiedRef.current = true;
      setLocalUri(uri);
      setDownloading(false);
      if (onDownloaded) {
        setTimeout(() => onDownloaded(), 100);
      }
    } catch (e: any) {
      if (manualDownloadRef.current) {
        setDownloadError(e?.message || 'Download failed');
      }
      setDownloading(false);
    }
  };

  /** Reset transient render state whenever the normalized local URI changes. */
  useEffect(() => {
    setLocalLoadError(false);
    setImageLoading(true);
  }, [renderableLocalUri]);

  /** Normalize local image URIs and prefer content URIs on Android when possible. */
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (!localUri) {
        setRenderableLocalUri(null);
        return;
      }

      const normalized = normalizeLocalPathToUri(localUri);

      if (Platform.OS === 'android' && normalized.startsWith('file://')) {
        try {
          const contentUri = await FileSystem.getContentUriAsync(normalized);
          if (!cancelled) setRenderableLocalUri(contentUri);
          return;
        } catch {
        }
      }

      if (!cancelled) setRenderableLocalUri(normalized);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [localUri]);

  /** Handle image load failures and fall back from local to remote rendering when needed. */
  const handleImageError = useCallback((error: any) => {
    const active = activeUriRef.current;
    const eventUrl = error?.source?.url || error?.source?.uri;

    if (eventUrl && active && eventUrl !== active) {
      console.log('[Image] Ignoring stale onError:', {
        id: attachment.id?.slice(-5),
        active: active.slice(-30),
        eventUrl: eventUrl.slice(-30),
      });
      return;
    }

    console.log('[Image] Load error:', { 
      id: attachment.id?.slice(-5),
      localUri: renderableLocalUri?.slice(-30), 
      remoteUri: remoteUri?.slice(0, 50),
      error: error?.error || error,
    });

    if (active && renderableLocalUri && active === renderableLocalUri) {
      setLocalLoadError(true);
    }

    setImageLoading(false);
  }, [renderableLocalUri, remoteUri, attachment.id]);

  /** Capture image load success and record dimensions for layout sizing. */
  const handleImageLoad = useCallback((event: any) => {
    const active = activeUriRef.current;
    const eventUrl = event?.source?.url || event?.source?.uri;

    if (eventUrl && active && eventUrl !== active) {
      console.log('[Image] Ignoring stale onLoad:', {
        id: attachment.id?.slice(-5),
        active: active.slice(-30),
        eventUrl: eventUrl.slice(-30),
      });
      return;
    }

    console.log('[Image] Loaded successfully:', attachment.id?.slice(-5), 'event:', JSON.stringify(event));
    setImageLoading(false);
    
    const source = event?.source || {};
    const width = source.width || source.naturalWidth;
    const height = source.height || source.naturalHeight;
    if (width && height && width > 0 && height > 0) {
      console.log('[Image] Dimensions:', { width, height });
      if (!dimsSetRef.current) {
        dimsSetRef.current = true;
        setLoadedWidth(width);
        setLoadedHeight(height);
      }
    } else {
      console.log('[Image] No dimensions in event, using default');
    }
  }, [attachment.id]);

  /** Choose the best image URI, preferring healthy local media before remote fallback. */
  const displayUri = useMemo(() => {
    const shouldPreferLocal =
      attachment.downloadStatus === 'completed' && !!attachment.localPath && !isUploading;

    if (shouldPreferLocal && checking && !renderableLocalUri) {
      console.log('[Image] Waiting for local verification, skipping remote:', attachment.id?.slice(-5));
      return null;
    }

    if (renderableLocalUri && !localLoadError) {
      console.log('[Image] Using local URI:', attachment.id?.slice(-5), renderableLocalUri.slice(-30));
      return renderableLocalUri;
    }
    if (remoteUri) {
      console.log('[Image] Using remote URI:', attachment.id?.slice(-5));
      return remoteUri;
    }
    console.log('[Image] No URI available:', attachment.id?.slice(-5));
    return null;
  }, [
    attachment.downloadStatus,
    attachment.localPath,
    checking,
    isUploading,
    localLoadError,
    renderableLocalUri,
    remoteUri,
    attachment.id,
  ]);

  useEffect(() => {
    activeUriRef.current = displayUri;
  }, [displayUri]);

  /** Reset measured image dimensions whenever the displayed image source changes. */
  useEffect(() => {
    dimsSetRef.current = false;
    setLoadedWidth(null);
    setLoadedHeight(null);
  }, [displayUri]);

  /** Auto-download visible images when the current settings allow it. */
  useEffect(() => {
    if (!isVisible) return;
    if (isUploading) return;
    if (checking) return;
    if (localUri) return;

    let cancelled = false;
    const run = async () => {
      const ok = await shouldAutoDownload({
        fileType: 'image',
        mimeType: attachment.mimeType,
        fileSize: attachment.fileSize,
      });
      if (cancelled) return;
      if (!ok) return;
      await doDownload();
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [isVisible, isUploading, checking, localUri, attachment.mimeType, attachment.fileSize]);

  /** Derive rendered image dimensions from measured metadata with safe defaults. */
  const imageDimensions = useMemo(() => {
    if (loadedWidth && loadedHeight && loadedWidth > 0 && loadedHeight > 0) {
      const aspectRatio = loadedWidth / loadedHeight;
      let width = MAX_IMAGE_WIDTH;
      let height = width / aspectRatio;
      
      if (height > MAX_IMAGE_HEIGHT) {
        height = MAX_IMAGE_HEIGHT;
        width = height * aspectRatio;
      }
      
      return { width, height };
    }
    return { width: MAX_IMAGE_WIDTH, height: MAX_IMAGE_WIDTH * 0.75 };
  }, [loadedWidth, loadedHeight]);

  const imageSource = useMemo(() => {
    if (!displayUri) return null;
    return { uri: displayUri };
  }, [displayUri]);

  const isLocalDisplayUri = useMemo(() => {
    if (!displayUri) return false;
    return displayUri.startsWith('file://') || displayUri.startsWith('content://');
  }, [displayUri]);

  return (
    <View>
      <View 
        className="overflow-hidden rounded-xl bg-slate-800" 
        style={{ 
          width: imageDimensions.width, 
          height: imageDimensions.height,
          minHeight: 80,
        }}
      >
        {imageSource ? (
          <>
            <Image
              recyclingKey={`${attachment.id}:${displayUri ?? ''}`}
              source={imageSource}
              style={{ width: '100%', height: '100%' }}
              contentFit="cover"
              cachePolicy={isLocalDisplayUri ? 'none' : IMAGE_CACHE_POLICY}
              transition={0}
              onError={handleImageError}
              onLoad={handleImageLoad}
            />
            {imageLoading && (
              <View className="absolute inset-0 items-center justify-center bg-slate-800">
                <ActivityIndicator color="#5eb3f8" />
              </View>
            )}
          </>
        ) : (
          <View className="flex-1 items-center justify-center">
            {checking ? (
              <ActivityIndicator color="#5eb3f8" />
            ) : (
              <Text className="text-slate-300 text-sm">Image unavailable</Text>
            )}
          </View>
        )}

        {isUploading ? (
          <View
            className="absolute inset-0 items-center justify-center"
            style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
          >
            <ActivityIndicator color="#fff" />
          </View>
        ) : null}

        {!isUploading && !localUri && !checking && (
          <View className="absolute bottom-2 right-2">
            <TouchableOpacity
              onPress={() => doDownload(true)}
              disabled={downloading || !attachment.fileId}
              className="bg-black/70 px-3 py-2 rounded-full"
            >
              {downloading ? (
                <ActivityIndicator size="small" color="#5eb3f8" />
              ) : (
                <Text className="text-white text-xs">Download</Text>
              )}
            </TouchableOpacity>
          </View>
        )}
      </View>

      {downloadError ? (
        <Text className="text-red-400 text-xs mt-1">{downloadError}</Text>
      ) : null}

      <Text className="text-slate-500 text-xs mt-1 text-right">{timestamp}</Text>
    </View>
  );
}

/** Memoize the image bubble so list updates only re-render when attachment inputs change. */
export default memo(ImageMessageBubble, (prevProps, nextProps) => {
  return (
    prevProps.isOwn === nextProps.isOwn &&
    prevProps.timestamp === nextProps.timestamp &&
    prevProps.isVisible === nextProps.isVisible &&
    prevProps.isUploading === nextProps.isUploading &&
    prevProps.attachment.id === nextProps.attachment.id &&
    prevProps.attachment.fileId === nextProps.attachment.fileId &&
    prevProps.attachment.bucketId === nextProps.attachment.bucketId &&
    prevProps.attachment.fileName === nextProps.attachment.fileName &&
    prevProps.attachment.fileSize === nextProps.attachment.fileSize &&
    prevProps.attachment.downloadStatus === nextProps.attachment.downloadStatus &&
    prevProps.attachment.localPath === nextProps.attachment.localPath
  );
});
