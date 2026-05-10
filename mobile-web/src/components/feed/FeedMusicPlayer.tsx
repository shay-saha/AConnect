"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { account, databases, Query, storage } from "@/lib/appwrite";
import {
  DATABASE_ID,
  MUSIC_METADATA_COLLECTION_ID,
  THUMBNAILS_BUCKET_ID,
} from "@/lib/collections";
import {
  findCurrentLyricIndex,
  formatMediaTime,
  parseLyrics,
} from "@/components/feed/musicLyrics";

type FeedMusicPlayerProps = {
  mediaId: string;
  audioSrc: string;
  fileName?: string;
  fileMimeType?: string;
  metadataDocumentId?: string | null;
};

type MusicMetadata = {
  title: string;
  artist: string | null;
  duration: number | null;
  lyrics: string | null;
  coverArtId: string | null;
};

const fallbackTitleFromFileName = (value: string | undefined): string => {
  const fileName = String(value || "").trim();
  if (!fileName) return "Music Track";
  const withoutExt = fileName.replace(/\.[^.]+$/, "");
  return withoutExt || fileName;
};

const resolveCoverArtUrl = (coverArtId: string | null): string => {
  if (!coverArtId || !THUMBNAILS_BUCKET_ID) return "";
  try {
    return storage.getFileView(THUMBNAILS_BUCKET_ID, coverArtId).toString();
  } catch {
    return "";
  }
};

const isAudioMimeType = (value: string | undefined): boolean =>
  String(value || "").toLowerCase().startsWith("audio/");

const clamp = (value: number, min: number, max: number): number => {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
};

