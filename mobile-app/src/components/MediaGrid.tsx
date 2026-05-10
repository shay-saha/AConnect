import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  View,
  Text,
  Image as RNImage,
  TouchableOpacity,
  Modal,
  Pressable,
  Linking,
  Dimensions,
  ActivityIndicator,
  FlatList,
} from "react-native";
import { Image } from "expo-image";
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { storage, FEED_BUCKET_ID } from "../lib/appwrite";
import {
  getEmulatorUrl,
  isImageUrl,
  isVideoUrl,
  getFileName,
  formatTime,
  createCachedVideoSource,
} from "./utils/mediaGridHelpers";

const IMAGE_CACHE_POLICY = "disk";

const THUMBNAILS_BUCKET_ID = 'thumbnails';

interface FileMeta {
  mimeType?: string;
  name?: string;
}

interface MediaGridProps {
  mediaUrls: string[];
  fileMetaById?: Record<string, FileMeta>;
  isVisible?: boolean;
}

interface ImageDimensions {
  width: number;
  height: number;
  aspectRatio: number;
}

const SCREEN_WIDTH = Dimensions.get("window").width;
const MAX_IMAGE_HEIGHT = 400;

/** Open a media URL with the platform handler when it is safe to do so. */
const handleOpenUrl = async (url: string) => {
  try {
    if ((await Linking.canOpenURL(url)) && (url.startsWith("http") || url.startsWith("file"))) {
      Linking.openURL(url);
    }
  } catch (error) {
    console.error("Failed to open URL:", url, error);
  }
};

/** Render a tappable fallback card for non-image, non-video files. */
function FileCard({ url }: { url: string }) {
  const fileName = getFileName(url);

  return (
    <TouchableOpacity
      onPress={() => handleOpenUrl(url)}
      className="flex-row items-center bg-[#0a1628] border border-white/10 rounded-lg p-3 mb-2"
    >
      <View className="w-10 h-10 rounded-lg bg-[#01294D] items-center justify-center">
        <Text className="text-[#5eb3f8]">📄</Text>
      </View>
      <View className="flex-1 ml-3">
        <Text className="text-white text-sm font-medium" numberOfLines={1}>
          {fileName}
        </Text>
        <Text className="text-slate-500 text-xs">Tap to download</Text>
      </View>
      <View className="w-8 h-8 rounded-full bg-[#01294D] items-center justify-center">
        <Text className="text-[#5eb3f8] text-xs">⬇️</Text>
      </View>
    </TouchableOpacity>
  );
}

const TWITTER_BLUE = "#1D9BF0";

/** Render the large play icon used by video thumbnails. */
function PlayIcon({ size = 24, color = "white" }: { size?: number; color?: string }) {
  return (
    <View
      style={{
        width: 0,
        height: 0,
        borderLeftWidth: size * 0.8,
        borderTopWidth: size * 0.5,
        borderBottomWidth: size * 0.5,
        borderLeftColor: color,
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
        marginLeft: size * 0.15,
      }}
    />
  );
}

/** Render the large pause icon used by active video controls. */
function PauseIcon({ size = 24, color = "white" }: { size?: number; color?: string }) {
  const barWidth = size * 0.25;
  const barHeight = size * 0.7;
  const gap = size * 0.15;

  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View
        style={{
          width: barWidth,
          height: barHeight,
          backgroundColor: color,
          borderRadius: 2,
          marginRight: gap,
        }}
      />
      <View
        style={{
          width: barWidth,
          height: barHeight,
          backgroundColor: color,
          borderRadius: 2,
        }}
      />
    </View>
  );
}

/** Render the compact play icon used in the control bar. */
function SmallPlayIcon({ size = 16, color = "white" }: { size?: number; color?: string }) {
  return (
    <View
      style={{
        width: 0,
        height: 0,
        borderLeftWidth: size * 0.7,
        borderTopWidth: size * 0.45,
        borderBottomWidth: size * 0.45,
        borderLeftColor: color,
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
        marginLeft: size * 0.1,
      }}
    />
  );
}

/** Render the compact pause icon used in the control bar. */
function SmallPauseIcon({ size = 16, color = "white" }: { size?: number; color?: string }) {
  const barWidth = size * 0.2;
  const barHeight = size * 0.65;
  const gap = size * 0.15;

  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View style={{ width: barWidth, height: barHeight, backgroundColor: color, borderRadius: 1, marginRight: gap }} />
      <View style={{ width: barWidth, height: barHeight, backgroundColor: color, borderRadius: 1 }} />
    </View>
  );
}

