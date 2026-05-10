"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { storage } from "@/lib/appwrite";

const STORAGE_BUCKET_ID = process.env.NEXT_PUBLIC_STORAGE_BUCKET_ID || "media";

/**
 * Twitter-style Media Grid Component
 * Features:
 * - Smart grid layouts based on media count
 * - Lightbox modal for full-screen viewing
 * - Download button
 * - File attachments list
 */

/** Heuristically treat legacy URLs and Appwrite file-view links as images. */
function isImageUrl(url) {
  if (!url) return false;
  const imageExtensions = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp"];
  const lowerUrl = url.toLowerCase();
  return (
    imageExtensions.some((ext) => lowerUrl.includes(ext)) ||
    url.includes("/storage/") ||
    url.includes("getFileView")
  );
}

/** Detect common video formats when the media item is already a direct URL. */
function isVideoUrl(url) {
  if (!url) return false;
  const videoExtensions = [".mp4", ".webm", ".ogg", ".mov", ".avi", ".mkv"];
  const lowerUrl = url.toLowerCase();
  return videoExtensions.some((ext) => lowerUrl.includes(ext));
}

/** Pull a readable filename out of a URL for attachment labels and downloads. */
function getFilename(url) {
  try {
    const parts = url.split("/");
    return parts[parts.length - 1].split("?")[0] || "file";
  } catch {
    return "file";
  }
}

function FileIcon() {
  return (
    <svg
      className="w-5 h-5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
      />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg
      className="w-5 h-5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      className="w-6 h-6"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M6 18L18 6M6 6l12 12"
      />
    </svg>
  );
}

/** Render inline video media with native controls. */
function VideoPlayer({ url }) {
  return (
    <div className="rounded-xl overflow-hidden bg-black w-fit">
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="max-w-full max-h-[500px]"
        style={{ display: 'block' }}
      >
        Your browser does not support the video tag.
      </video>
    </div>
  );
}

/**  Show a full-screen image preview with close and download actions. */
function Lightbox({ image, onClose, onDownload }) {
  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
      onClick={handleBackdropClick}
    >
      <button
        onClick={onClose}
        className="absolute top-4 left-4 p-2 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors"
        aria-label="Close"
      >
        <CloseIcon />
      </button>
      <button
        onClick={() => onDownload(image)}
        className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors flex items-center gap-2"
        aria-label="Download"
      >
        <DownloadIcon />
        <span className="text-sm">Download</span>
      </button>
      <div className="relative w-full h-full max-w-[90vw] max-h-[90vh]">
        <Image
          src={image}
          alt="Full size preview"
          fill
          className="object-contain rounded-lg"
          sizes="90vw"
          priority
        />
      </div>
    </div>
  );
}

