import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  Alert,
  Platform,
  FlatList,
} from "react-native";
import {
  isFlacFile,
  parseLyrics,
  findCurrentLyricIndex,
  type LyricLine,
} from "./utils/musicPlayerHelpers";

/** Explain that FLAC playback is unavailable on iOS devices. */
function showFlacNotSupportedAlert() {
  Alert.alert(
    'Format Not Supported',
    'FLAC format is not supported on iOS. Please ask your administrator to convert to MP3 or AAC.',
    [{ text: 'OK', style: 'default' }]
  );
}
import { Audio, AVPlaybackStatus, AVPlaybackStatusSuccess } from "expo-av";
import { 
  storage, 
  databases, 
  DATABASE_ID, 
  FEED_BUCKET_ID, 
  THUMBNAILS_BUCKET_ID,
  MUSIC_METADATA_COLLECTION_ID 
} from "../lib/appwrite";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");

/** Render the primary play icon used by the music player controls. */
const PlayIcon = ({ size = 24, color = "#fff" }: { size?: number; color?: string }) => (
  <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <View style={{
      width: 0,
      height: 0,
      borderLeftWidth: size * 0.45,
      borderTopWidth: size * 0.35,
      borderBottomWidth: size * 0.35,
      borderLeftColor: color,
      borderTopColor: 'transparent',
      borderBottomColor: 'transparent',
      marginLeft: size * 0.1,
    }} />
  </View>
);

/** Render the primary pause icon used by the music player controls. */
const PauseIcon = ({ size = 24, color = "#fff" }: { size?: number; color?: string }) => (
  <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: size * 0.15 }}>
    <View style={{ width: size * 0.22, height: size * 0.6, backgroundColor: color, borderRadius: 2 }} />
    <View style={{ width: size * 0.22, height: size * 0.6, backgroundColor: color, borderRadius: 2 }} />
  </View>
);

/** Render the skip-back icon used to jump backward in the track. */
const SkipBackIcon = ({ size = 20, color = "#fff" }: { size?: number; color?: string }) => (
  <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
    <View style={{ width: size * 0.12, height: size * 0.5, backgroundColor: color, borderRadius: 1 }} />
    <View style={{
      width: 0,
      height: 0,
      borderRightWidth: size * 0.38,
      borderTopWidth: size * 0.3,
      borderBottomWidth: size * 0.3,
      borderRightColor: color,
      borderTopColor: 'transparent',
      borderBottomColor: 'transparent',
      marginLeft: 2,
    }} />
  </View>
);

/** Render the skip-forward icon used to jump ahead in the track. */
const SkipForwardIcon = ({ size = 20, color = "#fff" }: { size?: number; color?: string }) => (
  <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
    <View style={{
      width: 0,
      height: 0,
      borderLeftWidth: size * 0.38,
      borderTopWidth: size * 0.3,
      borderBottomWidth: size * 0.3,
      borderLeftColor: color,
      borderTopColor: 'transparent',
      borderBottomColor: 'transparent',
      marginRight: 2,
    }} />
    <View style={{ width: size * 0.12, height: size * 0.5, backgroundColor: color, borderRadius: 1 }} />
  </View>
);

/** Render the close icon used by the full-screen music player. */
const CloseIcon = ({ size = 18, color = "#94a3b8" }: { size?: number; color?: string }) => (
  <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color, fontSize: size, fontWeight: '300', marginTop: -2 }}>×</Text>
  </View>
);

interface MusicMetadata {
  fileId: string;
  title: string;
  artist: string | null;
  album: string | null;
  duration: number | null;
  lyrics: string | null;
  coverArtId: string | null;
}

interface MusicPlayerProps {
  fileId: string;
  bucketId?: string;
  isVisible?: boolean;
  onClose?: () => void;
  autoPlay?: boolean; // Auto-start playback when opened
  initialPosition?: number; // Resume from this position (in seconds)
  onPlaybackUpdate?: (state: { playing: boolean; position: number; duration: number }) => void; // Report state to parent
  fileName?: string | null; // File name for checking format support
}