/** Render the idle video thumbnail with poster art, play button, and duration. */
const VideoThumbnail = React.memo(function VideoThumbnail({
  onPlay,
  aspectRatio,
  duration,
  posterUri,
  onAspectRatioChange,
}: {
  onPlay: () => void;
  aspectRatio: number;
  duration?: number;
  posterUri?: string | null;
  onAspectRatioChange: (ratio: number) => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPlay}
      activeOpacity={0.95}
      style={{
        borderRadius: 16, // rounded-2xl equivalent
        overflow: "hidden",
        backgroundColor: "#000",
        aspectRatio, // Dynamic aspect ratio applied here
      }}
    >
      {/* Poster image or fallback background */}
      {posterUri ? (
        <Image
          recyclingKey={posterUri}
          source={{ uri: posterUri }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover" // Cover ensures no black bars on thumbnail
          cachePolicy={IMAGE_CACHE_POLICY}
          // Detect actual dimensions on load to fix portrait video aspect ratio
          onLoad={(e) => {
            const { width, height } = e.source;
            if (width && height) {
              onAspectRatioChange(width / height);
            }
          }}
          onError={(e) => console.log("Poster load failed", { posterUri, error: e })}
        />
      ) : (
        <View style={{ width: "100%", height: "100%", backgroundColor: "#0a1628" }} />
      )}

      {/* Center Play Button - Twitter Blue circular button */}
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
        <View
          style={{
            width: 56, // w-14
            height: 56, // h-14
            borderRadius: 28,
            backgroundColor: TWITTER_BLUE,
            justifyContent: "center",
            alignItems: "center",
            // Subtle shadow for depth
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 8,
            elevation: 8,
          }}
        >
          <PlayIcon size={22} color="white" />
        </View>
      </View>

      {/* Duration Badge - Bottom-right corner */}
      {duration !== undefined && duration > 0 && (
        <View
          style={{
            position: "absolute",
            bottom: 8,
            right: 8,
            backgroundColor: "rgba(0,0,0,0.6)",
            borderRadius: 4, // rounded-md
            paddingHorizontal: 6,
            paddingVertical: 2,
          }}
        >
          <Text style={{ color: "white", fontSize: 12, fontWeight: "500", fontVariant: ["tabular-nums"] }}>
            {formatTime(duration)}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
});

/** Render the active inline video player with custom controls and fullscreen support. */
function ActiveVideoPlayer({
  url,
  onClose,
  aspectRatio,
  inlineContentFit,
  onPlayerReady,
  isVisible = true,
}: {
  url: string;
  onClose: () => void;
  aspectRatio: number;
  inlineContentFit: "contain" | "cover";
  onPlayerReady?: (player: ReturnType<typeof useVideoPlayer>) => void;
  isVisible?: boolean;
}) {
  const videoSource = useMemo(() => createCachedVideoSource(url), [url]);
  const player = useVideoPlayer(videoSource, (player) => {
    player.loop = true;
    player.bufferOptions = {
      preferredForwardBufferDuration: 10,
      minBufferForPlayback: 2,
    };
    // Removed: player.play() - do not autoplay on creation to avoid black frame
  });

  // Track whether we should resume when coming back into view.
  // This prevents auto-starting if user had manually paused.
  const shouldResumeRef = useRef(false);

  // Smart visibility handling: pause when off-screen, resume only if was playing
  useEffect(() => {
    if (!isVisible) {
      // Record whether we were playing at the moment we went off-screen
      shouldResumeRef.current = player.playing;

      // Pause immediately when off-screen (ghost audio fix)
      if (player.playing) {
        player.pause();
      }
    } else {
      // Only resume if it was playing before it went off-screen
      if (shouldResumeRef.current) {
        player.play();
      }
    }
  }, [isVisible, player]);

  // Expose player to parent for pause control when scrolled off-screen
  useEffect(() => {
    if (onPlayerReady) {
      onPlayerReady(player);
    }
  }, [player, onPlayerReady]);

  // Ref for native fullscreen control
  const videoViewRef = useRef<VideoView>(null);

  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { status } = useEvent(player, "statusChange", { status: player.status });

  const [showControls, setShowControls] = useState(true);

  // Inline-only mute preference: mute button only affects non-fullscreen mode
  const [inlineMuted, setInlineMuted] = useState(false);
  const inlineMutedRef = useRef(inlineMuted);
  useEffect(() => {
    inlineMutedRef.current = inlineMuted;
  }, [inlineMuted]);

  const [isInFullscreen, setIsInFullscreen] = useState(false);

  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isHovered, setIsHovered] = useState(false); // For scrubber thumb visibility
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Keep player.muted in sync with "inline-only" logic.
  // When fullscreen: always unmuted. When inline: follow inlineMuted.
  useEffect(() => {
    player.muted = isInFullscreen ? false : inlineMuted;
  }, [player, isInFullscreen, inlineMuted]);

  const isLoading = status === "loading" || status === "idle";
  // Progress tracking
  useEffect(() => {
    if (!isPlaying) {
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
      return;
    }
    progressIntervalRef.current = setInterval(() => {
      if (player.duration > 0) {
        setDuration(player.duration);
        setCurrentTime(player.currentTime);
        setProgress((player.currentTime / player.duration) * 100);
      }
    }, 250);
    return () => {
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    };
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    };
  }, []);

  // Auto-hide controls after 3 seconds of inactivity
  useEffect(() => {
    if (isPlaying && showControls) resetControlsTimeout();
  }, [isPlaying, showControls]);

  const togglePlayPause = () => {
    if (isPlaying) player.pause();
    else player.play();
    setShowControls(true);
    resetControlsTimeout();
  };

  // Update toggleMute so it ONLY affects inline mode
  const toggleMute = () => {
    setInlineMuted((prev) => {
      const next = !prev;
      // Only apply immediately if we're inline; fullscreen is always unmuted.
      if (!isInFullscreen) player.muted = next;
      return next;
    });
    setShowControls(true);
    resetControlsTimeout();
  };

  const resetControlsTimeout = () => {
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (player.playing) setShowControls(false);
    }, 3000);
  };

  const handleVideoPress = () => {
    setShowControls((prev) => {
      const next = !prev;
      if (next) resetControlsTimeout();
      return next;
    });
  };

  const handleClose = () => {
    player.pause();
    onClose();
  };

  // Use native enterFullscreen() for seamless playback
  // Force audio on before entering fullscreen
  const openFullscreen = async () => {
    player.muted = false;
    setIsInFullscreen(true);
    await videoViewRef.current?.enterFullscreen();
  };

  const handleSeek = (event: any) => {
    const { locationX } = event.nativeEvent;
    const containerWidth = SCREEN_WIDTH - 48 - 24; // Account for padding
    const seekProgress = Math.max(0, Math.min(1, locationX / containerWidth));
    const seekTime = seekProgress * duration;
    player.currentTime = seekTime;
    setCurrentTime(seekTime);
    setProgress(seekProgress * 100);
    setShowControls(true);
    resetControlsTimeout();
  };

  const handleScrubberPressIn = () => setIsHovered(true);
  const handleScrubberPressOut = () => setIsHovered(false);

  return (
    <View
      style={{
        borderRadius: 16, // rounded-2xl
        overflow: "hidden",
        backgroundColor: "#000",
        aspectRatio,
      }}
    >
      <VideoView
        ref={videoViewRef}
        player={player}
        style={{ width: "100%", height: "100%" }}
        contentFit={inlineContentFit}
        nativeControls={false}
        onFullscreenEnter={() => {
          setIsInFullscreen(true);
          player.muted = false; // fullscreen always plays sound
        }}
        onFullscreenExit={() => {
          setIsInFullscreen(false);
          player.muted = inlineMutedRef.current; // restore inline preference
        }}
      />

      {/* Tap overlay for showing controls */}
      <Pressable onPress={handleVideoPress} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />

      {/* Center Play/Pause overlay - always visible when paused or controls shown */}
      {(showControls || !isPlaying) && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
          {isLoading ? (
            <ActivityIndicator size="large" color="#fff" />
          ) : (
            <TouchableOpacity
              onPress={togglePlayPause}
              activeOpacity={0.8}
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                backgroundColor: "rgba(0,0,0,0.6)",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              {isPlaying ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Close button - top left */}
      {(showControls || !isPlaying) && (
        <TouchableOpacity
          onPress={handleClose}
          style={{
            position: "absolute",
            top: 12,
            left: 12,
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: "rgba(0,0,0,0.6)",
            justifyContent: "center",
            alignItems: "center",
          }}
          activeOpacity={0.8}
        >
          <View style={{ width: 14, height: 2, backgroundColor: "white", position: "absolute", transform: [{ rotate: "45deg" }] }} />
          <View style={{ width: 14, height: 2, backgroundColor: "white", position: "absolute", transform: [{ rotate: "-45deg" }] }} />
        </TouchableOpacity>
      )}

      {/* Bottom gradient scrim with control bar */}
      {(showControls || !isPlaying) && !isLoading && (
        <View
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            right: 0,
            height: 80, // Approx h-20
            paddingHorizontal: 12,
            paddingBottom: 8,
            justifyContent: "flex-end",
          }}
        >
          {/* Gradient background simulation */}
          <View
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: 80,
            }}
          >
            <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0)" }} />
            <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.2)" }} />
            <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }} />
            <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)" }} />
          </View>

          {/* Scrubber / Progress Bar */}
          <Pressable
            onPress={handleSeek}
            onPressIn={handleScrubberPressIn}
            onPressOut={handleScrubberPressOut}
            style={{ height: 16, justifyContent: "center", marginBottom: 8 }}
          >
            <View style={{ height: 3, backgroundColor: "rgba(255,255,255,0.3)", borderRadius: 1.5 }}>
              <View
                style={{
                  height: 3,
                  width: `${progress}%`,
                  backgroundColor: TWITTER_BLUE,
                  borderRadius: 1.5,
                }}
              />
              {/* Thumb/Handle - appears on hover/press */}
              {isHovered && (
                <View
                  style={{
                    position: "absolute",
                    top: -4,
                    left: `${progress}%`,
                    marginLeft: -5,
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: TWITTER_BLUE,
                  }}
                />
              )}
            </View>
          </Pressable>

          {/* Bottom row controls */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            {/* Left: Small Play/Pause toggle */}
            <TouchableOpacity onPress={togglePlayPause} style={{ padding: 6 }}>
              {isPlaying ? <SmallPauseIcon size={16} /> : <SmallPlayIcon size={16} />}
            </TouchableOpacity>

            {/* Right group */}
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              {/* Time Indicator */}
              <Text style={{ color: "white", fontSize: 11, fontVariant: ["tabular-nums"], marginRight: 12 }}>
                {formatTime(currentTime)} / {formatTime(duration)}
              </Text>
              {/* Mute Toggle - uses inlineMuted (not fullscreen state) */}
              <TouchableOpacity onPress={toggleMute} style={{ padding: 6, marginRight: 4 }}>
                <Ionicons name={inlineMuted ? "volume-mute" : "volume-high"} size={18} color="white" />
              </TouchableOpacity>
              {/* Fullscreen Toggle */}
              <TouchableOpacity onPress={openFullscreen} style={{ padding: 6 }}>
                <MaterialIcons name="fullscreen" size={16} color="white" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

// Video Player Wrapper - Manages thumbnail vs active player state
// This is the main component used in the feed
// It shows a thumbnail by default and only creates the player when user taps (click-to-play)
// Now accepts isVisible prop to pause video when scrolled off-screen (Ghost Audio fix)
function VideoPlayer({ url, posterUri, isVisible = true }: { url: string; posterUri?: string; isVisible?: boolean }) {
  const [isActive, setIsActive] = useState(false);
  const playerRef = useRef<ReturnType<typeof useVideoPlayer> | null>(null);
  const pendingAutoPlayRef = useRef(false);

  // Dynamic aspect ratio - starts at 16:9 but updates when thumbnail loads
  // This fixes portrait videos looking broken (pillarboxing)
  const [aspectRatio, setAspectRatio] = useState(16 / 9);

  // If aspect ratio is < 1 (portrait), use 'cover' to avoid black bars
  // Otherwise use 'contain' to see full content for landscape videos
  const inlineContentFit: "contain" | "cover" = aspectRatio < 1 ? "cover" : "contain";

  // Stable callback handlers for VideoThumbnail to prevent re-renders
  // during scroll when isVisible changes frequently
  const handlePlay = useCallback(() => {
    pendingAutoPlayRef.current = true;
    setIsActive(true);
  }, []);
  // Gate setAspectRatio to only update when meaningfully different (reduces re-layout churn)
  const handleAspectRatioChange = useCallback((newRatio: number) => {
    setAspectRatio((current) =>
      Math.abs(current - newRatio) > 0.01 ? newRatio : current
    );
  }, []);

  // URL-change reset: If this component is reused for a different URL,
  // force it back to thumbnail mode until user taps play again.
  useEffect(() => {
    setIsActive(false);
    pendingAutoPlayRef.current = false;
  }, [url]);

  // Visibility handling: pause immediately when off-screen, close after 5s
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | null = null;

    if (!isVisible && isActive) {
      // Pause immediately when off-screen
      playerRef.current?.pause();

      // If still off-screen after 5s, close player (revert to thumbnail)
      timeout = setTimeout(() => {
        playerRef.current?.pause(); // defensive
        setIsActive(false);
      }, 5000);
    }

    // If we come back into view before 5s, don't close the player
    return () => {
      if (timeout) clearTimeout(timeout);
    };
  }, [isVisible, isActive]);

  if (!isActive) {
    // Using a placeholder duration as we can't get it without loading the video
    // In a production app, this would come from video metadata
    return (
      <VideoThumbnail
        onPlay={handlePlay}
        posterUri={posterUri}
        aspectRatio={aspectRatio}
        // When thumbnail loads, update the ratio for both thumbnail and player
        onAspectRatioChange={handleAspectRatioChange}
      />
    );
  }

  return (
    <ActiveVideoPlayer
      url={url}
      onClose={() => {
        setIsActive(false);
        pendingAutoPlayRef.current = false;
      }}
      aspectRatio={aspectRatio} // Pass the detected ratio to the player
      inlineContentFit={inlineContentFit}
      onPlayerReady={(player) => {
        playerRef.current = player;

        // If user tapped the thumbnail to play, start immediately once ready
        if (pendingAutoPlayRef.current && isVisible) {
          player.play();
          pendingAutoPlayRef.current = false;
        }
      }}
      isVisible={isVisible}
    />
  );
}

