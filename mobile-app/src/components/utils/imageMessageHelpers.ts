import * as FileSystem from 'expo-file-system/legacy';

/** Normalize stored image paths into fully qualified URIs for rendering. */
export const normalizeLocalPathToUri = (path: string): string => {
  if (!path) return path;

  if (
    path.startsWith('file://') ||
    path.startsWith('content://') ||
    path.startsWith('http://') ||
    path.startsWith('https://')
  ) {
    return path;
  }

  if (path.startsWith('/')) return `file://${path}`;

  return `${FileSystem.documentDirectory ?? ''}${path}`;
};
