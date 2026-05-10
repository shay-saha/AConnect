const mockGetInfoAsync = jest.fn();
const mockMakeDirectoryAsync = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock/document/',
  getInfoAsync: (...args: any[]) => mockGetInfoAsync(...args),
  makeDirectoryAsync: (...args: any[]) => mockMakeDirectoryAsync(...args),
}));

import {
  ensureDirExists,
  getLocalPath,
  getAbsolutePath,
  getMediaDirectory,
  MEDIA_FOLDER,
} from '../fileSystem';

describe('fileSystem utils', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ensureDirExists creates media directory when missing', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: false });
    mockMakeDirectoryAsync.mockResolvedValue(undefined);

    const result = await ensureDirExists();

    expect(result).toBe('file:///mock/document/chat_media/');
    expect(mockGetInfoAsync).toHaveBeenCalledWith('file:///mock/document/chat_media/');
    expect(mockMakeDirectoryAsync).toHaveBeenCalledWith('file:///mock/document/chat_media/', {
      intermediates: true,
    });
  });

  it('ensureDirExists does not recreate existing directory', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true, isDirectory: true });

    const result = await ensureDirExists();

    expect(result).toBe('file:///mock/document/chat_media/');
    expect(mockMakeDirectoryAsync).not.toHaveBeenCalled();
  });

  it('getLocalPath handles extension with and without dot', () => {
    expect(getLocalPath('file_1', 'jpg')).toBe('chat_media/file_1.jpg');
    expect(getLocalPath('file_2', '.png')).toBe('chat_media/file_2.png');
  });

  it('getAbsolutePath normalizes leading slashes', () => {
    expect(getAbsolutePath('chat_media/a.jpg')).toBe('file:///mock/document/chat_media/a.jpg');
    expect(getAbsolutePath('/chat_media/b.jpg')).toBe('file:///mock/document/chat_media/b.jpg');
    expect(getAbsolutePath('///chat_media/c.jpg')).toBe('file:///mock/document/chat_media/c.jpg');
  });

  it('exports stable media folder path', () => {
    expect(MEDIA_FOLDER).toBe('file:///mock/document/chat_media/');
    expect(getMediaDirectory()).toBe('file:///mock/document/chat_media/');
  });
});
