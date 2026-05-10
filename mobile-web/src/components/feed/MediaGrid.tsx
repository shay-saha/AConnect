"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FeedMusicPlayer from "@/components/feed/FeedMusicPlayer";
import {
  getHiddenImageCount,
  getImageGridLayout,
  getVisibleImageCount,
} from "@/components/feed/mediaGridLayout";
import {
  classifyPostMedia,
  type FileMetaById,
} from "@/components/feed/postMediaClassifier";
import { storage } from "@/lib/appwrite";
import { FEED_BUCKET_ID, THUMBNAILS_BUCKET_ID } from "@/lib/collections";

type MediaGridProps = {
  mediaUrls: string[];
  fileMetaById: FileMetaById;
};

type MediaItem = {
  id: string;
  src: string;
  name: string;
  mimeType?: string;
  isExternalUrl: boolean;
};

const isExternalUrl = (value: string): boolean =>
  value.startsWith("http://") || value.startsWith("https://");

const resolveMediaUrl = (mediaId: string): string => {
  if (isExternalUrl(mediaId)) return mediaId;
  if (!FEED_BUCKET_ID) return "";
  try {
    return storage.getFileView(FEED_BUCKET_ID, mediaId).toString();
  } catch {
    return "";
  }
};

const resolveVideoPosterUrl = (mediaId: string): string => {
  if (isExternalUrl(mediaId)) return "";
  if (THUMBNAILS_BUCKET_ID) {
    try {
      return storage.getFileView(THUMBNAILS_BUCKET_ID, mediaId).toString();
    } catch {
      // Fall through to feed preview fallback.
    }
  }
  if (!FEED_BUCKET_ID) return "";
  try {
    return storage.getFilePreview(FEED_BUCKET_ID, mediaId, 640, 360, undefined, 70).toString();
  } catch {
    return "";
  }
};

const toMediaItems = (ids: string[], fileMetaById: FileMetaById): MediaItem[] =>
  ids
    .map((id) => {
      const src = resolveMediaUrl(id);
      return {
        id,
        src,
        name: fileMetaById[id]?.name || id,
        mimeType: fileMetaById[id]?.mimeType,
        isExternalUrl: isExternalUrl(id),
      };
    })
    .filter((item) => item.src);

const imageTileStyle: React.CSSProperties = {
  position: "relative",
  overflow: "hidden",
  borderRadius: 12,
  border: "1px solid rgba(255,255,255,0.08)",
  background: "#0a1628",
};

