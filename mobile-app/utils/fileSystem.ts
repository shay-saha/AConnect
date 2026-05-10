import * as FileSystem from 'expo-file-system/legacy';

/**
 * Media directory under the app-scoped document folder.
 * Uses the legacy expo-file-system API.
 */
const MEDIA_FOLDER = `${FileSystem.documentDirectory}chat_media/`;

/**
 * Ensures the media directory exists, creating it if necessary.
 * @returns The media folder URI string.
 */
export const ensureDirExists = async (): Promise<string> => {
  const dirInfo = await FileSystem.getInfoAsync(MEDIA_FOLDER);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(MEDIA_FOLDER, { intermediates: true });
  }
  return MEDIA_FOLDER;
};

/**
 * Returns a relative path for storing in the DB.
 * @param fileId - The unique file identifier.
 * @param ext - The file extension (with or without leading dot).
 * @returns Relative path string like "chat_media/fileId.ext".
 */
export const getLocalPath = (fileId: string, ext: string): string => {
  const safeExt = ext.startsWith('.') ? ext.slice(1) : ext;
  return `chat_media/${fileId}.${safeExt}`;
};

/**
 * Converts a relative path to an absolute file:// URI.
 * @param relativePath - The relative path (e.g., "chat_media/abc.jpg").
 * @returns Absolute file:// URI for reading/display.
 */
export const getAbsolutePath = (relativePath: string): string => {
  const normalized = relativePath.replace(/^\/+/, '');
  return `${FileSystem.documentDirectory}${normalized}`;
};

/**
 * Returns the media folder URI string.
 */
export const getMediaDirectory = (): string => MEDIA_FOLDER;

export { MEDIA_FOLDER };
