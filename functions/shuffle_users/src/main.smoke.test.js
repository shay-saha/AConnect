import { describe, it, expect } from 'vitest';
import main, {
  buildEffectiveShuffleTags,
  buildMentorPriorityTags,
  filterReservedPriorityTags,
} from './main.js';

describe('main (smoke)', () => {
  it('exports a function', () => {
    expect(typeof main).toBe('function');
  });

  it('returns 500 when endpoint env is missing', async () => {
    const originalFunctionEndpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
    const originalEndpoint = process.env.APPWRITE_ENDPOINT;

    try {
      process.env.APPWRITE_FUNCTION_API_ENDPOINT = '';
      process.env.APPWRITE_ENDPOINT = '';

      let statusCode;
      let payload;

      const res = {
        json: (body, code) => {
          payload = body;
          statusCode = code;
          return { body, code };
        },
      };

      await main({
        req: {},
        res,
        log: () => {},
        error: () => {},
      });

      expect(statusCode).toBe(500);
      expect(payload).toMatchObject({ success: false });
    } finally {
      if (originalFunctionEndpoint === undefined) {
        delete process.env.APPWRITE_FUNCTION_API_ENDPOINT;
      } else {
        process.env.APPWRITE_FUNCTION_API_ENDPOINT = originalFunctionEndpoint;
      }

      if (originalEndpoint === undefined) {
        delete process.env.APPWRITE_ENDPOINT;
      } else {
        process.env.APPWRITE_ENDPOINT = originalEndpoint;
      }
    }
  });

  it('filters reserved role tags out of priority tags', () => {
    expect(
      filterReservedPriorityTags([
        'student',
        'Year 1',
        'Alumni',
        ' Computer Science ',
        'computer science',
        '',
      ])
    ).toEqual(['Year 1', 'Computer Science']);
  });

  it('adds memberType back as a synthetic mentor tag', () => {
    expect(buildEffectiveShuffleTags(['Year 1', 'Computer Science'], 'Alumni')).toEqual([
      'Year 1',
      'Computer Science',
      'alumni',
    ]);
  });

  it('appends derived student/alumni mentor signals after configured tags', () => {
    expect(
      buildMentorPriorityTags(['Year 1'], [
        { memberType: 'Student' },
        { memberType: 'alumni' },
      ])
    ).toEqual(['Year 1', 'student', 'alumni']);
  });
});