// Lightbox Modal Component - Now supports swiping between multiple images
// Accepts images[] array and initialIndex instead of single imageUrl
interface LightboxImage {
  fullUrl: string;
  previewUrl: string;
}

function Lightbox({
  visible,
  images,
  initialIndex,
  onClose,
}: {
  visible: boolean;
  images: LightboxImage[];
  initialIndex: number;
  onClose: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const flatListRef = useRef<FlatList>(null);
  const screenWidth = Dimensions.get("window").width;

  // Reset to initial index when modal opens
  useEffect(() => {
    if (visible) {
      setCurrentIndex(initialIndex);
      // Scroll to initial index after modal renders
      setTimeout(() => {
        flatListRef.current?.scrollToIndex({ index: initialIndex, animated: false });
      }, 50);
    }
  }, [visible, initialIndex]);

  const handleDownload = () => {
    if (images[currentIndex]) {
      handleOpenUrl(images[currentIndex].fullUrl);
    }
  };

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: Array<{ index: number | null }> }) => {
      if (viewableItems.length > 0 && viewableItems[0].index !== null) {
        setCurrentIndex(viewableItems[0].index);
      }
    },
    []
  );

  const viewabilityConfig = useMemo(
    () => ({ itemVisiblePercentThreshold: 50 }),
    []
  );

  const renderItem = useCallback(
    ({ item }: { item: LightboxImage }) => (
      <Pressable
        style={{ width: screenWidth, flex: 1, alignItems: "center", justifyContent: "center" }}
        onPress={onClose}
      >
        <Image
          source={{ uri: item.fullUrl }}
          style={{ width: "100%", height: "100%" }}
          contentFit="contain"
          cachePolicy={IMAGE_CACHE_POLICY}
        />
      </Pressable>
    ),
    [screenWidth, onClose]
  );

  const getItemLayout = useCallback(
    (_: any, index: number) => ({
      length: screenWidth,
      offset: screenWidth * index,
      index,
    }),
    [screenWidth]
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black">
        {/* Header Controls */}
        <View className="absolute top-0 left-0 right-0 z-10 flex-row justify-between items-center px-4 pt-12 pb-4">
          <TouchableOpacity
            onPress={onClose}
            className="w-10 h-10 rounded-full bg-white/10 items-center justify-center"
          >
            <Text className="text-white text-lg">✕</Text>
          </TouchableOpacity>

          {/* Image counter */}
          {images.length > 1 && (
            <View className="bg-black/50 px-3 py-1 rounded-full">
              <Text className="text-white text-sm font-medium">
                {currentIndex + 1} / {images.length}
              </Text>
            </View>
          )}

          {/* Modern flat download button */}
          <TouchableOpacity
            onPress={handleDownload}
            className="w-10 h-10 rounded-full bg-white/10 items-center justify-center"
          >
            <View className="w-5 h-5 items-center justify-center">
              {/* Modern flat arrow icon */}
              <View className="w-0.5 h-3 bg-white rounded-full" />
              <View
                className="absolute bottom-0"
                style={{
                  width: 0,
                  height: 0,
                  borderLeftWidth: 5,
                  borderRightWidth: 5,
                  borderTopWidth: 5,
                  borderLeftColor: 'transparent',
                  borderRightColor: 'transparent',
                  borderTopColor: 'white',
                }}
              />
            </View>
          </TouchableOpacity>
        </View>

        {/* Swipeable Image Gallery */}
        <FlatList
          ref={flatListRef}
          data={images}
          renderItem={renderItem}
          keyExtractor={(_, index) => index.toString()}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          getItemLayout={getItemLayout}
          initialScrollIndex={initialIndex}
          style={{ flex: 1 }}
        />
      </View>
    </Modal>
  );
}

