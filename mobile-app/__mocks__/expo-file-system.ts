/**
 * Mock for expo-file-system/legacy
 * Simulates file system operations for testing
 */

type FileEntry = {
  exists: true;
  isDirectory: false;
  size: number;
  uri: string;
};

type DirectoryEntry = {
  exists: true;
  isDirectory: true;
  uri: string;
};

type FileSystemEntry = FileEntry | DirectoryEntry | { exists: false };

const mockFileSystem: Map<string, FileSystemEntry> = new Map();

export const documentDirectory = 'file:///mock/document/directory/';

/** Return file or directory metadata for an exact path or a known directory ancestor. */
export function getInfoAsync(uri: string): Promise<FileSystemEntry> {
  const entry = mockFileSystem.get(uri);
  if (entry) {
    return Promise.resolve(entry);
  }

  for (const [path, item] of mockFileSystem) {
    if (item.exists && 'isDirectory' in item && item.isDirectory) {
      const dirPrefix = uri.endsWith('/') ? uri : uri + '/';
      const itemPath = item.uri.endsWith('/') ? item.uri : item.uri + '/';
      if (itemPath.startsWith(dirPrefix) || path === uri) {
        return Promise.resolve(item);
      }
    }
  }

  return Promise.resolve({ exists: false });
}

/** List the direct child names inside a mocked directory path. */
export function readDirectoryAsync(uri: string): Promise<string[]> {
  const entries: string[] = [];
  const prefix = uri.endsWith('/') ? uri : uri + '/';

  for (const [path] of mockFileSystem) {
    if (path.startsWith(prefix) && path !== uri && path !== prefix) {
      const relativePath = path.slice(prefix.length);
      const firstSegment = relativePath.split('/').filter(s => s)[0];
      if (firstSegment && !entries.includes(firstSegment)) {
        entries.push(firstSegment);
      }
    }
  }

  return Promise.resolve(entries);
}

/** Delete a mock file or directory, optionally tolerating missing paths. */
export function deleteAsync(uri: string, options?: { idempotent?: boolean }): Promise<void> {
  const entry = mockFileSystem.get(uri);

  if (!entry?.exists && !options?.idempotent) {
    return Promise.reject(new Error(`File not found: ${uri}`));
  }

  if (entry?.exists && 'isDirectory' in entry && entry.isDirectory) {
    const prefix = uri.endsWith('/') ? uri : uri + '/';
    for (const [path] of mockFileSystem) {
      if (path === uri || path.startsWith(prefix)) {
        mockFileSystem.delete(path);
      }
    }
  } else {
    mockFileSystem.delete(uri);
  }

  return Promise.resolve();
}

/** Create or overwrite a mock file entry using the string length as its size. */
export function writeAsStringAsync(uri: string, content: string): Promise<void> {
  mockFileSystem.set(uri, {
    exists: true,
    isDirectory: false,
    size: content.length,
    uri,
  });
  return Promise.resolve();
}

/** Read a mock file as a string, returning placeholder content when it exists. */
export function readAsStringAsync(uri: string): Promise<string> {
  const entry = mockFileSystem.get(uri);
  if (!entry?.exists || entry.isDirectory) {
    return Promise.reject(new Error(`File not found: ${uri}`));
  }
  return Promise.resolve('');
}

/** Create a mock directory entry at the provided path. */
export function makeDirectoryAsync(uri: string, options?: { intermediates?: boolean }): Promise<void> {
  mockFileSystem.set(uri, {
    exists: true,
    isDirectory: true,
    uri,
  });
  return Promise.resolve();
}

/** Copy an existing mock file-system entry to a new path. */
export function copyAsync(options: { from: string; to: string }): Promise<void> {
  const entry = mockFileSystem.get(options.from);
  if (!entry?.exists) {
    return Promise.reject(new Error(`Source not found: ${options.from}`));
  }
  mockFileSystem.set(options.to, entry as FileSystemEntry);
  return Promise.resolve();
}

/** Move an existing mock file-system entry to a new path. */
export function moveAsync(options: { from: string; to: string }): Promise<void> {
  const entry = mockFileSystem.get(options.from);
  if (!entry?.exists) {
    return Promise.reject(new Error(`Source not found: ${options.from}`));
  }
  mockFileSystem.set(options.to, entry as FileSystemEntry);
  mockFileSystem.delete(options.from);
  return Promise.resolve();
}

/** Seed the mock file system with a file entry for tests. */
export function __setMockFile(uri: string, size: number = 100): void {
  mockFileSystem.set(uri, {
    exists: true,
    isDirectory: false,
    size,
    uri,
  });
}

/** Seed the mock file system with a directory entry for tests. */
export function __setMockDirectory(uri: string): void {
  mockFileSystem.set(uri, {
    exists: true,
    isDirectory: true,
    uri,
  });
}

/** Clear all mocked file-system entries. */
export function __clearMockFileSystem(): void {
  mockFileSystem.clear();
}

/** Expose the underlying mock file-system map for test inspection. */
export function __getMockFileSystem(): Map<string, FileSystemEntry> {
  return mockFileSystem;
}