export default function FeedMusicPlayer({
  mediaId,
  audioSrc,
  fileName,
  fileMimeType,
  metadataDocumentId,
}: FeedMusicPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const lyricLineRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const pendingPlayAfterRecoverRef = useRef(false);
  const playRequestedRef = useRef(false);
  const audioFallbackAttemptedRef = useRef(false);

  const [metadata, setMetadata] = useState<MusicMetadata>({
    title: fallbackTitleFromFileName(fileName),
    artist: null,
    duration: null,
    lyrics: null,
    coverArtId: null,
  });
  const [loadingMetadata, setLoadingMetadata] = useState(false);

  const [resolvedAudioSrc, setResolvedAudioSrc] = useState(audioSrc);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setResolvedAudioSrc(audioSrc);
    audioFallbackAttemptedRef.current = false;
    setAudioError(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    pendingPlayAfterRecoverRef.current = false;
    playRequestedRef.current = false;
  }, [audioSrc]);

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const collectionId = MUSIC_METADATA_COLLECTION_ID || "music_metadata";
    if (!collectionId || !DATABASE_ID) {
      setMetadata({
        title: fallbackTitleFromFileName(fileName),
        artist: null,
        duration: null,
        lyrics: null,
        coverArtId: null,
      });
      setLoadingMetadata(false);
      return;
    }

    let mounted = true;
    const applyDoc = (
      doc: {
        title?: string;
        artist?: string | null;
        duration?: number | null;
        lyrics?: string | null;
        coverArtId?: string | null;
      } | null
    ) => {
      if (!mounted) return;
      if (!doc) {
        setMetadata({
          title: fallbackTitleFromFileName(fileName),
          artist: null,
          duration: null,
          lyrics: null,
          coverArtId: null,
        });
        return;
      }
      setMetadata({
        title: String(doc.title || "").trim() || fallbackTitleFromFileName(fileName),
        artist: doc.artist || null,
        duration: typeof doc.duration === "number" && doc.duration > 0 ? doc.duration : null,
        lyrics: doc.lyrics || null,
        coverArtId: doc.coverArtId || null,
      });
    };

    const load = async () => {
      setLoadingMetadata(true);
      try {
        const docCandidates = Array.from(new Set([metadataDocumentId || "", mediaId || ""]))
          .map((candidate) => candidate.trim())
          .filter(
            (candidate) => candidate && !candidate.includes("/") && !candidate.includes(":")
          );

        for (const candidate of docCandidates) {
          try {
            const doc = (await databases.getDocument(
              DATABASE_ID,
              collectionId,
              candidate
            )) as {
              title?: string;
              artist?: string | null;
              duration?: number | null;
              lyrics?: string | null;
              coverArtId?: string | null;
            };
            applyDoc(doc);
            return;
          } catch {
            // Continue to next lookup strategy.
          }
        }

        try {
          const response = await databases.listDocuments(DATABASE_ID, collectionId, [
            Query.equal("fileId", mediaId),
            Query.limit(1),
          ]);
          const first = response.documents?.[0] as
            | {
                title?: string;
                artist?: string | null;
                duration?: number | null;
                lyrics?: string | null;
                coverArtId?: string | null;
              }
            | undefined;
          applyDoc(first || null);
        } catch {
          applyDoc(null);
        }
      } finally {
        if (mounted) {
          setLoadingMetadata(false);
        }
      }
    };

    void load();

    return () => {
      mounted = false;
    };
  }, [metadataDocumentId, mediaId, fileName]);

  const attemptPlayWithRetry = async (
    audio: HTMLAudioElement,
    maxRetries: number
  ): Promise<boolean> => {
    let attemptsLeft = maxRetries;
    while (attemptsLeft >= 0) {
      try {
        await audio.play();
        pendingPlayAfterRecoverRef.current = false;
        setIsBuffering(false);
        return true;
      } catch {
        if (!playRequestedRef.current) {
          pendingPlayAfterRecoverRef.current = false;
          setIsBuffering(false);
          return false;
        }
        if (attemptsLeft === 0) {
          return false;
        }
        attemptsLeft -= 1;
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
    }
    return false;
  };

  const recoverAudioSource = async (shouldPlayAfterRecover: boolean): Promise<boolean> => {
    if (audioFallbackAttemptedRef.current) {
      // If recovery is already in-flight/done, still preserve/upgrade play intent.
      if (shouldPlayAfterRecover) {
        pendingPlayAfterRecoverRef.current = true;
        const audio = audioRef.current;
        if (audio) {
          const replayed = await attemptPlayWithRetry(audio, 2);
          if (replayed) return true;
        }
      }
      return false;
    }
    audioFallbackAttemptedRef.current = true;
    pendingPlayAfterRecoverRef.current = shouldPlayAfterRecover;

    try {
      let response = await fetch(audioSrc, { credentials: "include" });
      if (!response.ok) {
        const jwt = await account.createJWT();
        response = await fetch(audioSrc, {
          headers: {
            "X-Appwrite-JWT": jwt.jwt,
          },
        });
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const blob = await response.blob();
      if (!blob || blob.size === 0) {
        throw new Error("empty audio response");
      }

      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
      const blobUrl = URL.createObjectURL(blob);
      blobUrlRef.current = blobUrl;
      const audio = audioRef.current;
      const userAgent =
        typeof window !== "undefined" ? window.navigator.userAgent.toLowerCase() : "";
      const isJsdom = userAgent.includes("jsdom");
      if (audio) {
        audio.src = blobUrl;
        if (!isJsdom) {
          audio.load();
        }
      }
      setResolvedAudioSrc(blobUrl);
      setAudioError(null);

      if (shouldPlayAfterRecover && audio) {
        await attemptPlayWithRetry(audio, 3);
      }
      return true;
    } catch {
      pendingPlayAfterRecoverRef.current = false;
      setAudioError("This audio cannot be played in web. Please use your mobile app.");
      return false;
    }
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
    };
    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const handlePlay = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const handlePause = () => {
      setIsPlaying(false);
      setIsBuffering(false);
    };
    const handleWaiting = () => {
      setIsBuffering(true);
    };
    const handleCanPlay = () => {
      setIsBuffering(false);
      if (!pendingPlayAfterRecoverRef.current) return;
      void attemptPlayWithRetry(audio, 1);
    };
    const handleEnded = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setCurrentTime(0);
      playRequestedRef.current = false;
    };
    const handleError = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      if (audioFallbackAttemptedRef.current) {
        setAudioError("This audio cannot be played in web. Please use your mobile app.");
        return;
      }
      // If the user tapped play, keep that intent so recovered source autoplays.
      void recoverAudioSource(playRequestedRef.current);
    };

    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("durationchange", handleLoadedMetadata);
    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("waiting", handleWaiting);
    audio.addEventListener("canplay", handleCanPlay);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("durationchange", handleLoadedMetadata);
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("waiting", handleWaiting);
      audio.removeEventListener("canplay", handleCanPlay);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
    };
  }, [resolvedAudioSrc]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const userAgent =
      typeof window !== "undefined" ? window.navigator.userAgent.toLowerCase() : "";
    if (userAgent.includes("jsdom")) return;
    audio.load();
  }, [resolvedAudioSrc]);

  const togglePlayPause = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    setAudioError(null);
    if (isPlaying) {
      playRequestedRef.current = false;
      pendingPlayAfterRecoverRef.current = false;
      audio.pause();
      return;
    }

    playRequestedRef.current = true;
    setIsBuffering(true);

    const shouldPrimeRecoveredSource =
      !audioFallbackAttemptedRef.current &&
      !resolvedAudioSrc.startsWith("blob:") &&
      !resolvedAudioSrc.startsWith("data:");

    if (shouldPrimeRecoveredSource) {
      const recovered = await recoverAudioSource(true);
      if (recovered) return;
    }

    try {
      await audio.play();
    } catch {
      const recovered = await recoverAudioSource(true);
      if (!recovered) {
        setIsBuffering(false);
      }
    }
  };

  const onSeekChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    if (!audio) return;
    const nextTime = clamp(Number(event.target.value), 0, displayDuration || 0);
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const lyrics = useMemo(() => parseLyrics(metadata.lyrics), [metadata.lyrics]);
  const activeLyricIndex = useMemo(
    () => findCurrentLyricIndex(lyrics, currentTime),
    [lyrics, currentTime]
  );
  const displayDuration = duration > 0 ? duration : metadata.duration || 0;
  const safeCurrentTime = clamp(currentTime, 0, displayDuration || 0);
  const coverArtUrl = useMemo(
    () => resolveCoverArtUrl(metadata.coverArtId),
    [metadata.coverArtId]
  );
  const sourceType = isAudioMimeType(fileMimeType) ? fileMimeType : undefined;

  useEffect(() => {
    if (activeLyricIndex < 0) return;
    lyricLineRefs.current[activeLyricIndex]?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  }, [activeLyricIndex]);

  return (
    <article
      style={{
        marginTop: 10,
        background: "#01294D",
        border: "1px solid rgba(94,179,248,0.35)",
        borderRadius: 12,
        padding: 10,
        display: "grid",
        gap: 9,
      }}
      data-testid={`feed-music-player-${mediaId}`}
    >
      <header style={{ display: "grid", gridTemplateColumns: "52px 1fr", gap: 10 }}>
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 10,
            overflow: "hidden",
            background: "#0a1628",
            border: "1px solid rgba(255,255,255,0.14)",
            display: "grid",
            placeItems: "center",
            color: "#5eb3f8",
            fontSize: 22,
          }}
          aria-hidden
        >
          {coverArtUrl ? (
            <img
              src={coverArtUrl}
              alt={`${metadata.title} cover art`}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          ) : (
            "M"
          )}
        </div>

        <div style={{ minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              color: "white",
              fontSize: 16,
              fontWeight: 600,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {metadata.title}
          </p>
          <p
            style={{
              margin: "2px 0 0 0",
              color: "#cbd5e1",
              fontSize: 12,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {metadata.artist || "Unknown Artist"}
          </p>
          <p style={{ margin: "2px 0 0 0", color: "#94a3b8", fontSize: 11 }}>
            {formatMediaTime(safeCurrentTime)} / {formatMediaTime(displayDuration)}
          </p>
        </div>
      </header>

      <audio ref={audioRef} preload="metadata" style={{ display: "none" }}>
        <source src={resolvedAudioSrc} type={sourceType} />
      </audio>

      <section
        style={{
          background: "#0a1628",
          border: "1px solid rgba(255,255,255,0.12)",
          borderRadius: 20,
          padding: "8px 10px",
          display: "grid",
          gap: 8,
        }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 10, alignItems: "center" }}>
          <button
            type="button"
            onClick={() => void togglePlayPause()}
            style={{
              width: 38,
              height: 38,
              borderRadius: 999,
              border: "none",
              background: "#22a8f0",
              color: "white",
              cursor: "pointer",
              display: "grid",
              placeItems: "center",
            }}
            aria-label={isPlaying ? "Pause audio" : "Play audio"}
          >
            {isPlaying ? (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                <rect x="2" y="1.5" width="3.5" height="11" rx="1" fill="white" />
                <rect x="8.5" y="1.5" width="3.5" height="11" rx="1" fill="white" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                <path d="M3 2.2L11.2 7L3 11.8V2.2Z" fill="white" />
              </svg>
            )}
          </button>

          <div style={{ minWidth: 0 }}>
            <input
              type="range"
              min={0}
              max={displayDuration || 0}
              step={0.1}
              value={safeCurrentTime}
              onChange={onSeekChange}
              aria-label="Seek audio"
              style={{ width: "100%", accentColor: "#5eb3f8" }}
            />
            <p style={{ margin: "2px 0 0 0", fontSize: 11, color: "#94a3b8" }}>
              {formatMediaTime(safeCurrentTime)} / {formatMediaTime(displayDuration)}
            </p>
          </div>
        </div>

        {isBuffering ? (
          <p style={{ margin: 0, color: "#94a3b8", fontSize: 12 }}>Buffering audio...</p>
        ) : null}
      </section>

      {audioError ? (
        <p style={{ margin: 0, color: "#fecaca", fontSize: 12 }}>{audioError}</p>
      ) : null}

      <section
        style={{
          background: "rgba(5,12,25,0.72)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 10,
          padding: "8px 9px",
          maxHeight: 132,
          overflowY: "auto",
        }}
      >
        {loadingMetadata ? (
          <p style={{ margin: 0, color: "#94a3b8", fontSize: 12 }}>Loading lyrics...</p>
        ) : lyrics.length === 0 ? (
          <p style={{ margin: 0, color: "#94a3b8", fontSize: 12 }}>No lyrics available.</p>
        ) : (
          lyrics.map((line, index) => {
            const active = index === activeLyricIndex;
            return (
              <p
                key={`${line.timeSeconds}-${line.text}-${index}`}
                ref={(node) => {
                  lyricLineRefs.current[index] = node;
                }}
                style={{
                  margin: `0 0 ${index === lyrics.length - 1 ? 0 : 6}px 0`,
                  color: active ? "#ffffff" : "#94a3b8",
                  fontSize: active ? 13 : 12,
                  fontWeight: active ? 600 : 400,
                  lineHeight: 1.35,
                  whiteSpace: "pre-line",
                }}
              >
                {line.text}
              </p>
            );
          })
        )}
      </section>
    </article>
  );
}
