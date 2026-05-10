import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Animated, Easing, PanResponder, Dimensions } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { checkMediaExists, ensureMedia, shouldAutoDownload } from '../../services/media';
import type { ChatAttachment } from './ImageMessageBubble';
import { formatDuration, formatBytes } from './utils/audioMessageHelpers';

type Props = {
  isOwn: boolean;
  timestamp: string;
  attachment: ChatAttachment;
  onDownloaded?: () => void;
  isUploading?: boolean;
  isVisible: boolean;
};

const AUDIO_BUBBLE_WIDTH = Math.min(340, Dimensions.get('window').width * 0.85);

/** Render a marquee-style filename when the text is wider than its container. */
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

/** Render an audio message bubble with download, playback, seek, and share controls. */
export default function AudioMessageBubble({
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
  const [preparingDownload, setPreparingDownload] = useState(false);
  const downloadInProgress = useRef(false);
  const queuedTapDownload = useRef(false);
  const verifiedRef = useRef(false);
  const localUriRef = useRef<string | null>(null);
  const lastAttachmentId = useRef(attachment.id);

  const [isSeeking, setIsSeeking] = useState(false);
  const [seekProgress, setSeekProgress] = useState(0);
  const [barWidth, setBarWidth] = useState(0);
  const seekStartProgress = useRef(0);

  /** Verify cached media on disk and repair attachment state when needed. */
  useEffect(() => {
    let cancelled = false;

    if (localUriRef.current && verifiedRef.current) {
      setChecking(false);
      return;
    }

    if (lastAttachmentId.current !== attachment.id) {
      lastAttachmentId.current = attachment.id;
      verifiedRef.current = false;
      localUriRef.current = null;
      queuedTapDownload.current = false;
      setPreparingDownload(false);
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
          localUriRef.current = attachment.localPath;
          setLocalUri(attachment.localPath);
          verifiedRef.current = true;
          setChecking(false);
        }
        return;
      }
      
      try {
        const existingUri = await checkMediaExists({
          id: attachment.id,
          fileId: attachment.fileId,
          fileName: attachment.fileName,
          fileSize: attachment.fileSize,
          localPath: attachment.localPath,
          downloadStatus: attachment.downloadStatus,
        });
        
        if (cancelled) {
          return;
        }
        
        if (existingUri) {
          localUriRef.current = existingUri;
          setLocalUri(existingUri);
          verifiedRef.current = true;
          setChecking(false);
          return;
        }
        
        if (!cancelled) {
          setChecking(false);
        }
      } catch (verifyErr) {
        console.error('[Audio] Error verifying file:', verifyErr);
        if (!cancelled) {
          setChecking(false);
        }
      }
    };
    
    verifyFile();
    
    return () => {
      cancelled = true;
    };
  }, [attachment.id, attachment.fileId, attachment.localPath, attachment.fileName, attachment.fileSize, isUploading, attachment.downloadStatus]);

  const effectivePlayerUri = localUri || localUriRef.current;
  const player = useAudioPlayer(effectivePlayerUri ? { uri: effectivePlayerUri } : null);
  const status = useAudioPlayerStatus(player);

  const isPlaying = status.playing;
  const duration = status.duration || 0;
  const currentTime = status.currentTime || 0;

  const progress = isSeeking ? seekProgress : (duration > 0 ? currentTime / duration : 0);

  const effectiveLocalUri = localUri || localUriRef.current;
  const isReadyToPlay = !!effectiveLocalUri;

  /** Track drag gestures on the progress bar and seek within the audio clip. */
  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (evt) => {
      if (!isReadyToPlay || barWidth === 0) return;
      setIsSeeking(true);
      const p = Math.max(0, Math.min(1, evt.nativeEvent.locationX / barWidth));
      seekStartProgress.current = p;
      setSeekProgress(p);
    },
    onPanResponderMove: (_, gestureState) => {
      if (!isReadyToPlay || barWidth === 0) return;
      const delta = gestureState.dx / barWidth;
      const p = Math.max(0, Math.min(1, seekStartProgress.current + delta));
      setSeekProgress(p);
    },
    onPanResponderRelease: async (_, gestureState) => {
      if (!isReadyToPlay || barWidth === 0) {
          setIsSeeking(false);
          return;
      }
      const delta = gestureState.dx / barWidth;
      const finalProgress = Math.max(0, Math.min(1, seekStartProgress.current + delta));
      
      try {
        if (duration > 0) {
          await player.seekTo(finalProgress * duration);
        }
      } catch (e) {
        console.warn('Seek failed:', e);
      } finally {
        setIsSeeking(false);
      }
    }
  }), [barWidth, duration, isReadyToPlay, player]);

  /** Download the attachment to local storage and update local playback state. */
  const doDownload = useCallback(async () => {
    if (downloadInProgress.current || downloading) {
      return;
    }
    if (!attachment.fileId) {
      return;
    }
    
    queuedTapDownload.current = false;
    setPreparingDownload(false);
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
      localUriRef.current = uri;
      downloadInProgress.current = false;

      setTimeout(() => {
        setDownloading(false);
        setLocalUri(uri);
      }, 0);

      if (onDownloaded) {
        setTimeout(() => onDownloaded(), 150);
      }
    } catch (e: any) {
      console.error(`[Audio] Download failed:`, e?.message);
      setDownloadError(e?.message || 'Download failed');
      setDownloading(false);
      downloadInProgress.current = false;
    }
  }, [
    attachment.id,
    attachment.bucketId,
    attachment.fileId,
    attachment.fileName,
    attachment.fileSize,
    attachment.mimeType,
    attachment.localPath,
    attachment.downloadStatus,
    downloading,
    onDownloaded,
  ]);

  /** Start a download immediately or queue it until the existence check completes. */
  const handleDownloadPress = useCallback(() => {
    if (downloadInProgress.current || downloading) {
      return;
    }
    setDownloadError(null);

    if (checking) {
      queuedTapDownload.current = true;
      setPreparingDownload(true);
      return;
    }
    if (!attachment.fileId) {
      setDownloadError('Attachment is still syncing');
      return;
    }

    void doDownload();
  }, [attachment.fileId, checking, doDownload, downloading]);

  /** Replay a queued tap-triggered download once verification has finished. */
  useEffect(() => {
    if (!queuedTapDownload.current) return;
    if (downloadInProgress.current || downloading) return;
    if (isUploading) return;
    if (isReadyToPlay) {
      queuedTapDownload.current = false;
      setPreparingDownload(false);
      return;
    }
    if (checking) return;
    if (!attachment.fileId) {
      queuedTapDownload.current = false;
      setPreparingDownload(false);
      setDownloadError('Attachment is still syncing');
      return;
    }

    queuedTapDownload.current = false;
    setPreparingDownload(false);
    void doDownload();
  }, [attachment.fileId, checking, doDownload, downloading, isReadyToPlay, isUploading]);

  /** Toggle playback for the current local audio file. */
  const togglePlayback = useCallback(async () => {
    if (!effectiveLocalUri) return;
    try {
      if (isPlaying) {
        await player.pause();
      } else {
        await player.play();
      }
    } catch (e) {
      console.error('[Audio] Playback error:', e);
    }
  }, [effectiveLocalUri, isPlaying, player]);

  /** Share the downloaded audio file through the native platform share sheet. */
  const handleShare = async () => {
    if (!localUri) return;
    try {
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(localUri, {
          mimeType: attachment.mimeType || 'audio/*',
          dialogTitle: 'Share Audio',
        });
      }
    } catch (e) {
      console.warn('Share failed:', e);
    }
  };

  /** Auto-download visible audio attachments when user settings allow it. */
  useEffect(() => {
    if (!isVisible) return;
    if (isUploading) return;
    if (checking) return;
    if (localUri) return;

    let cancelled = false;
    const run = async () => {
      const ok = await shouldAutoDownload({
        fileType: 'audio',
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

  /** Pause playback when the message bubble scrolls out of view. */
  useEffect(() => {
    if (!isVisible && isPlaying) {
      player.pause();
    }
  }, [isVisible, isPlaying, player]);

  const fileName = attachment.fileName || 'Audio';

  if (checking && !isUploading) {
    return (
      <View
        className={`p-3 rounded-2xl ${
          isOwn ? 'bg-[#01294D] rounded-tr-none' : 'bg-[#0a1628] rounded-tl-none'
        }`}
        style={{ width: AUDIO_BUBBLE_WIDTH }}
      >
        <View className="flex-row items-center" style={{ gap: 12 }}>
          <View className="w-12 h-12 rounded-full bg-slate-600 items-center justify-center">
            <ActivityIndicator size="small" color="#5eb3f8" />
          </View>
          <View className="flex-1 h-12 justify-center">
            <Text className="text-white text-sm font-medium" numberOfLines={1}>
              {fileName}
            </Text>
            <Text className="text-slate-400 text-xs mt-1">Loading...</Text>
          </View>
        </View>
        <Text className="text-slate-500 text-[10px] mt-2 text-right opacity-70">{timestamp}</Text>
      </View>
    );
  }

  return (
    <View
      key={`audio-${attachment.id}-${isReadyToPlay ? 'ready' : 'pending'}`}
      className={`px-3 pb-3 pt-5 rounded-2xl ${
        isOwn ? 'bg-[#01294D] rounded-tr-none' : 'bg-[#0a1628] rounded-tl-none'
      }`}
      style={{ width: AUDIO_BUBBLE_WIDTH }}
    >
      <View className="flex-row items-center" style={{ gap: 12 }}>
        {isReadyToPlay ? (
          <TouchableOpacity
            onPress={togglePlayback}
            className="w-12 h-12 rounded-full bg-[#5eb3f8] items-center justify-center shadow-sm"
            style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 3 }}
            activeOpacity={0.8}
          >
            <Ionicons name={isPlaying ? "pause" : "play"} size={22} color="white" style={{ marginLeft: isPlaying ? 0 : 2 }} />
          </TouchableOpacity>
        ) : isUploading ? (
          <View className="w-12 h-12 rounded-full bg-slate-600 items-center justify-center">
            <ActivityIndicator size="small" color="#fff" />
          </View>
        ) : (
          <TouchableOpacity
            onPress={handleDownloadPress}
            disabled={downloading || downloadInProgress.current || preparingDownload}
            className="w-12 h-12 rounded-full items-center justify-center bg-slate-600"
            activeOpacity={0.8}
          >
            {downloading || checking || preparingDownload ? (
              <ActivityIndicator size="small" color="#5eb3f8" />
            ) : (
              <Ionicons name="download-outline" size={24} color="white" />
            )}
          </TouchableOpacity>
        )}

        <View className="flex-1 h-12 justify-center" style={{ minWidth: 0 }}>
          <View className="flex-row items-center" style={{ marginBottom: 6 }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <ScrollingText
                text={fileName}
                style={{
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: '500',
                }}
              />
            </View>
            {isReadyToPlay && !isUploading ? (
              <TouchableOpacity
                onPress={handleShare}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                 <Ionicons name="share-outline" size={16} color="#94a3b8" />
              </TouchableOpacity>
            ) : null}
          </View>

          <View 
            style={{ height: 16, justifyContent: 'center', marginBottom: 2 }}
            onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
            {...(isReadyToPlay ? panResponder.panHandlers : {})}
          >
            <View className="h-1 bg-white/20 rounded-full overflow-hidden w-full absolute" />

            {isReadyToPlay && (
              <View
                className="h-1 bg-[#5eb3f8] rounded-full absolute"
                style={{ width: `${progress * 100}%` }}
              />
            )}

            {isReadyToPlay && (
               <View 
                 className="w-3 h-3 bg-white rounded-full absolute shadow-sm" 
                 style={{ 
                    left: `${Math.min(progress * 100, 96)}%`,
                    marginLeft: -2 
                 }}
               />
            )}
          </View>

          <View className="flex-row items-center justify-between" style={{ height: 12 }}>
            {isReadyToPlay ? (
              <>
                <Text className="text-slate-300 text-[10px] font-medium" style={{ fontVariant: ['tabular-nums'] }}>
                  {isSeeking ? formatDuration(seekProgress * duration) : formatDuration(currentTime)}
                </Text>
                <Text className="text-slate-400 text-[10px] font-medium" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatDuration(duration)}
                </Text>
              </>
            ) : (
              <Text className="text-slate-400 text-[10px]">
                {isUploading
                  ? 'Uploading...'
                  : downloading
                  ? 'Downloading...'
                  : preparingDownload
                  ? 'Preparing download...'
                  : checking
                  ? 'Verifying...'
                  : !attachment.fileId
                  ? 'Preparing attachment...'
                  : attachment.fileSize
                  ? formatBytes(attachment.fileSize)
                  : 'Tap to download'}
              </Text>
            )}
          </View>
        </View>
      </View>

      {downloadError ? (
        <Text className="text-red-400 text-xs mt-2">{downloadError}</Text>
      ) : null}

      <Text className="text-slate-500 text-[10px] mt-2 text-right opacity-70">{timestamp}</Text>
    </View>
  );
}