// Single Image Component with dynamic sizing
// Uses onLoad handler instead of useEffect+getSize to avoid redundant pre-fetch requests
function SingleImage({
  url,
  onPress,
}: {
  url: string;
  onPress: () => void;
}) {
  // Default to a 4:3 ratio (standard photo) to minimize layout shift before load
  const [aspectRatio, setAspectRatio] = useState(4 / 3);
  const [isLoading, setIsLoading] = useState(true);

  // Calculate display dimensions dynamically based on current aspect ratio
  const displayWidth = SCREEN_WIDTH - 48; // Account for padding
  const calculatedHeight = displayWidth / aspectRatio;

  // Enforce max height constraint
  const finalHeight = Math.min(calculatedHeight, MAX_IMAGE_HEIGHT);

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.9}>
      <View style={{ width: "100%", height: finalHeight, borderRadius: 12, overflow: 'hidden', backgroundColor: "#0a1628" }}>
        {isLoading && (
          <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", zIndex: 1 }}>
            <ActivityIndicator color="#5eb3f8" />
          </View>
        )}

        <Image
          recyclingKey={url}
          source={{ uri: url }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          cachePolicy={IMAGE_CACHE_POLICY}
          transition={0}
          onLoad={(e) => {
            const { width, height } = e.source;
            // Update aspect ratio if valid dimensions exist
            if (width && height) {
              setAspectRatio(width / height);
            }
            setIsLoading(false);
          }}
        />
      </View>
    </TouchableOpacity>
  );
}