export default function MusicPlayer({ 
  fileId, 
  bucketId = FEED_BUCKET_ID,
  isVisible = true,
  onClose,
  autoPlay = false,
  initialPosition = 0,
  onPlaybackUpdate,
  fileName,
}: MusicPlayerProps) {
  const [metadata, setMetadata] = useState<MusicMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(initialPosition);
  const [duration, setDuration] = useState(0);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [currentLyricIndex, setCurrentLyricIndex] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [seekBarWidth, setSeekBarWidth] = useState(0);
  
  const soundRef = useRef<Audio.Sound | null>(null);
  const lyricsRef = useRef<LyricLine[]>([]); // Ref to avoid stale closure
  const lyricsListRef = useRef<FlatList<LyricLine> | null>(null);
  const positionUpdateInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasAutoPlayedRef = useRef(false); // Track if we've auto-played already
  const onPlaybackUpdateRef = useRef(onPlaybackUpdate); // Ref for callback
  const lastPositionRef = useRef(0); // Track last position for close callback
  const lastDurationRef = useRef(0); // Track last duration for close callback
  
  // Keep callback ref in sync
  useEffect(() => {
    onPlaybackUpdateRef.current = onPlaybackUpdate;
  }, [onPlaybackUpdate]);
  
  // Keep position/duration refs in sync for close callback
  useEffect(() => {
    lastPositionRef.current = position;
  }, [position]);
  
  useEffect(() => {
    lastDurationRef.current = duration;
  }, [duration]);

  // Keep lyricsRef in sync with lyrics state
  useEffect(() => {
    lyricsRef.current = lyrics;
  }, [lyrics]);

  /** Scroll the lyrics list so the active line stays near the center. */
  const scrollLyricsToIndex = useCallback((index: number) => {
    lyricsListRef.current?.scrollToIndex({
      index,
      animated: true,
      viewPosition: 0.5,
    });
  }, []);

  /** Recover from FlatList scroll misses by jumping near the target and retrying. */
  const handleLyricsScrollToIndexFailed = useCallback(
    (info: { index: number; highestMeasuredFrameIndex: number; averageItemLength: number }) => {
      // Fallback strategy recommended by RN docs: scroll close to the target and retry.
      lyricsListRef.current?.scrollToOffset({
        offset: info.averageItemLength * info.index,
        animated: true,
      });
      setTimeout(() => scrollLyricsToIndex(info.index), 150);
    },
    [scrollLyricsToIndex]
  );

  // Auto-scroll lyrics so the current line stays centered (karaoke-style)
  useEffect(() => {
    if (currentLyricIndex < 0 || lyrics.length === 0) return;
    scrollLyricsToIndex(currentLyricIndex);
  }, [currentLyricIndex, lyrics.length, scrollLyricsToIndex]);

  // Fetch metadata from database
  useEffect(() => {
    let mounted = true;
    
    async function fetchMetadata() {
      try {
        setLoading(true);
        setError(null);
        
        // Try to get metadata from database
        const doc = await databases.getDocument(
          DATABASE_ID,
          MUSIC_METADATA_COLLECTION_ID,
          fileId
        );
        
        if (mounted) {
          const meta: MusicMetadata = {
            fileId: doc.fileId,
            title: doc.title || 'Unknown Title',
            artist: doc.artist || null,
            album: doc.album || null,
            duration: doc.duration || null,
            lyrics: doc.lyrics || null,
            coverArtId: doc.coverArtId || null,
          };
          setMetadata(meta);
          
          // Parse lyrics
          const parsedLyrics = parseLyrics(meta.lyrics);
          console.log('[MusicPlayer] Parsed lyrics count:', parsedLyrics.length);
          if (parsedLyrics.length > 0) {
            console.log('[MusicPlayer] First lyric:', parsedLyrics[0]);
          }
          setLyrics(parsedLyrics);
          
          if (meta.duration) {
            setDuration(meta.duration);
          }
        }
      } catch (err: any) {
        console.warn('Failed to fetch music metadata:', err.message);
        // Use fallback metadata
        if (mounted) {
          setMetadata({
            fileId,
            title: 'Music Track',
            artist: null,
            album: null,
            duration: null,
            lyrics: null,
            coverArtId: null,
          });
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    
    fetchMetadata();
    return () => { mounted = false; };
  }, [fileId]);

  // Setup audio
  useEffect(() => {
    let mounted = true;
    hasAutoPlayedRef.current = false; // Reset on new setup
    
    async function setupAudio() {
      try {
        // Configure audio mode
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true,
          staysActiveInBackground: true,
          shouldDuckAndroid: true,
        });
        
        // Get file URL
        const fileUrl = storage.getFileViewURL(bucketId, fileId).toString();
        
        // Create and load sound
        const { sound, status } = await Audio.Sound.createAsync(
          { uri: fileUrl },
          { shouldPlay: false },
          onPlaybackStatusUpdate
        );
        
        if (mounted) {
          soundRef.current = sound;
          
          if (status.isLoaded && status.durationMillis) {
            setDuration(status.durationMillis / 1000);
          }
          
          // Seek to initial position if provided
          if (initialPosition > 0) {
            await sound.setPositionAsync(initialPosition * 1000);
          }
          
          // Auto-play if requested (only once)
          if (autoPlay && !hasAutoPlayedRef.current) {
            hasAutoPlayedRef.current = true;
            // Check for FLAC on iOS before auto-playing
            if (Platform.OS === 'ios' && isFlacFile(fileName)) {
              showFlacNotSupportedAlert();
            } else {
              await sound.playAsync();
            }
          }
        } else {
          // Component unmounted during load
          await sound.unloadAsync();
        }
      } catch (err: any) {
        console.error('Failed to setup audio:', err);
        if (mounted) {
          setError('Failed to load audio');
        }
      }
    }
    
    setupAudio();
    
    return () => {
      mounted = false;
      if (soundRef.current) {
        soundRef.current.unloadAsync();
        soundRef.current = null;
      }
      if (positionUpdateInterval.current) {
        clearInterval(positionUpdateInterval.current);
      }
    };
  }, [fileId, bucketId]);

  // Playback status update handler - uses lyricsRef to avoid stale closure
  const onPlaybackStatusUpdate = useCallback((status: AVPlaybackStatus) => {
    if (!status.isLoaded) return;
    
    const loadedStatus = status as AVPlaybackStatusSuccess;
    
    let dur = duration;
    if (loadedStatus.durationMillis) {
      dur = loadedStatus.durationMillis / 1000;
      setDuration(dur);
    }
    
    let pos = position;
    if (loadedStatus.positionMillis !== undefined) {
      pos = loadedStatus.positionMillis / 1000;
      setPosition(pos);
      
      // Update current lyric - use ref to always have current lyrics
      const idx = findCurrentLyricIndex(lyricsRef.current, pos);
      setCurrentLyricIndex(idx);
    }
    
    const isPlaying = loadedStatus.isPlaying;
    setPlaying(isPlaying);
    
    // Report state to parent
    if (onPlaybackUpdateRef.current) {
      onPlaybackUpdateRef.current({ playing: isPlaying, position: pos, duration: dur });
    }
    
    // Check if playback finished
    if (loadedStatus.didJustFinish) {
      setPlaying(false);
      setPosition(0);
      setCurrentLyricIndex(-1);
      if (onPlaybackUpdateRef.current) {
        onPlaybackUpdateRef.current({ playing: false, position: 0, duration: dur });
      }
    }
  }, []); // No dependencies - uses ref instead

  // Update the sound's callback when lyrics change (ensures ref is properly used)
  useEffect(() => {
    if (soundRef.current && lyrics.length > 0) {
      soundRef.current.setOnPlaybackStatusUpdate(onPlaybackStatusUpdate);
    }
  }, [lyrics, onPlaybackStatusUpdate]);



  // Toggle play/pause
  /** Toggle audio playback for the loaded track. */
  const togglePlay = async () => {
    if (!soundRef.current) return;
    
    // Check for FLAC on iOS
    if (Platform.OS === 'ios' && isFlacFile(fileName)) {
      showFlacNotSupportedAlert();
      return;
    }
    
    try {
      if (playing) {
        await soundRef.current.pauseAsync();
      } else {
        await soundRef.current.playAsync();
      }
    } catch (err) {
      console.error('Toggle play error:', err);
    }
  };

  // Handle close - send final paused state to parent before closing
  /** Notify the parent that playback has stopped before closing the player. */
  const handleClose = useCallback(() => {
    // Send final paused state so inline player updates immediately
    if (onPlaybackUpdateRef.current) {
      onPlaybackUpdateRef.current({
        playing: false,
        position: lastPositionRef.current,
        duration: lastDurationRef.current,
      });
    }
    onClose?.();
  }, [onClose]);

  // Seek to position
  /** Seek the loaded audio track to a new playback position in seconds. */
  const seekTo = async (seconds: number) => {
    if (!soundRef.current) return;
    
    try {
      await soundRef.current.setPositionAsync(seconds * 1000);
    } catch (err) {
      console.error('Seek error:', err);
    }
  };

  // Format time display
  /** Format a playback time in seconds into an `m:ss` display string. */
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Get cover art URL
  const coverArtUrl = metadata?.coverArtId 
    ? storage.getFileViewURL(THUMBNAILS_BUCKET_ID, metadata.coverArtId).toString()
    : null;

  if (!isVisible) return null;

  const cardHeight = SCREEN_HEIGHT * 0.75;

  if (loading) {
    return (
      <View className="bg-[#0a1628] rounded-2xl p-4 mx-4 mb-4" style={{ height: cardHeight }}>
        <View className="items-center justify-center py-8">
          <ActivityIndicator size="large" color="#5eb3f8" />
          <Text className="text-slate-400 text-sm mt-2">Loading music...</Text>
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View className="bg-[#0a1628] rounded-2xl p-4 mx-4 mb-4" style={{ height: cardHeight }}>
        <Text className="text-red-400 text-center py-4">{error}</Text>
      </View>
    );
  }

  const progress = duration > 0 ? (position / duration) * 100 : 0;
  const cardWidth = SCREEN_WIDTH - 32; // mx-4
  const coverSize = Math.min(cardWidth * 0.72, cardHeight * 0.34, 320);

  return (
    <View
      className="bg-[#0a1628] rounded-2xl overflow-hidden mx-4 mb-4 border border-white/10"
      style={{ height: cardHeight }}
    >
      {/* Header: Title / Artist + Close */}
      <View className="flex-row items-start justify-between px-4 pt-4 pb-2">
        <View className="flex-1 pr-3">
          <Text className="text-white font-bold text-lg" numberOfLines={1}>
            {metadata?.title || "Unknown Title"}
          </Text>
          <Text className="text-slate-400 text-sm" numberOfLines={1}>
            {metadata?.artist || "Unknown Artist"}
          </Text>
        </View>

        {onClose && (
          <TouchableOpacity
            onPress={handleClose}
            className="w-9 h-9 rounded-full bg-slate-800/60 items-center justify-center"
            activeOpacity={0.7}
          >
            <CloseIcon size={18} color="#94a3b8" />
          </TouchableOpacity>
        )}
      </View>

      {/* Main Content: Cover Art (top) + Lyrics (scroll) */}
      <View className="flex-1 px-4 pb-2">
        {/* Cover Art */}
        <View className="items-center">
          <View
            className="bg-[#01294D] rounded-xl overflow-hidden"
            style={{ width: coverSize, height: coverSize }}
          >
            {coverArtUrl ? (
              <Image
                source={{ uri: coverArtUrl }}
                style={{ width: coverSize, height: coverSize }}
                resizeMode="cover"
              />
            ) : (
              <View className="flex-1 items-center justify-center">
                <Text className="text-6xl">🎵</Text>
              </View>
            )}
          </View>
        </View>

        {/* Lyrics */}
        <View className="flex-1 items-center justify-center mt-4">
          {lyrics.length > 0 ? (
            <View style={{ width: "80%", flex: 1 }}>
              <FlatList
                ref={lyricsListRef}
                data={lyrics}
                keyExtractor={(item) => item.timeMs.toString()}
                showsVerticalScrollIndicator={false}
                onScrollToIndexFailed={handleLyricsScrollToIndexFailed}
                contentContainerStyle={{ paddingVertical: 28, alignItems: "center" }}
                renderItem={({ item, index }) => {
                  const isActive = index === currentLyricIndex;
                  return (
                    <View style={{ paddingVertical: 10, width: "100%", alignItems: "center" }}>
                      {!!item.original && (
                        <Text
                          className={
                            isActive
                              ? "text-[#5eb3f8] text-base font-medium"
                              : "text-slate-300 text-sm"
                          }
                          style={{ textAlign: "center" }}
                        >
                          {item.original}
                        </Text>
                      )}

                      {!!item.translation && (
                        <Text
                          className={isActive ? "text-[#5eb3f8] text-sm" : "text-slate-400 text-xs"}
                          style={{ textAlign: "center", marginTop: 4 }}
                        >
                          {item.translation}
                        </Text>
                      )}
                    </View>
                  );
                }}
              />
            </View>
          ) : (
            <View className="flex-1 items-center justify-center">
              <Text className="text-slate-500 text-sm italic">No lyrics available</Text>
            </View>
          )}
        </View>
      </View>

      {/* Progress Bar */}
      <View className="px-4 pb-2">
        <TouchableOpacity
          activeOpacity={0.8}
          onLayout={(e) => setSeekBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            // Calculate seek position from touch
            const { locationX } = e.nativeEvent;
            const progressBarWidth = seekBarWidth > 0 ? seekBarWidth : SCREEN_WIDTH - 64;
            const percentage = Math.max(0, Math.min(1, locationX / progressBarWidth));
            seekTo(percentage * duration);
          }}
        >
          <View className="h-1 bg-slate-700 rounded-full overflow-hidden">
            <View 
              className="h-full bg-[#5eb3f8] rounded-full"
              style={{ width: `${progress}%` }}
            />
          </View>
        </TouchableOpacity>
        
        {/* Time Display */}
        <View className="flex-row justify-between mt-1">
          <Text className="text-slate-500 text-xs">{formatTime(position)}</Text>
          <Text className="text-slate-500 text-xs">{formatTime(duration)}</Text>
        </View>
      </View>

      {/* Controls */}
      <View className="flex-row items-center justify-center pb-4 px-4">
        {/* Previous (skip back 10s) */}
        <TouchableOpacity
          onPress={() => seekTo(Math.max(0, position - 10))}
          className="w-12 h-12 rounded-full bg-slate-800/80 items-center justify-center mx-3"
          activeOpacity={0.7}
        >
          <SkipBackIcon size={22} color="#fff" />
        </TouchableOpacity>

        {/* Play/Pause */}
        <TouchableOpacity
          onPress={togglePlay}
          className="w-16 h-16 rounded-full bg-[#5eb3f8] items-center justify-center mx-4 shadow-lg"
          style={{ shadowColor: '#5eb3f8', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8 }}
          activeOpacity={0.8}
        >
          {playing ? <PauseIcon size={28} color="#fff" /> : <PlayIcon size={28} color="#fff" />}
        </TouchableOpacity>

        {/* Next (skip forward 10s) */}
        <TouchableOpacity
          onPress={() => seekTo(Math.min(duration, position + 10))}
          className="w-12 h-12 rounded-full bg-slate-800/80 items-center justify-center mx-3"
          activeOpacity={0.7}
        >
          <SkipForwardIcon size={22} color="#fff" />
        </TouchableOpacity>

      </View>
    </View>
  );
}

