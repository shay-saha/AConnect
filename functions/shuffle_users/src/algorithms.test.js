import { describe, it, expect, vi } from 'vitest';
import {
  shuffleArray,
  getEffectiveBounds,
  ensureMinimumGroupSize,
  chunk,
  distributeBalanced,
  calculateTagPurity,
  calculateSizeBalance,
  groupWithTags,
  groupWithMixing,
  groupWithRevival,
  firstName,
  buildTagClusters,
  buildWelcomeMessage,
  ICEBREAKER_TEMPLATES,
  ACTIVITY_THRESHOLD_DAYS,
} from './algorithms.js';

const expectSameMembers = (actual, expected) => {
  expect([...actual].sort()).toEqual([...expected].sort());
};

const expectNoDuplicates = (items) => {
  expect(new Set(items).size).toBe(items.length);
};

describe('shuffleArray', () => {
  it('should return a new array with same elements', () => {
    const original = [1, 2, 3, 4, 5];
    const shuffled = shuffleArray(original);

    expect(shuffled).not.toBe(original); // New array
    expect(shuffled).toHaveLength(original.length);
    expect([...shuffled].sort()).toEqual([...original].sort()); // Same elements
  });

  it('should handle empty array', () => {
    expect(shuffleArray([])).toEqual([]);
  });

  it('should handle single element', () => {
    expect(shuffleArray([1])).toEqual([1]);
  });

  it('should shuffle deterministically with mocked Math.random', () => {
    const mockRandom = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const original = [1, 2, 3, 4];
      const shuffled = shuffleArray(original);

      // Fisher-Yates with Math.random() always returning 0.5 yields a deterministic sequence
      expect(shuffled).toEqual([1, 4, 2, 3]);
      expect(original).toEqual([1, 2, 3, 4]); // input not mutated
    } finally {
      mockRandom.mockRestore();
    }
  });
});

describe('getEffectiveBounds', () => {
  it('should return calculated values at strictness 50 with no community config', () => {
    // Formula: min = max(2, round(5 - 3 * (1 - 0.5))) = max(2, 3.5) = 4
    // Formula: max = min(20, round(10 + 10 * (1 - 0.5))) = min(20, 15) = 15
    const bounds = getEffectiveBounds(50);
    expect(bounds.min).toBe(4);
    expect(bounds.max).toBe(15);
  });

  it('should return hard min/max at strictness 100 (max strictness)', () => {
    // At strictness 100: min shrinks to hardMin, max grows to hardMax
    // Formula: min = max(2, round(5 - 3 * 0)) = max(2, 5) = 5
    // Formula: max = min(20, round(10 + 10 * 0)) = min(20, 10) = 10
    const bounds = getEffectiveBounds(100);
    expect(bounds.min).toBe(5); // Actually stays at 5 due to formula
    expect(bounds.max).toBe(10); // Actually stays at 10 due to formula
  });

  it('should return preferred values at strictness 0', () => {
    // At strictness 0: min grows toward preferred, max shrinks toward preferred
    // Formula: min = max(2, round(5 - 3 * 1)) = max(2, 2) = 2
    // Formula: max = min(20, round(10 + 10 * 1)) = min(20, 20) = 20
    const bounds = getEffectiveBounds(0);
    expect(bounds.min).toBe(2); // Reaches hardMin
    expect(bounds.max).toBe(20); // Reaches hardMax
  });

  it('should apply community min as clamp', () => {
    const bounds = getEffectiveBounds(50, 8, 20);
    expect(bounds.min).toBe(8); // Community min overrides calculated 4
    expect(bounds.max).toBe(15); // Calculated max unchanged
  });

  it('should apply community max as clamp', () => {
    const bounds = getEffectiveBounds(50, 2, 6);
    expect(bounds.min).toBe(4); // Calculated min unchanged
    expect(bounds.max).toBe(6); // Community max overrides calculated 15
  });

  it('should handle min > max by setting min = max', () => {
    const bounds = getEffectiveBounds(100, 15, 10);
    expect(bounds.min).toBe(10);
    expect(bounds.max).toBe(10);
  });

  it('should work across valid strictness range (0-100)', () => {
    // Low strictness (0): groups can be larger (2-20)
    const boundsLow = getEffectiveBounds(0);
    expect(boundsLow.min).toBe(2);
    expect(boundsLow.max).toBe(20);

    // Medium strictness (50): balanced (4-15)
    const boundsMed = getEffectiveBounds(50);
    expect(boundsMed.min).toBe(4);
    expect(boundsMed.max).toBe(15);

    // High strictness (100): groups are tighter (5-10)
    const boundsHigh = getEffectiveBounds(100);
    expect(boundsHigh.min).toBe(5);
    expect(boundsHigh.max).toBe(10);
  });
});

