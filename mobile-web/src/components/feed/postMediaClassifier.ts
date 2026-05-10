export type FileMeta = {
  mimeType?: string;
  name?: string;
};

export type FileMetaById = Record<string, FileMeta>;

const AUDIO_EXTENSIONS = [
  ".mp3",
  ".flac",
  ".ogg",
  ".wav",
  ".aac",
  ".m4a",
  ".wma",
  ".aiff",
  ".opus",
];

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".svg"];
const VIDEO_EXTENSIONS = [".mp4", ".webm", ".ogg", ".mov", ".avi", ".mkv", ".m4v"];

const hasExtension = (name: string | undefined, candidates: string[]): boolean => {
  if (!name) return false;
  const lower = name.toLowerCase();
  const normalized = lower.split("?")[0].split("#")[0];
  return candidates.some((ext) => normalized.endsWith(ext));
};

export const isAudioFile = (mimeType?: string, fileName?: string): boolean => {
  if ((mimeType || "").toLowerCase().startsWith("audio/")) return true;
  return hasExtension(fileName, AUDIO_EXTENSIONS);
};

export const isImageFile = (mimeType?: string, fileName?: string): boolean => {
  if ((mimeType || "").toLowerCase().startsWith("image/")) return true;
  return hasExtension(fileName, IMAGE_EXTENSIONS);
};

export const isVideoFile = (mimeType?: string, fileName?: string): boolean => {
  if ((mimeType || "").toLowerCase().startsWith("video/")) return true;
  return hasExtension(fileName, VIDEO_EXTENSIONS);
};

export type ClassifiedPostMedia = {
  audioFiles: string[];
  imageFiles: string[];
  videoFiles: string[];
  otherFiles: string[];
};

export const classifyPostMedia = (
  mediaIds: string[] | undefined,
  fileMetaById: FileMetaById
): ClassifiedPostMedia => {
  const result: ClassifiedPostMedia = {
    audioFiles: [],
    imageFiles: [],
    videoFiles: [],
    otherFiles: [],
  };

  for (const mediaId of mediaIds || []) {
    const meta = fileMetaById[mediaId] || {};
    const fallbackName = meta.name || mediaId;

    if (isAudioFile(meta.mimeType, fallbackName)) {
      result.audioFiles.push(mediaId);
      continue;
    }
    if (isImageFile(meta.mimeType, fallbackName)) {
      result.imageFiles.push(mediaId);
      continue;
    }
    if (isVideoFile(meta.mimeType, fallbackName)) {
      result.videoFiles.push(mediaId);
      continue;
    }
    result.otherFiles.push(mediaId);
  }

  return result;
};