// Two Images Grid
function TwoImagesGrid({
  urls,
  onImagePress,
}: {
  urls: string[];
  onImagePress: (url: string) => void;
}) {
  return (
    <View className="flex-row gap-2">
      {urls.slice(0, 2).map((url, index) => (
        <TouchableOpacity
          key={index}
          className="flex-1"
          onPress={() => onImagePress(url)}
          activeOpacity={0.9}
        >
          <Image
            recyclingKey={url}
            source={{ uri: url }}
            style={{ width: "100%", aspectRatio: 1, borderRadius: 12 }}
            contentFit="cover"
            cachePolicy={IMAGE_CACHE_POLICY}
            transition={0}
          />
        </TouchableOpacity>
      ))}
    </View>
  );
}

// Three Images Grid: Left large, right stacked (Twitter-style)
function ThreeImagesGrid({
  urls,
  onImagePress,
}: {
  urls: string[];
  onImagePress: (url: string) => void;
}) {
  const gridHeight = 220;

  return (
    <View className="flex-row rounded-xl overflow-hidden" style={{ height: gridHeight }}>
      {/* Left large image */}
      <TouchableOpacity
        className="flex-1 mr-0.5"
        onPress={() => onImagePress(urls[0])}
        activeOpacity={0.9}
      >
        <Image
          recyclingKey={urls[0]}
          source={{ uri: urls[0] }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          cachePolicy={IMAGE_CACHE_POLICY}
          transition={0}
        />
      </TouchableOpacity>

      {/* Right stacked column */}
      <View className="flex-1 ml-0.5">
        <TouchableOpacity
          className="flex-1 mb-0.5"
          onPress={() => onImagePress(urls[1])}
          activeOpacity={0.9}
        >
          <Image
            recyclingKey={urls[1]}
            source={{ uri: urls[1] }}
            style={{ width: "100%", height: "100%" }}
            contentFit="cover"
            cachePolicy={IMAGE_CACHE_POLICY}
            transition={0}
          />
        </TouchableOpacity>
        <TouchableOpacity
          className="flex-1 mt-0.5"
          onPress={() => onImagePress(urls[2])}
          activeOpacity={0.9}
        >
          <Image
            recyclingKey={urls[2]}
            source={{ uri: urls[2] }}
            style={{ width: "100%", height: "100%" }}
            contentFit="cover"
            cachePolicy={IMAGE_CACHE_POLICY}
            transition={0}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}

// Four+ Images Grid: 2x2 with "+N" overlay (Twitter-style)
function FourPlusImagesGrid({
  urls,
  onImagePress,
}: {
  urls: string[];
  onImagePress: (url: string) => void;
}) {
  const remainingCount = urls.length - 4;
  const GAP = 4; // 4px gap to match gap-1 in starter
  const containerWidth = SCREEN_WIDTH - 48; // Account for padding
  const imageWidth = (containerWidth - GAP) / 2; // Each image takes half width minus gap
  const imageHeight = imageWidth * (9 / 16); // 16:9 aspect ratio (aspect-video)

  return (
    <View
      className="rounded-xl overflow-hidden"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        width: containerWidth,
      }}
    >
      {urls.slice(0, 4).map((url, index) => (
        <TouchableOpacity
          key={index}
          onPress={() => onImagePress(url)}
          activeOpacity={0.9}
          style={{
            width: imageWidth,
            height: imageHeight,
            marginRight: index % 2 === 0 ? GAP : 0,
            marginBottom: index < 2 ? GAP : 0,
          }}
        >
          <Image
            recyclingKey={url}
            source={{ uri: url }}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
            cachePolicy={IMAGE_CACHE_POLICY}
            transition={0}
          />
          {/* "+N more" overlay on last visible image */}
          {index === 3 && remainingCount > 0 && (
            <View
              className="absolute inset-0 bg-black/60 items-center justify-center"
              pointerEvents="none"
            >
              <Text className="text-white text-2xl font-bold">+{remainingCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      ))}
    </View>
  );
}

// Main MediaGrid Component
export default function MediaGrid({ mediaUrls, fileMetaById, isVisible = true }: MediaGridProps) {
  const [resolvedMedia, setResolvedMedia] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null); // Now tracks index for swiping
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());

  useEffect(() => {
    let isMounted = true;

    async function resolveMedia() {
      if (!mediaUrls || mediaUrls.length === 0) {
        if (isMounted) {
          setResolvedMedia([]);
          setLoading(false);
        }
        return;
      }

      try {
        const resolved = await Promise.all(
          mediaUrls.map(async (item) => {
            // Check if it's a URL (Legacy support)
            if (item.includes("http") || item.includes("/")) {
              const finalUrl = getEmulatorUrl(item);
              const isVideo = isVideoUrl(finalUrl);
              console.log('Resolving Legacy Media:', { original: item, resolved: finalUrl });

              return {
                url: finalUrl,
                previewUrl: finalUrl, // Legacy URLs use same URL for preview (no optimization available)
                fullUrl: finalUrl,
                thumbnailUrl: undefined, // Legacy URLs don't have server-side thumbnails
                isImage: isImageUrl(finalUrl),
                isVideo: isVideo,
                name: getFileName(finalUrl),
                type: "legacy",
              };
            }

            // It's an ID
            try {
              // Generate URL using the mobile SDK (getFileViewURL returns URL object, not string)
              const fileViewUrl = storage.getFileViewURL(FEED_BUCKET_ID, item);
              // Appwrite SDK may return a URL object instead of a string
              const rawUrl =
                typeof fileViewUrl === 'string'
                  ? fileViewUrl
                  : (fileViewUrl as any)?.href ?? String(fileViewUrl);
              const finalUrl = getEmulatorUrl(rawUrl);

              console.log('Resolving ID Media:', { id: item, original: rawUrl, resolved: finalUrl });

              // Use pre-fetched metadata from fileMetaById (batched via storage.listFiles upstream)
              // Falls back to "assume image" if metadata is not available
              let isImage = true;
              let isVideo = false;
              let name = "File";

              const meta = fileMetaById?.[item];
              if (meta?.name) name = meta.name;

              const mimeType = meta?.mimeType ?? "";
              if (mimeType) {
                const imageMimeTypes = [
                  "image/jpeg",
                  "image/png",
                  "image/gif",
                  "image/webp",
                  "image/svg+xml",
                  "image/bmp",
                ];
                const videoMimeTypes = [
                  "video/mp4",
                  "video/webm",
                  "video/ogg",
                  "video/quicktime",
                  "video/x-msvideo",
                  "video/x-matroska",
                ];
                isImage = imageMimeTypes.some((type) => mimeType.includes(type));
                isVideo = videoMimeTypes.some((type) => mimeType.includes(type));
              }

              // Construct thumbnail URL for videos from the thumbnails bucket
              // Assumes an Appwrite Function generates thumbnails with the same file ID
              let thumbnailUrl: string | undefined;
              if (isVideo) {
                try {
                  const thumbnailViewUrl = storage.getFilePreviewURL(THUMBNAILS_BUCKET_ID, item);
                  // Appwrite SDK should return a URL string now
                  const rawThumbnailUrl =
                    typeof thumbnailViewUrl === 'string'
                      ? thumbnailViewUrl
                      : (thumbnailViewUrl as any)?.href ?? String(thumbnailViewUrl);
                  thumbnailUrl = getEmulatorUrl(rawThumbnailUrl);
                  console.log('Resolved Video Thumbnail:', { id: item, thumbnailUrl });
                } catch (e) {
                  console.log('Failed to construct thumbnail URL, will show placeholder', e);
                }
              }

              // Generate optimized preview URL for images (reduces bandwidth in grid view)
              let previewUrl = finalUrl;
              if (isImage) {
                try {
                  const previewViewUrl = storage.getFilePreviewURL(
                    FEED_BUCKET_ID,
                    item,
                    400,      // width
                    400,      // height
                    undefined, // gravity
                    80        // quality
                  );
                  const rawPreviewUrl =
                    typeof previewViewUrl === 'string'
                      ? previewViewUrl
                      : (previewViewUrl as any)?.href ?? String(previewViewUrl);
                  previewUrl = getEmulatorUrl(rawPreviewUrl);
                  console.log('Resolved Image Preview:', { id: item, previewUrl });
                } catch (e) {
                  console.log('Failed to construct preview URL, using full URL', e);
                }
              }

              return {
                url: finalUrl,
                previewUrl: previewUrl, // Optimized thumbnail for grid display
                fullUrl: finalUrl,      // Full quality for Lightbox/Download
                thumbnailUrl: thumbnailUrl,
                isImage: isImage,
                isVideo: isVideo,
                name: name,
                id: item,
              };
            } catch (error) {
              console.error("Failed to resolve media ID:", item, error);
              return null;
            }
          })
        );

        if (isMounted) {
          setResolvedMedia(resolved.filter(Boolean));
          setLoading(false);
        }
      } catch (err) {
        console.error("Media Resolution Failed:", err);
        if (isMounted) setLoading(false);
      }
    }

    resolveMedia();

    return () => {
      isMounted = false;
    };
  }, [mediaUrls]);

  // Separate images, videos, and files
  // Memoized to reduce prop churn when isVisible changes during scroll
  // IMPORTANT: These hooks must be called before any early returns (React hooks rules)
  // For images: use previewUrl for grid display, fullUrl for Lightbox
  const images = useMemo(() => resolvedMedia
    .filter((m) => m.isImage && !failedImages.has(m.previewUrl || m.url))
    .map((m) => ({
      previewUrl: m.previewUrl || m.url,  // Optimized thumbnail for grid
      fullUrl: m.fullUrl || m.url,        // Full quality for Lightbox
    })), [resolvedMedia, failedImages]);

  const videos = useMemo(() => resolvedMedia
    .filter((m) => m.isVideo)
    .map((m) => ({ id: m.id, url: m.url, thumbnailUrl: m.thumbnailUrl })), [resolvedMedia]);

  const files = useMemo(() => resolvedMedia.filter(
    (m) => !m.isImage && !m.isVideo || failedImages.has(m.previewUrl || m.url)
  ), [resolvedMedia, failedImages]);

  // Early returns after all hooks have been called
  if (loading) {
    return <ActivityIndicator size="small" color="#5eb3f8" />;
  }

  if (!resolvedMedia || resolvedMedia.length === 0) {
    return null;
  }

  // Now opens lightbox at specific index for swiping support
  const handleImagePress = (index: number) => {
    setLightboxIndex(index);
  };

  const handleImageError = (url: string) => {
    setFailedImages((prev) => new Set([...prev, url]));
  };

  // Render image grid based on count (Twitter-style layouts)
  // Images now have { previewUrl, fullUrl } structure
  // Now passes index instead of URL for swipeable lightbox
  const renderImageGrid = () => {
    const count = images.length;
    const previewUrls = images.map((img) => img.previewUrl);

    if (count === 0) return null;

    if (count === 1) {
      return (
        <SingleImage url={images[0].previewUrl} onPress={() => handleImagePress(0)} />
      );
    }

    if (count === 2) {
      return <TwoImagesGrid urls={previewUrls} onImagePress={(previewUrl) => {
        const index = images.findIndex((i) => i.previewUrl === previewUrl);
        handleImagePress(index >= 0 ? index : 0);
      }} />;
    }

    if (count === 3) {
      return <ThreeImagesGrid urls={previewUrls} onImagePress={(previewUrl) => {
        const index = images.findIndex((i) => i.previewUrl === previewUrl);
        handleImagePress(index >= 0 ? index : 0);
      }} />;
    }

    // 4+ images
    return <FourPlusImagesGrid urls={previewUrls} onImagePress={(previewUrl) => {
      const index = images.findIndex((i) => i.previewUrl === previewUrl);
      handleImagePress(index >= 0 ? index : 0);
    }} />;
  };

  return (
    <View className="mt-3">
      {/* Render Videos */}
      {videos.length > 0 && (
        <View className="mb-3">
          {videos.map((video) => (
            <VideoPlayer key={video.id ?? video.url} url={video.url} posterUri={video.thumbnailUrl} isVisible={isVisible} />
          ))}
        </View>
      )}

      {/* Render Image Grid */}
      {renderImageGrid()}

      {/* Render Files List */}
      {files.length > 0 && (
        <View className="mt-3">
          {files.map((file, index) => (
            <FileCard key={`file-${index}`} url={file.url} />
          ))}
        </View>
      )}

      {/* Lightbox - Now supports swiping between images */}
      <Lightbox
        visible={lightboxIndex !== null}
        images={images}
        initialIndex={lightboxIndex ?? 0}
        onClose={() => setLightboxIndex(null)}
      />
    </View>
  );
}
