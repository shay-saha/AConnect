/**
 * Mock for fileSystem utilities
 */

/** Resolve a relative media path into the mock document directory. */
export const getAbsolutePath = jest.fn((relativePath: string): string => {
  return `file:///mock/document/directory/${relativePath}`;
});

/** Pretend the requested directory already exists in tests. */
export const ensureDirExists = jest.fn().mockResolvedValue(undefined);

/** Return the mock chat media directory used by file-storage tests. */
export const getMediaDirectory = jest.fn((): string => {
  return 'file:///mock/document/directory/chat_media/';
});
