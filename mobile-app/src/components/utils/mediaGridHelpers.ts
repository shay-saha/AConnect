import type { VideoSource } from 'expo-video';

const VIDEO_CACHING_ENABLED = true;

/** Rewrite localhost-style URLs so they work from the Android emulator. */
export const getEmulatorUrl = (url: string): string => {
  if (!url) return '';
  let newUrl = url;
  if (newUrl.includes('localhost')) newUrl = newUrl.replace('localhost', '10.0.2.2');
  if (newUrl.includes('127.0.0.1')) newUrl = newUrl.replace('127.0.0.1', '10.0.2.2');
  return newUrl;
};

/** Detect whether a URL likely points to an image resource. */
export const isImageUrl = (url: string): boolean => {
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp'];
  const lowerUrl = url.toLowerCase();
  return (
    imageExtensions.some((ext) => lowerUrl.includes(ext)) ||
    url.includes('/storage/') ||
    url.includes('getFileView')
  );
};

/** Detect whether a URL likely points to a video resource. */
export const isVideoUrl = (url: string): boolean => {
  const videoExtensions = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv'];
  const lowerUrl = url.toLowerCase();
  return videoExtensions.some((ext) => lowerUrl.includes(ext));
};

/** Extract a filename from a URL and strip any query string. */
export const getFileName = (url: string): string => {
  try {
    const parts = url.split('/');
    const lastPart = parts[parts.length - 1];
    return lastPart.split('?')[0] || 'File';
  } catch {
    return 'File';
  }
};

/** Format seconds into an `m:ss` display string. */
export function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Build a video source object with caching enabled by default. */
export function createCachedVideoSource(url: string): VideoSource {
  return {
    uri: url,
    useCaching: VIDEO_CACHING_ENABLED,
  };
}
