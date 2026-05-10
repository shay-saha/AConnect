import React, { useEffect, useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Linking, Animated, Easing } from 'react-native';
import * as Sharing from 'expo-sharing';
import { ensureMedia, shouldAutoDownload } from '../../services/media';
import type { ChatAttachment } from './ImageMessageBubble';

type Props = {
  isOwn: boolean;
  timestamp: string;
  attachment: ChatAttachment;
  label?: string;
  onDownloaded?: () => void;
  isUploading?: boolean;
  isVisible: boolean;
};

/** Format a byte count into a compact human-readable size label. */
const formatBytes = (bytes?: number | null) => {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

/** Render a marquee-style filename when the text is wider than its container. */
function ScrollingText({ text, style, numberOfLines = 1 }: { text: string; style?: any; numberOfLines?: number }) {
  const scrollAnim = useRef(new Animated.Value(0)).current;
  const [textWidth, setTextWidth] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const shouldScroll = textWidth > containerWidth && containerWidth > 0;

  useEffect(() => {
    if (!shouldScroll) {
      scrollAnim.setValue(0);
      return;
    }

    const scrollDistance = textWidth - containerWidth + 20;
    const duration = scrollDistance * 50;

    const animation = Animated.loop(
      Animated.sequence([
        Animated.delay(2000),
        Animated.timing(scrollAnim, {
          toValue: -scrollDistance,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.delay(2000),
        Animated.timing(scrollAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );

    animation.start();
    return () => animation.stop();
  }, [shouldScroll, textWidth, containerWidth, scrollAnim]);

  return (
    <View
      style={{ flex: 1, minWidth: 0 }}
      onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}
    >
      <View style={{ position: 'absolute', opacity: 0, left: -9999, width: 9999, flexDirection: 'row' }}>
        <Text
          style={style}
          onLayout={(e) => setTextWidth(e.nativeEvent.layout.width)}
        >
          {text}
        </Text>
      </View>
      <View style={{ width: containerWidth || '100%', overflow: 'hidden' }}>
        <Animated.Text
          numberOfLines={numberOfLines}
          style={[
            style,
            shouldScroll 
              ? { width: textWidth, transform: [{ translateX: scrollAnim }] } 
              : { width: '100%' },
          ]}
        >
          {text}
        </Animated.Text>
      </View>
    </View>
  );
}

/** Render a generic file bubble with download, open, and share actions. */
export default function FileMessageBubble({ isOwn, timestamp, attachment, label = 'File', onDownloaded, isUploading, isVisible }: Props) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const verifiedRef = useRef(false);
  const lastAttachmentId = useRef(attachment.id);

  /** Verify cached media on disk and reset state when the attachment changes. */
  useEffect(() => {
    let cancelled = false;

    if (lastAttachmentId.current !== attachment.id) {
      lastAttachmentId.current = attachment.id;
      verifiedRef.current = false;
      setLocalUri(null);
    }

    if (verifiedRef.current) {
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
        setLocalUri(existingUri);
        verifiedRef.current = true;
        setChecking(false);
        return;
      }

      if (!cancelled) {
        setChecking(false);
      }
    };
    
    verifyFile();
    
    return () => {
      cancelled = true;
    };
  }, [attachment.id, attachment.fileId, attachment.localPath, attachment.fileName, attachment.fileSize, isUploading, attachment.downloadStatus]);

  /** Download the attachment and update local state once it is available. */
  const doDownload = async () => {
    if (downloading) return;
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
      setDownloading(false);
      setLocalUri(uri);
      verifiedRef.current = true;
      onDownloaded?.();
    } catch (e: any) {
      setDownloadError(e?.message || 'Download failed');
      setDownloading(false);
    }
  };

  /** Auto-download visible files when user settings allow it. */
  useEffect(() => {
    if (!isVisible) return;
    if (isUploading) return;
    if (checking) return;
    if (localUri) return;

    let cancelled = false;
    const run = async () => {
      const fileType = label === 'Audio' ? 'audio' : 'file';
      const ok = await shouldAutoDownload({
        fileType,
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
  }, [isVisible, isUploading, checking, localUri, attachment.mimeType, attachment.fileSize, label]);

  /** Open the downloaded file using the platform default handler. */
  const openFile = async () => {
    if (!localUri) return;
    try {
      await Linking.openURL(localUri);
    } catch (e) {
      console.warn('Failed to open file', e);
    }
  };

  /** Share the downloaded file through the native platform share sheet. */
  const handleShare = async () => {
    if (!localUri) return;
    try {
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(localUri, {
          mimeType: attachment.mimeType || 'application/octet-stream',
          dialogTitle: 'Share File',
        });
      }
    } catch (e) {
      console.warn('Share failed:', e);
    }
  };

  return (
    <View
      className={`max-w-[85%] px-3 py-3 rounded-2xl ${isOwn ? 'bg-[#01294D] rounded-tr-none' : 'bg-[#0a1628] rounded-tl-none'}`}
    >
      <View className="border border-white/10 rounded-xl p-3">
        <Text className="text-white text-sm font-semibold">{label}</Text>
        <View className="mt-1">
          <ScrollingText
            text={attachment.fileName || 'Unnamed'}
            style={{ color: '#e2e8f0', fontSize: 14 }}
          />
        </View>
        <Text className="text-slate-500 text-xs mt-1">
          {attachment.mimeType || 'application/octet-stream'}{attachment.fileSize ? ` • ${formatBytes(attachment.fileSize)}` : ''}
        </Text>

        {isUploading ? (
          <View className="mt-3 flex-row items-center">
            <ActivityIndicator size="small" color="#fff" />
            <Text className="text-slate-200 text-xs ml-2">Uploading…</Text>
          </View>
        ) : null}

        {!isUploading && localUri ? (
          <View className="mt-3 flex-row items-center gap-2">
            <TouchableOpacity onPress={openFile} className="bg-black/30 px-4 py-2 rounded-full">
              <Text className="text-white text-xs">Open</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleShare} className="bg-black/30 px-4 py-2 rounded-full">
              <Text className="text-white text-xs">Share</Text>
            </TouchableOpacity>
          </View>
        ) : !isUploading ? (
          <TouchableOpacity
            onPress={doDownload}
            disabled={downloading || !attachment.fileId}
            className="mt-3 bg-black/30 px-4 py-2 rounded-full self-start"
          >
            {downloading ? (
              <ActivityIndicator size="small" color="#5eb3f8" />
            ) : (
              <Text className="text-white text-xs">Download</Text>
            )}
          </TouchableOpacity>
        ) : null}

        {downloadError ? (
          <Text className="text-red-400 text-xs mt-2">{downloadError}</Text>
        ) : null}
      </View>

      <Text className="text-slate-500 text-xs mt-2 text-right">{timestamp}</Text>
    </View >
  );
}
