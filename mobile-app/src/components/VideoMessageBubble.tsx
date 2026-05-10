import React, { useEffect, useMemo, useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Animated, Easing, Dimensions } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { ensureMedia, shouldAutoDownload } from '../../services/media';
import type { ChatAttachment } from './ImageMessageBubble';

type Props = {
  isOwn: boolean;
  timestamp: string;
  attachment: ChatAttachment;
  onDownloaded?: () => void;
  isUploading?: boolean;
  isVisible: boolean;
};

const SCREEN_WIDTH = Dimensions.get('window').width;
const VIDEO_MAX_WIDTH = Math.min(340, SCREEN_WIDTH * 0.85);
const VIDEO_WIDTH = VIDEO_MAX_WIDTH - 20;
const VIDEO_HEIGHT = Math.round(VIDEO_WIDTH * (180 / 260));

/**
 * Scroll long filenames horizontally when they overflow the available space.
 */
function ScrollingText({ text, style }: { text: string; style?: any }) {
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
          numberOfLines={1}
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

/**
 * Render a chat video attachment with local-file reuse, download, and sharing.
 */
export default function VideoMessageBubble({
  isOwn,
  timestamp,
  attachment,
  onDownloaded,
  isUploading,
  isVisible,
}: Props) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const downloadInProgress = useRef(false);
  const verifiedRef = useRef(false);
  const lastAttachmentId = useRef(attachment.id);

  /**
   * Reuse an existing local file when it is already present on disk.
   */
  useEffect(() => {
    let cancelled = false;

    if (localUri && verifiedRef.current) {
      setChecking(false);
      return;
    }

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

  /**
   * Create the video player instance for the resolved local file.
   */
  const player = useVideoPlayer(localUri, (p) => {
    p.loop = false;
  });

  /**
   * Download the attachment once and update the bubble with the local file.
   */
  const doDownload = async () => {
    if (downloading || downloadInProgress.current) return;
    downloadInProgress.current = true;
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
      downloadInProgress.current = false;

      setLocalUri(uri);
      setDownloading(false);

      if (onDownloaded) {
        setTimeout(() => onDownloaded(), 100);
      }
    } catch (e: any) {
      setDownloadError(e?.message || 'Download failed');
      setDownloading(false);
      downloadInProgress.current = false;
    }
  };

  /**
   * Open the platform share sheet for the downloaded video file.
   */
  const handleShare = async () => {
    if (!localUri) return;
    try {
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(localUri, {
          mimeType: attachment.mimeType || 'video/*',
          dialogTitle: 'Share Video',
        });
      }
    } catch (e) {
      console.warn('Share failed:', e);
    }
  };

  /**
   * Auto-download visible videos when the storage policy allows it.
   */
  useEffect(() => {
    if (!isVisible) return;
    if (isUploading) return;
    if (checking) return;
    if (localUri) return;

    let cancelled = false;
    const run = async () => {
      const ok = await shouldAutoDownload({
        fileType: 'video',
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible, isUploading, checking, localUri, attachment.mimeType, attachment.fileSize]);

  /**
   * Pause playback when the bubble scrolls out of view.
   */
  useEffect(() => {
    if (!isVisible && player) {
      player.pause();
    }
  }, [isVisible, player]);

  const fileName = attachment.fileName || 'Video';

  if (checking && !isUploading) {
    return (
      <View style={{ maxWidth: VIDEO_MAX_WIDTH }}>
        <View
          className="overflow-hidden rounded-2xl bg-black items-center justify-center"
          style={{ width: VIDEO_WIDTH, height: VIDEO_HEIGHT }}
        >
          <ActivityIndicator size="large" color="#5eb3f8" />
          <Text className="text-slate-400 text-xs mt-2">Loading...</Text>
        </View>
        <Text className="text-slate-500 text-xs mt-2 text-right">{timestamp}</Text>
      </View>
    );
  }

  const showPlayer = !!localUri;

  return (
    <View style={{ maxWidth: VIDEO_MAX_WIDTH }}>
      {showPlayer ? (
        <View>
          <View
            className="overflow-hidden rounded-2xl bg-black"
            style={{ width: VIDEO_WIDTH, height: VIDEO_HEIGHT }}
          >
            <VideoView
              player={player}
              style={{ width: '100%', height: '100%' }}
              contentFit="contain"
              allowsPictureInPicture
            />

            {isUploading ? (
              <View
                className="absolute inset-0 items-center justify-center"
                style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
              >
                <ActivityIndicator color="#fff" />
                <Text className="text-white text-xs mt-2">Uploading...</Text>
              </View>
            ) : null}
          </View>

          {!isUploading ? (
            <View className="flex-row items-center justify-between mt-2 px-1">
              <View style={{ flex: 1, marginRight: 8 }}>
                <ScrollingText
                  text={fileName}
                  style={{ color: '#94a3b8', fontSize: 12 }}
                />
              </View>
              <TouchableOpacity
                onPress={handleShare}
                className="bg-black/30 px-3 py-1.5 rounded-full flex-row items-center"
              >
                <Ionicons name="share-outline" size={14} color="white" />
                <Text className="text-white text-xs ml-1">Share</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : (
        <View
          className={`overflow-hidden rounded-2xl ${
            isOwn ? 'bg-[#01294D]' : 'bg-[#0a1628]'
          }`}
          style={{ width: VIDEO_WIDTH, height: VIDEO_HEIGHT }}
        >
          <View className="flex-1 items-center justify-center px-4">
            <Ionicons name="videocam-outline" size={40} color="#5eb3f8" />
            <View className="mt-2 w-full px-4">
              <ScrollingText
                text={fileName}
                style={{ color: '#fff', fontSize: 14, fontWeight: '500', textAlign: 'center' }}
              />
            </View>
            <Text className="text-slate-400 text-xs mt-1">Tap to download</Text>

            <TouchableOpacity
              onPress={doDownload}
              disabled={downloading || !attachment.fileId}
              className="mt-3 bg-[#5eb3f8] px-5 py-2.5 rounded-full flex-row items-center"
            >
              {downloading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="download-outline" size={16} color="white" />
                  <Text className="text-white text-sm font-medium ml-2">Download</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {downloadError ? (
        <Text className="text-red-400 text-xs mt-2">{downloadError}</Text>
      ) : null}

      <Text className="text-slate-500 text-xs mt-2 text-right">{timestamp}</Text>
    </View>
  );
}