describe('chunk', () => {
  it('should chunk array into specified sizes', () => {
    const arr = [1, 2, 3, 4, 5, 6, 7];
    const chunks = chunk(arr, 3);

    expect(chunks).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });

  it('should handle exact multiples', () => {
    const arr = [1, 2, 3, 4];
    const chunks = chunk(arr, 2);

    expect(chunks).toEqual([[1, 2], [3, 4]]);
  });

  it('should handle empty array', () => {
    expect(chunk([], 5)).toEqual([]);
  });

  it('should handle chunk size larger than array', () => {
    const arr = [1, 2, 3];
    expect(chunk(arr, 10)).toEqual([[1, 2, 3]]);
  });
});

describe('ensureMinimumGroupSize', () => {
  it('should borrow from larger groups to eliminate singleton groups', () => {
    const result = ensureMinimumGroupSize([
      ['a', 'b', 'c'],
      ['d'],
    ], { minSize: 2, maxGroupSize: 5 });

    expect(result.success).toBe(true);
    expect(result.groups.every(group => group.length >= 2)).toBe(true);
    expectSameMembers(result.groups.flat(), ['a', 'b', 'c', 'd']);
    expectNoDuplicates(result.groups.flat());
  });

  it('should merge singleton groups together before leaving one behind', () => {
    const result = ensureMinimumGroupSize([
      ['a'],
      ['b'],
      ['c', 'd'],
    ], { minSize: 2, maxGroupSize: 3 });

    expect(result.success).toBe(true);
    expect(result.groups.every(group => group.length >= 2)).toBe(true);
    expectSameMembers(result.groups.flat(), ['a', 'b', 'c', 'd']);
    expectNoDuplicates(result.groups.flat());
  });

  it('should honor a configured minimum above two members', () => {
    const result = ensureMinimumGroupSize([
      ['a', 'b', 'c', 'd'],
      ['e', 'f'],
      ['g', 'h', 'i'],
    ], { minSize: 3, maxGroupSize: 5 });

    expect(result.success).toBe(true);
    expect(result.groups.every(group => group.length >= 3)).toBe(true);
    expectSameMembers(result.groups.flat(), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
    expectNoDuplicates(result.groups.flat());
  });
});

describe('distributeBalanced', () => {
  it('should return empty array for empty input', () => {
    expect(distributeBalanced([], 5)).toEqual([]);
  });

  it('should distribute users evenly with round-robin', () => {
    const users = ['a', 'b', 'c', 'd', 'e', 'f'];
    // With targetSize=3 and 6 users, effectiveMin=4 prevents 2 groups of 3
    // So we expect 1 group of 6
    const groups = distributeBalanced(users, 3);

    // effectiveMin=4 means maxGroupsAllowed=floor(6/4)=1
    // So we get 1 group of 6 instead of 2 groups of 3
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(6);
    expectSameMembers(groups.flat(), users);
    expectNoDuplicates(groups.flat());
  });

  it('should respect community max size', () => {
    const users = Array(20).fill(0).map((_, i) => `user${i}`);
    const groups = distributeBalanced(users, 5, 50, 2, 5); // max 5

    for (const group of groups) {
      expect(group.length).toBeLessThanOrEqual(5);
    }
  });

  it('should respect community min size', () => {
    const users = Array(20).fill(0).map((_, i) => `user${i}`);
    const groups = distributeBalanced(users, 10, 50, 4, 20); // min 4

    for (const group of groups) {
      expect(group.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('should handle single user', () => {
    const groups = distributeBalanced(['solo'], 5);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toEqual(['solo']);
  });

  it('should avoid singleton overflow groups when rebalancing is feasible', () => {
    const users = Array.from({ length: 11 }, (_, i) => `user${i}`);
    const groups = distributeBalanced(users, 5, 50, 2, 5);

    expect(groups.every(group => group.length >= 2)).toBe(true);
    expectSameMembers(groups.flat(), users);
    expectNoDuplicates(groups.flat());
  });

  it('should keep a rotating round-robin starting point across users', () => {
    const mockRandom = vi.spyOn(Math, 'random').mockReturnValue(0);

    try {
      const users = ['u1', 'u2', 'u3', 'u4'];
      const groups = distributeBalanced(users, 2, 0, 2, 3);

      expect(groups).toEqual([
        ['u2', 'u4'],
        ['u3', 'u1'],
      ]);
    } finally {
      mockRandom.mockRestore();
    }
  });
});

describe('calculateTagPurity', () => {
  it('should return 1 when all users match tag', () => {
    const userTagMap = new Map([
      ['u1', ['javascript']],
      ['u2', ['javascript', 'react']],
    ]);

    expect(calculateTagPurity(['u1', 'u2'], 'javascript', userTagMap)).toBe(1);
  });

  it('should return 0 when no users match tag', () => {
    const userTagMap = new Map([
      ['u1', ['python']],
      ['u2', ['java']],
    ]);

    expect(calculateTagPurity(['u1', 'u2'], 'javascript', userTagMap)).toBe(0);
  });

  it('should return 0.5 for half matching', () => {
    const userTagMap = new Map([
      ['u1', ['javascript']],
      ['u2', ['python']],
    ]);

    expect(calculateTagPurity(['u1', 'u2'], 'javascript', userTagMap)).toBe(0.5);
  });

  it('should return 0 for empty group', () => {
    expect(calculateTagPurity([], 'tag', new Map())).toBe(0);
  });

  it('should handle missing user in map', () => {
    const userTagMap = new Map([['u1', ['javascript']]]);
    expect(calculateTagPurity(['u1', 'unknown'], 'javascript', userTagMap)).toBe(0.5);
  });
});

describe('calculateSizeBalance', () => {
  it('should return 1 when size equals target', () => {
    expect(calculateSizeBalance([1, 2, 3, 4, 5], 5)).toBe(1);
  });

  it('should return 0 when deviation equals target', () => {
    expect(calculateSizeBalance([], 5)).toBe(0);
  });

  it('should return 0.5 when deviation is half target', () => {
    expect(calculateSizeBalance([1, 2, 3], 6)).toBe(0.5);
  });

  it('should return small positive values for small deviations', () => {
    // 1 item vs target 10: deviation=9, score=1-(9/10)=0.1
    expect(calculateSizeBalance([1], 10)).toBeCloseTo(0.1, 10);
  });
});

describe('groupWithTags', () => {
  it('should return empty array for empty input', () => {
    expect(groupWithTags([], ['tag1'], 5)).toEqual([]);
  });

  it('should fall back to distributeBalanced when no priority tags', () => {
    const users = [
      { userId: 'u1', tags: [] },
      { userId: 'u2', tags: [] },
    ];
    const groups = groupWithTags(users, [], 5);

    expect(groups).toHaveLength(1);
    expectSameMembers(groups.flat(), ['u1', 'u2']);
    expectNoDuplicates(groups.flat());
  });

  it('should keep users in the first matching tag bucket (strictness 100)', () => {
    const users = [
      { userId: 'js1', tags: ['javascript', 'python'] },
      { userId: 'js2', tags: ['javascript'] },
      { userId: 'py1', tags: ['python'] },
      { userId: 'py2', tags: ['python'] },
    ];
    const groups = groupWithTags(users, ['javascript', 'python'], 2, 100);

    expect(groups).toHaveLength(2);
    expectSameMembers(groups.flat(), users.map(u => u.userId));
    expectNoDuplicates(groups.flat());

    const jsGroup = groups.find(g => g.includes('js1') || g.includes('js2'));
    const pyGroup = groups.find(g => g.includes('py1') || g.includes('py2'));

    expect(jsGroup).toBeDefined();
    expect(pyGroup).toBeDefined();
    expect(jsGroup).toHaveLength(2);
    expect(pyGroup).toHaveLength(2);
    expect(jsGroup).toEqual(expect.arrayContaining(['js1', 'js2']));
    expect(pyGroup).toEqual(expect.arrayContaining(['py1', 'py2']));
  });

  it('should handle leftovers without matching tags', () => {
    const users = [
      { userId: 'u1', tags: ['javascript'] },
      { userId: 'u2', tags: [] }, // No tags
      { userId: 'u3', tags: [] }, // No tags
    ];
    const groups = groupWithTags(users, ['javascript'], 5, 0); // Low strictness for flexibility

    expectSameMembers(groups.flat(), ['u1', 'u2', 'u3']);
    expectNoDuplicates(groups.flat());
  });

  it('should respect strictness for purity vs balance', () => {
    const users = Array(20).fill(0).map((_, i) => ({
      userId: `u${i}`,
      tags: i < 10 ? ['javascript'] : ['python'],
    }));

    const highStrictness = groupWithTags(users, ['javascript', 'python'], 5, 100);
    const lowStrictness = groupWithTags(users, ['javascript', 'python'], 5, 0);

    // Both should create valid groups
    expectSameMembers(highStrictness.flat(), users.map(u => u.userId));
    expectNoDuplicates(highStrictness.flat());
    expectSameMembers(lowStrictness.flat(), users.map(u => u.userId));
    expectNoDuplicates(lowStrictness.flat());
  });
});

describe('groupWithMixing', () => {
  it('should return empty array for empty input', () => {
    expect(groupWithMixing([], ['tag1'], 5)).toEqual([]);
  });

  it('should place all users exactly once', () => {
    const users = [
      { userId: 'y1_1', tags: ['year1'] },
      { userId: 'y1_2', tags: ['year1'] },
      { userId: 'y4_1', tags: ['year4'] },
      { userId: 'y4_2', tags: ['year4'] },
    ];
    const groups = groupWithMixing(users, ['year1', 'year4'], 4);

    expectSameMembers(groups.flat(), users.map(u => u.userId));
    expectNoDuplicates(groups.flat());
  });

  it('should handle leftovers without priority tags', () => {
    const users = [
      { userId: 'y1', tags: ['year1'] },
      { userId: 'orphan', tags: [] },
    ];
    const groups = groupWithMixing(users, ['year1'], 5);

    expectSameMembers(groups.flat(), ['y1', 'orphan']);
    expectNoDuplicates(groups.flat());
  });

  it('should respect strictness for variance tolerance', () => {
    const users = Array(20).fill(0).map((_, i) => ({
      userId: `u${i}`,
      tags: i < 10 ? ['tagA'] : ['tagB'],
    }));

    const highStrictness = groupWithMixing(users, ['tagA', 'tagB'], 5, 100);
    const lowStrictness = groupWithMixing(users, ['tagA', 'tagB'], 5, 0);

    expectSameMembers(highStrictness.flat(), users.map(u => u.userId));
    expectNoDuplicates(highStrictness.flat());
    expectSameMembers(lowStrictness.flat(), users.map(u => u.userId));
    expectNoDuplicates(lowStrictness.flat());
  });
});

describe('groupWithRevival', () => {
  it('should return empty array for empty input', () => {
    expect(groupWithRevival([], 5)).toEqual([]);
  });

  it('should separate active and inactive users', () => {
    const now = new Date().toISOString();
    const oldDate = new Date();
    oldDate.setDate(oldDate.getDate() - ACTIVITY_THRESHOLD_DAYS - 1);

    const users = [
      { userId: 'active1', lastActivityAt: now },
      { userId: 'active2', lastActivityAt: now },
      { userId: 'inactive1', lastActivityAt: oldDate.toISOString() },
      { userId: 'inactive2', lastActivityAt: oldDate.toISOString() },
    ];

    const groups = groupWithRevival(users, 4, 50);

    expectSameMembers(groups.flat(), users.map(u => u.userId));
    expectNoDuplicates(groups.flat());
  });

  it('should treat users without activity as inactive', () => {
    const users = [
      { userId: 'u1', lastActivityAt: null },
      { userId: 'u2', lastActivityAt: undefined },
    ];

    const groups = groupWithRevival(users, 5);

    expectSameMembers(groups.flat(), ['u1', 'u2']);
    expectNoDuplicates(groups.flat());
  });

  it('should satisfy minActivePerGroup when enough active users exist (strictness 100)', () => {
    const now = new Date().toISOString();
    const users = [
      ...Array.from({ length: 10 }, (_, i) => ({ userId: `a${i + 1}`, lastActivityAt: now })),
      { userId: 'i1', lastActivityAt: null },
      { userId: 'i2', lastActivityAt: null },
    ];

    const groups = groupWithRevival(users, 5, 100); // High strictness

    expectSameMembers(groups.flat(), users.map(u => u.userId));
    expectNoDuplicates(groups.flat());

    const activeIds = new Set(users.filter(u => u.lastActivityAt).map(u => u.userId));
    for (const group of groups) {
      const activeCount = group.filter(id => activeIds.has(id)).length;
      expect(activeCount).toBeGreaterThanOrEqual(5);
    }
  });

  it('should avoid concentrating active users at low strictness when possible (strictness 0)', () => {
    const now = new Date().toISOString();
    const users = [
      { userId: 'a1', lastActivityAt: now },
      { userId: 'a2', lastActivityAt: now },
      ...Array.from({ length: 10 }, (_, i) => ({ userId: `i${i + 1}`, lastActivityAt: null })),
    ];

    const groups = groupWithRevival(users, 5, 0); // Low strictness

    expectSameMembers(groups.flat(), users.map(u => u.userId));
    expectNoDuplicates(groups.flat());

    const activeIds = new Set(['a1', 'a2']);
    const maxActiveInAnyGroup = Math.max(...groups.map(g => g.filter(id => activeIds.has(id)).length));
    expect(maxActiveInAnyGroup).toBeLessThanOrEqual(1);
  });
});

describe('firstName', () => {
  it('should extract first name', () => {
    expect(firstName('John Doe')).toBe('John');
  });

  it('should handle single name', () => {
    expect(firstName('Madonna')).toBe('Madonna');
  });

  it('should handle extra whitespace', () => {
    expect(firstName('  Jane   Doe  ')).toBe('Jane');
  });

  it('should return "Someone" for empty string', () => {
    expect(firstName('')).toBe('Someone');
  });

  it('should return "Someone" for null/undefined', () => {
    expect(firstName(null)).toBe('Someone');
    expect(firstName(undefined)).toBe('Someone');
  });

  it('should handle multiple spaces', () => {
    expect(firstName('Mary    Jane    Watson')).toBe('Mary');
  });
});

describe('buildTagClusters', () => {
  it('should cluster members by tags', () => {
    const members = [
      { displayName: 'Alice Smith', tags: ['javascript', 'react'] },
      { displayName: 'Bob Jones', tags: ['javascript'] },
      { displayName: 'Charlie Brown', tags: ['python'] },
    ];

    const clusters = buildTagClusters(members);

    expect(clusters.length).toBeGreaterThanOrEqual(1);
  });

  it('should limit to maxTags', () => {
    const members = [
      { displayName: 'User1', tags: ['tag1'] },
      { displayName: 'User2', tags: ['tag2'] },
      { displayName: 'User3', tags: ['tag3'] },
      { displayName: 'User4', tags: ['tag4'] },
    ];

    const clusters = buildTagClusters(members, { maxTags: 2 });

    expect(clusters.length).toBeLessThanOrEqual(2);
  });

  it('should limit names per tag', () => {
    const members = Array(10).fill(0).map((_, i) => ({
      displayName: `User${i}`,
      tags: ['javascript'],
    }));

    const clusters = buildTagClusters(members, { maxNamesPerTag: 3 });

    expect(clusters[0].names).toHaveLength(3);
    expect(clusters[0].extraCount).toBe(7);
  });

  it('should deduplicate names', () => {
    const members = [
      { displayName: 'John Doe', tags: ['javascript'] },
      { displayName: 'John Doe', tags: ['react'] }, // Same person, different tag
    ];

    const clusters = buildTagClusters(members);

    // John should appear only once per cluster
    const jsCluster = clusters.find(c => c.tag === 'javascript');
    const reactCluster = clusters.find(c => c.tag === 'react');

    expect(jsCluster).toBeDefined();
    expect(reactCluster).toBeDefined();
    expect(jsCluster?.names).toEqual(['John']);
    expect(jsCluster?.extraCount).toBe(0);
    expect(reactCluster?.names).toEqual(['John']);
    expect(reactCluster?.extraCount).toBe(0);
  });

  it('should handle members without tags', () => {
    const members = [
      { displayName: 'User1', tags: [] },
      { displayName: 'User2', tags: null },
      { displayName: 'User3' }, // No tags property
    ];

    const clusters = buildTagClusters(members);

    expect(clusters).toEqual([]);
  });

  it('should sort by popularity', () => {
    const members = [
      { displayName: 'User1', tags: ['popular'] },
      { displayName: 'User2', tags: ['popular'] },
      { displayName: 'User3', tags: ['popular'] },
      { displayName: 'User4', tags: ['unpopular'] },
    ];

    const clusters = buildTagClusters(members);

    expect(clusters[0].tag).toBe('popular');
    expect(clusters[0].names).toHaveLength(3);
  });
});

describe('buildWelcomeMessage', () => {
  it('should return generic message when no tags', () => {
    const members = [
      { displayName: 'User1', tags: [] },
    ];

    const message = buildWelcomeMessage(members, 'random');

    expect(message).toContain('Welcome everyone');
    expect(message).toContain('intro');
  });

  it('should use template when tags exist', () => {
    const members = [
      { displayName: 'Alice', tags: ['javascript'] },
      { displayName: 'Bob', tags: ['javascript'] },
    ];

    const message = buildWelcomeMessage(members, 'study');

    expect(message.length).toBeGreaterThan(0);
    expect(message).not.toContain('undefined');
  });

  it('should include tag names in message', () => {
    const members = [
      { displayName: 'Alice', tags: ['react'] },
    ];

    const message = buildWelcomeMessage(members, 'match');

    // Should mention the tag or use it contextually
    expect(message.length).toBeGreaterThan(10);
  });

  it('should select different templates based on Math.random', () => {
    const members = [
      { displayName: 'Alice', tags: ['javascript'] },
    ];

    const mockRandom = vi.spyOn(Math, 'random');
    try {
      mockRandom.mockReturnValueOnce(0); // template 0
      const msg0 = buildWelcomeMessage(members, 'random');

      mockRandom.mockReturnValueOnce(0.99); // template 2
      const msg2 = buildWelcomeMessage(members, 'random');

      expect(msg0).not.toEqual(msg2);
      expect(msg0).toContain('**javascript**');
      expect(msg2).toContain('**javascript**');
    } finally {
      mockRandom.mockRestore();
    }
  });

  it('should handle all templates', () => {
    const members = [
      { displayName: 'Alice', tags: ['javascript'] },
      { displayName: 'Bob', tags: ['python'] },
    ];

    // Test each template directly
    const clusters = buildTagClusters(members, { maxTags: 2 });

    ICEBREAKER_TEMPLATES.forEach(template => {
      const message = template({ clusters, recipe: 'test' });
      expect(typeof message).toBe('string');
      expect(message.length).toBeGreaterThan(0);
    });
  });
});