/** Main MediaGrid Component */
export default function MediaGrid({ mediaUrls = [] }) {
  const [resolvedMedia, setResolvedMedia] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [failedImages, setFailedImages] = useState(new Set());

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
            if (item.includes("http") || item.includes("/")) {
              return {
                url: item,
                isImage: isImageUrl(item),
                isVideo: isVideoUrl(item),
                name: getFilename(item),
                type: "legacy",
              };
            }
            try {
              const fileView = storage.getFileView(STORAGE_BUCKET_ID, item);
              const url = fileView.href || fileView.toString();
              let isImage = true;
              let isVideo = false;
              let name = "file";

              try {
                const fileInfo = await storage.getFile(STORAGE_BUCKET_ID, item);
                name = fileInfo.name;
                const mimeType = fileInfo.mimeType;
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
                isImage = imageMimeTypes.some((type) =>
                  mimeType.includes(type)
                );
                isVideo = videoMimeTypes.some((type) =>
                  mimeType.includes(type)
                );
              } catch (e) {
                console.error("Failed to fetch file metadata", e);
              }

              return {
                url: url,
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
        console.error("Error resolving media:", err);
        if (isMounted) setLoading(false);
      }
    }

    resolveMedia();

    return () => {
      isMounted = false;
    };
  }, [mediaUrls]);

  if (loading) {
    return <div className="animate-pulse h-48 bg-slate-800 rounded-xl"></div>;
  }

  if (!resolvedMedia || resolvedMedia.length === 0) {
    return null;
  }
  const images = resolvedMedia
    .filter((m) => m.isImage && !failedImages.has(m.url))
    .map((m) => m.url);

  const videos = resolvedMedia
    .filter((m) => m.isVideo)
    .map((m) => m.url);

  const files = resolvedMedia.filter(
    (m) => !m.isImage && !m.isVideo || failedImages.has(m.url)
  );

  const handleImageError = (url) => {
    setFailedImages((prev) => new Set([...prev, url]));
  };

  /**  Download media locally with a new-tab fallback if blob download fails. */
  const handleDownload = async (url) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const mediaItem = resolvedMedia.find(m => m.url === url);
      const filename = mediaItem ? mediaItem.name : getFilename(url);

      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(link.href);
    } catch (error) {
      console.error("Download failed:", error);
      window.open(url, "_blank");
    }
  };

  /** Match the image layout to the number of images, similar to social post grids. */
  const renderImageGrid = () => {
    const count = images.length;

    if (count === 0) return null;

    if (count === 1) {
      return (
        <div
          className="rounded-xl overflow-hidden cursor-pointer hover:opacity-90 transition-opacity relative"
          style={{ width: 'fit-content', maxWidth: '100%' }}
          onClick={() => setLightboxImage(images[0])}
        >
          <Image
            src={images[0]}
            alt="Media"
            width={600}
            height={400}
            className="max-h-[500px] w-auto h-auto"
            sizes="(max-width: 768px) 100vw, 600px"
            onError={() => handleImageError(images[0])}
          />
        </div>
      );
    }

    if (count === 2) {
      return (
        <div className="grid grid-cols-2 gap-1 rounded-xl overflow-hidden">
          {images.slice(0, 2).map((url, index) => (
            <div
              key={index}
              className="relative aspect-square cursor-pointer hover:opacity-90 transition-opacity"
              onClick={() => setLightboxImage(url)}
            >
              <Image
                src={url}
                alt={`Media ${index + 1}`}
                fill
                className="object-cover"
                sizes="(max-width: 768px) 50vw, 300px"
                onError={() => handleImageError(url)}
              />
            </div>
          ))}
        </div>
      );
    }

    if (count === 3) {
      return (
        <div className="grid grid-cols-2 gap-1 rounded-xl overflow-hidden">
          <div
            className="row-span-2 relative cursor-pointer hover:opacity-90 transition-opacity"
            onClick={() => setLightboxImage(images[0])}
          >
            <Image
              src={images[0]}
              alt="Media 1"
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, 300px"
              onError={() => handleImageError(images[0])}
            />
          </div>
          <div
            className="relative aspect-square cursor-pointer hover:opacity-90 transition-opacity"
            onClick={() => setLightboxImage(images[1])}
          >
            <Image
              src={images[1]}
              alt="Media 2"
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, 300px"
              onError={() => handleImageError(images[1])}
            />
          </div>
          <div
            className="relative aspect-square cursor-pointer hover:opacity-90 transition-opacity"
            onClick={() => setLightboxImage(images[2])}
          >
            <Image
              src={images[2]}
              alt="Media 3"
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, 300px"
              onError={() => handleImageError(images[2])}
            />
          </div>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-1 rounded-xl overflow-hidden">
        {images.slice(0, 4).map((url, index) => (
          <div
            key={index}
            className="relative aspect-video cursor-pointer hover:opacity-90 transition-opacity"
            onClick={() => setLightboxImage(url)}
          >
            <Image
              src={url}
              alt={`Media ${index + 1}`}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, 300px"
              onError={() => handleImageError(url)}
            />
            {index === 3 && images.length > 4 && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                <span className="text-white text-2xl font-bold">
                  +{images.length - 4}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {videos.length > 0 && (
        <div className="space-y-3">
          {videos.map((url, index) => (
            <VideoPlayer key={`video-${index}`} url={url} />
          ))}
        </div>
      )}

      {renderImageGrid()}

      {files.length > 0 && (
        <div className="space-y-2">
          {files.map((file, index) => (
            <div
              key={index}
              className="flex items-center gap-3 p-3 bg-[#0a1628] border border-white/10 rounded-lg hover:border-white/20 transition-colors group cursor-pointer"
              onClick={() => handleDownload(file.url)}
            >
              <div className="p-2 bg-[#01294D] rounded-lg text-[#5eb3f8]">
                <FileIcon />
              </div>
              <span className="flex-1 text-sm text-slate-300 truncate">
                {file.name || getFilename(file.url)}
              </span>
              <div className="text-slate-400 group-hover:text-[#5eb3f8] transition-colors">
                <DownloadIcon />
              </div>
            </div>
          ))}
        </div>
      )}

      {lightboxImage && (
        <Lightbox
          image={lightboxImage}
          onClose={() => setLightboxImage(null)}
          onDownload={handleDownload}
        />
      )}
    </div>
  );
}