export default function MediaGrid({ mediaUrls, fileMetaById }: MediaGridProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState<number | null>(null);
  const [visible, setVisible] = useState(true);
  const [brokenPosterIds, setBrokenPosterIds] = useState<Record<string, true>>({});

  const classified = useMemo(
    () => classifyPostMedia(mediaUrls, fileMetaById),
    [mediaUrls, fileMetaById]
  );

  const imageItems = useMemo(
    () => toMediaItems(classified.imageFiles, fileMetaById),
    [classified.imageFiles, fileMetaById]
  );
  const videoItems = useMemo(
    () => toMediaItems(classified.videoFiles, fileMetaById),
    [classified.videoFiles, fileMetaById]
  );
  const audioItems = useMemo(
    () => toMediaItems(classified.audioFiles, fileMetaById),
    [classified.audioFiles, fileMetaById]
  );
  const fileItems = useMemo(
    () => toMediaItems(classified.otherFiles, fileMetaById),
    [classified.otherFiles, fileMetaById]
  );

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const node = containerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        setVisible(entry.isIntersecting && entry.intersectionRatio >= 0.25);
      },
      { threshold: [0.25] }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) {
      setActiveVideoId(null);
    }
  }, [visible]);

  useEffect(() => {
    if (!activeVideoId) return;
    if (!videoItems.some((video) => video.id === activeVideoId)) {
      setActiveVideoId(null);
    }
  }, [activeVideoId, videoItems]);

  useEffect(() => {
    if (activeImageIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveImageIndex(null);
        return;
      }
      if (event.key === "ArrowLeft") {
        setActiveImageIndex((prev) => {
          if (prev === null) return prev;
          return prev > 0 ? prev - 1 : prev;
        });
        return;
      }
      if (event.key === "ArrowRight") {
        setActiveImageIndex((prev) => {
          if (prev === null) return prev;
          return prev < imageItems.length - 1 ? prev + 1 : prev;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeImageIndex, imageItems.length]);

  if (!mediaUrls || mediaUrls.length === 0) return null;

  const imageLayout = getImageGridLayout(imageItems.length);
  const visibleImageCount = getVisibleImageCount(imageItems.length);
  const hiddenImageCount = getHiddenImageCount(imageItems.length);

  const renderImage = (
    item: MediaItem,
    index: number,
    customStyle: React.CSSProperties,
    overlayLabel?: string
  ) => (
    <button
      key={item.id}
      type="button"
      onClick={() => setActiveImageIndex(index)}
      aria-label={`View image ${item.name || index + 1}`}
      style={{
        ...imageTileStyle,
        ...customStyle,
        border: "1px solid rgba(255,255,255,0.08)",
        padding: 0,
        margin: 0,
        cursor: "pointer",
      }}
    >
      <img
        src={item.src}
        alt={item.name || "Post image"}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
        }}
      />
      {overlayLabel ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "rgba(0,0,0,0.48)",
            color: "white",
            display: "grid",
            placeItems: "center",
            fontSize: 28,
            fontWeight: 700,
          }}
        >
          {overlayLabel}
        </div>
      ) : null}
    </button>
  );

  return (
    <div ref={containerRef} style={{ marginTop: 8, display: "grid", gap: 8 }}>
      {videoItems.map((video) => {
        const isActive = activeVideoId === video.id;
        const posterUrl = brokenPosterIds[video.id] ? "" : resolveVideoPosterUrl(video.id);

        return (
          <div
            key={video.id}
            style={{
              borderRadius: 12,
              border: "1px solid rgba(255,255,255,0.1)",
              background: "#0a1628",
              overflow: "hidden",
            }}
          >
            {isActive ? (
              <video
                controls
                autoPlay
                preload="metadata"
                src={video.src}
                style={{ width: "100%", aspectRatio: "16 / 9", display: "block" }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setActiveVideoId(video.id)}
                aria-label={`Play video ${video.name}`}
                style={{
                  border: "none",
                  width: "100%",
                  padding: 0,
                  margin: 0,
                  cursor: "pointer",
                  position: "relative",
                  display: "block",
                  background: "#0a1628",
                }}
              >
                {posterUrl ? (
                  <img
                    src={posterUrl}
                    alt={`${video.name} thumbnail`}
                    onError={() =>
                      setBrokenPosterIds((prev) => ({
                        ...prev,
                        [video.id]: true,
                      }))
                    }
                    style={{
                      width: "100%",
                      aspectRatio: "16 / 9",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: "100%",
                      aspectRatio: "16 / 9",
                      background:
                        "linear-gradient(140deg, rgba(1,41,77,0.9) 0%, rgba(10,22,40,0.98) 100%)",
                    }}
                  />
                )}
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <span
                    style={{
                      width: 58,
                      height: 58,
                      borderRadius: 999,
                      background: "rgba(14,165,233,0.95)",
                      display: "grid",
                      placeItems: "center",
                      boxShadow: "0 8px 20px rgba(2, 132, 199, 0.35)",
                      border: "1px solid rgba(255,255,255,0.2)",
                    }}
                    aria-hidden
                  >
                    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
                      <path d="M7 4.8L17 11L7 17.2V4.8Z" fill="white" />
                    </svg>
                  </span>
                </div>
              </button>
            )}
          </div>
        );
      })}

      {imageLayout ? (
        <section style={{ display: "grid", gap: 4 }}>
          {imageLayout === "single" ? (
            renderImage(imageItems[0], 0, {
              width: "100%",
              aspectRatio: "4 / 3",
              maxHeight: 380,
            })
          ) : null}

          {imageLayout === "two" ? (
            <div style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
              {imageItems.slice(0, 2).map((item, index) =>
                renderImage(item, index, { width: "100%", aspectRatio: "1 / 1" })
              )}
            </div>
          ) : null}

          {imageLayout === "three" ? (
            <div
              style={{
                display: "grid",
                gap: 4,
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gridTemplateRows: "repeat(2, minmax(0, 1fr))",
                aspectRatio: "16 / 9",
              }}
            >
              {renderImage(imageItems[0], 0, {
                gridRow: "1 / span 2",
                width: "100%",
                height: "100%",
              })}
              {renderImage(imageItems[1], 1, { width: "100%", height: "100%" })}
              {renderImage(imageItems[2], 2, { width: "100%", height: "100%" })}
            </div>
          ) : null}

          {imageLayout === "fourPlus" ? (
            <div style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
              {imageItems.slice(0, visibleImageCount).map((item, index) =>
                renderImage(
                  item,
                  index,
                  { width: "100%", aspectRatio: "1 / 1" },
                  index === 3 && hiddenImageCount > 0 ? `+${hiddenImageCount}` : undefined
                )
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {activeImageIndex !== null && imageItems[activeImageIndex] ? (
        <div
          role="dialog"
          aria-label="Image viewer"
          aria-modal="true"
          onClick={() => setActiveImageIndex(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(0, 0, 0, 0.88)",
            display: "grid",
            placeItems: "center",
            padding: 14,
          }}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(920px, 100%)",
              maxHeight: "96vh",
              display: "grid",
              gap: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <p style={{ margin: 0, color: "#cbd5e1", fontSize: 13 }}>
                {activeImageIndex + 1} / {imageItems.length}
              </p>
              <button
                type="button"
                onClick={() => setActiveImageIndex(null)}
                style={{
                  border: "1px solid rgba(255,255,255,0.25)",
                  borderRadius: 999,
                  background: "rgba(5, 12, 25, 0.75)",
                  color: "white",
                  padding: "6px 10px",
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                Close
              </button>
            </div>

            <div
              style={{
                position: "relative",
                borderRadius: 12,
                overflow: "hidden",
                border: "1px solid rgba(255,255,255,0.16)",
                background: "#000814",
              }}
            >
              <img
                src={imageItems[activeImageIndex].src}
                alt={imageItems[activeImageIndex].name || "Image"}
                style={{
                  width: "100%",
                  maxHeight: "82vh",
                  objectFit: "contain",
                  display: "block",
                }}
              />

              <button
                type="button"
                aria-label="Previous image"
                disabled={activeImageIndex === 0}
                onClick={() =>
                  setActiveImageIndex((prev) => (prev && prev > 0 ? prev - 1 : prev))
                }
                style={{
                  position: "absolute",
                  top: "50%",
                  left: 10,
                  transform: "translateY(-50%)",
                  border: "none",
                  borderRadius: 999,
                  width: 34,
                  height: 34,
                  background: "rgba(5,12,25,0.75)",
                  color: activeImageIndex === 0 ? "#64748b" : "white",
                  cursor: activeImageIndex === 0 ? "not-allowed" : "pointer",
                }}
              >
                ‹
              </button>

              <button
                type="button"
                aria-label="Next image"
                disabled={activeImageIndex >= imageItems.length - 1}
                onClick={() =>
                  setActiveImageIndex((prev) =>
                    prev === null || prev >= imageItems.length - 1 ? prev : prev + 1
                  )
                }
                style={{
                  position: "absolute",
                  top: "50%",
                  right: 10,
                  transform: "translateY(-50%)",
                  border: "none",
                  borderRadius: 999,
                  width: 34,
                  height: 34,
                  background: "rgba(5,12,25,0.75)",
                  color:
                    activeImageIndex >= imageItems.length - 1 ? "#64748b" : "white",
                  cursor:
                    activeImageIndex >= imageItems.length - 1 ? "not-allowed" : "pointer",
                }}
              >
                ›
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {audioItems.map((audio) => (
        <FeedMusicPlayer
          key={audio.id}
          mediaId={audio.id}
          audioSrc={audio.src}
          fileName={audio.name}
          fileMimeType={audio.mimeType}
          metadataDocumentId={audio.isExternalUrl ? null : audio.id}
        />
      ))}

      {fileItems.length > 0 ? (
        <section style={{ display: "grid", gap: 8 }}>
          {fileItems.map((file) => (
            <a
              key={file.id}
              href={file.src}
              target="_blank"
              rel="noreferrer"
              style={{
                display: "inline-block",
                textDecoration: "none",
                background: "#0a1628",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 10,
                padding: 10,
                color: "#5eb3f8",
                fontSize: 13,
              }}
            >
              Open file: {file.name || file.id}
            </a>
          ))}
        </section>
      ) : null}
    </div>
  );
}