// Compact inline music player for feed posts (visual only - no audio playback)
// Actual playback happens in the full-screen MusicPlayer
export interface MusicPlayerInlineProps {
  fileId: string;
  bucketId?: string;
  isVisible?: boolean;
  // State from parent (synced with full-screen player)
  playing?: boolean;
  position?: number;
  duration?: number;
  // Callbacks
  onTapBlock?: () => void; // Tap anywhere on the block (open full-screen, don't auto-play)
  onTapPlayButton?: () => void; // Tap play button (open full-screen AND auto-play)
  fileName?: string | null; // File name for checking format support
}

/** Render the compact inline music player preview used inside feed posts. */
export function MusicPlayerInline({ 
  fileId, 
  bucketId = FEED_BUCKET_ID,
  isVisible = true,
  playing = false,
  position = 0,
  duration = 0,
  onTapBlock,
  onTapPlayButton,
  fileName,
}: MusicPlayerInlineProps) {
  const [metadata, setMetadata] = useState<MusicMetadata | null>(null);
  const [loading, setLoading] = useState(true);

  // Fetch metadata only (no audio setup)
  useEffect(() => {
    let mounted = true;
    
    async function fetchMetadata() {
      try {
        const doc = await databases.getDocument(
          DATABASE_ID,
          MUSIC_METADATA_COLLECTION_ID,
          fileId
        );
        
        if (mounted) {
          setMetadata({
            fileId: doc.fileId,
            title: doc.title || 'Unknown Title',
            artist: doc.artist || null,
            album: doc.album || null,
            duration: doc.duration || null,
            lyrics: doc.lyrics || null,
            coverArtId: doc.coverArtId || null,
          });
        }
      } catch {
        if (mounted) {
          setMetadata({
            fileId,
            title: 'Music Track',
            artist: null,
            album: null,
            duration: null,
            lyrics: null,
            coverArtId: null,
          });
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    
    fetchMetadata();
    return () => { mounted = false; };
  }, [fileId]);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const coverArtUrl = metadata?.coverArtId 
    ? storage.getFileViewURL(THUMBNAILS_BUCKET_ID, metadata.coverArtId).toString()
    : null;

  if (loading) {
    return (
      <View className="bg-[#01294D] rounded-xl p-3 flex-row items-center mt-3">
        <ActivityIndicator size="small" color="#5eb3f8" />
        <Text className="text-slate-400 text-sm ml-2">Loading...</Text>
      </View>
    );
  }

  // Use duration from props or metadata
  const displayDuration = duration > 0 ? duration : (metadata?.duration || 0);
  const progress = displayDuration > 0 ? (position / displayDuration) * 100 : 0;

  // Handle tap on the block - check for FLAC on iOS
  const handleTapBlock = () => {
    if (Platform.OS === 'ios' && isFlacFile(fileName)) {
      showFlacNotSupportedAlert();
      return;
    }
    onTapBlock?.();
  };

  // Handle tap on play button - check for FLAC on iOS
  const handleTapPlayButton = (e: any) => {
    e.stopPropagation();
    if (Platform.OS === 'ios' && isFlacFile(fileName)) {
      showFlacNotSupportedAlert();
      return;
    }
    onTapPlayButton?.();
  };

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={handleTapBlock}
      className="bg-[#01294D] rounded-xl p-3 mt-3"
    >
      <View className="flex-row items-center">
        {/* Mini Cover Art */}
        <View className="w-12 h-12 bg-slate-800 rounded-lg overflow-hidden">
          {coverArtUrl ? (
            <Image
              source={{ uri: coverArtUrl }}
              style={{ width: 48, height: 48 }}
              resizeMode="cover"
            />
          ) : (
            <View className="flex-1 items-center justify-center">
              <Text className="text-xl">🎵</Text>
            </View>
          )}
        </View>

        {/* Title & Artist */}
        <View className="flex-1 mx-3">
          <Text className="text-white font-medium text-sm" numberOfLines={1}>
            {metadata?.title || 'Unknown Title'}
          </Text>
          <Text className="text-slate-400 text-xs" numberOfLines={1}>
            {metadata?.artist || 'Unknown Artist'}
          </Text>
          
          {/* Mini Progress Bar */}
          <View className="h-1 bg-slate-700 rounded-full mt-1.5 overflow-hidden">
            <View 
              className="h-full bg-[#5eb3f8] rounded-full"
              style={{ width: `${progress}%` }}
            />
          </View>
          
          <Text className="text-slate-500 text-[10px] mt-0.5">
            {formatTime(position)} / {formatTime(displayDuration)}
          </Text>
        </View>

        {/* Play Button - visual only, triggers full-screen with auto-play */}
        <TouchableOpacity
          onPress={handleTapPlayButton}
          className="w-11 h-11 rounded-full bg-[#5eb3f8] items-center justify-center"
          style={{ shadowColor: '#5eb3f8', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4 }}
          activeOpacity={0.8}
        >
          {playing ? <PauseIcon size={20} color="#fff" /> : <PlayIcon size={20} color="#fff" />}
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}
