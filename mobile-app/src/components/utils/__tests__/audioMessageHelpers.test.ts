import { formatBytes, formatDuration } from '../audioMessageHelpers';

describe('audioMessageHelpers', () => {
  it('formatDuration renders m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(9)).toBe('0:09');
    expect(formatDuration(61)).toBe('1:01');
    expect(formatDuration(3600)).toBe('60:00');
  });

  it('formatBytes handles empty or invalid values', () => {
    expect(formatBytes()).toBe('');
    expect(formatBytes(null)).toBe('');
    expect(formatBytes(0)).toBe('');
    expect(formatBytes(-1)).toBe('');
  });

  it('formatBytes scales through units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
  });
});
