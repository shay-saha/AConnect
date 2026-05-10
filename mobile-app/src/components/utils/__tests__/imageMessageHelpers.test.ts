const mockDocumentDirectory = 'file:///mock/document/';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: mockDocumentDirectory,
}));

import { normalizeLocalPathToUri } from '../imageMessageHelpers';

describe('imageMessageHelpers', () => {
  it('returns already-qualified URIs unchanged', () => {
    expect(normalizeLocalPathToUri('file:///a/b.jpg')).toBe('file:///a/b.jpg');
    expect(normalizeLocalPathToUri('content://media/1')).toBe('content://media/1');
    expect(normalizeLocalPathToUri('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(normalizeLocalPathToUri('http://example.com/a.jpg')).toBe('http://example.com/a.jpg');
  });

  it('converts absolute paths to file:// URIs', () => {
    expect(normalizeLocalPathToUri('/data/user/0/app/files/a.jpg')).toBe(
      'file:///data/user/0/app/files/a.jpg'
    );
  });

  it('resolves relative paths against documentDirectory', () => {
    expect(normalizeLocalPathToUri('chat_media/a.jpg')).toBe('file:///mock/document/chat_media/a.jpg');
  });

  it('returns empty input as-is', () => {
    expect(normalizeLocalPathToUri('')).toBe('');
  });
});
