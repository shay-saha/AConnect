import {
  getEmulatorUrl,
  isImageUrl,
  isVideoUrl,
  getFileName,
  formatTime,
  createCachedVideoSource,
} from '../mediaGridHelpers';

describe('mediaGridHelpers', () => {
  it('getEmulatorUrl maps localhost and 127.0.0.1 to Android emulator host', () => {
    expect(getEmulatorUrl('http://localhost:8080/file.jpg')).toBe('http://10.0.2.2:8080/file.jpg');
    expect(getEmulatorUrl('http://127.0.0.1:3000/api')).toBe('http://10.0.2.2:3000/api');
    expect(getEmulatorUrl('https://example.com/file.jpg')).toBe('https://example.com/file.jpg');
    expect(getEmulatorUrl('')).toBe('');
  });

  it('isImageUrl detects image extensions and storage-style URLs', () => {
    expect(isImageUrl('https://cdn.example.com/a.JPG')).toBe(true);
    expect(isImageUrl('https://example.com/storage/files/abc')).toBe(true);
    expect(isImageUrl('https://example.com/getFileView?id=1')).toBe(true);
    expect(isImageUrl('https://example.com/video.mp4')).toBe(false);
  });

  it('isVideoUrl detects common video extensions', () => {
    expect(isVideoUrl('https://cdn.example.com/movie.MP4')).toBe(true);
    expect(isVideoUrl('https://cdn.example.com/clip.webm')).toBe(true);
    expect(isVideoUrl('https://cdn.example.com/photo.jpg')).toBe(false);
  });

  it('getFileName extracts file name and strips query params', () => {
    expect(getFileName('https://cdn.example.com/path/to/file.pdf?token=abc')).toBe('file.pdf');
    expect(getFileName('https://cdn.example.com/path/to/image.png')).toBe('image.png');
  });

  it('formatTime formats seconds into MM:SS and guards invalid values', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3601)).toBe('60:01');
    expect(formatTime(-1)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });

  it('createCachedVideoSource enables caching by default', () => {
    expect(createCachedVideoSource('https://cdn.example.com/v.mp4')).toEqual({
      uri: 'https://cdn.example.com/v.mp4',
      useCaching: true,
    });
  });
});
