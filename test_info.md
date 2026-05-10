# Unit Testing Documentation

This document describes the unit testing infrastructure set up for the AlumniConnect project.

## Overview

Unit testing has been introduced for two major components:
1. **Cloud Functions** - Algorithmic logic for user grouping
2. **Mobile App** - Chat vault services, hooks, auth context, DB wrapper, and extracted UI helper logic

---

## Test Summary

| Component | Framework | Tests | Status |
|-----------|-----------|-------|--------|
| shuffle_users | Vitest | 62 | ✅ All Passing |
| mobile-app (all Jest suites) | Jest | 141 | ✅ All Passing |
| **Total** | - | **203** | ✅ **100%** |

---

## 1. shuffle_users Cloud Function

**Location:** `functions/shuffle_users/`

### Framework
- **Vitest** - Fast, modern test runner with ESM support
- **Coverage:** @vitest/coverage-v8

### Test Files
- `src/algorithms.test.js` - Tests for pure algorithmic functions
- `src/main.smoke.test.js` - Smoke test for the Appwrite handler module (ensures `main.js` loads and basic env guards work)

### Extracted Testable Functions
The pure algorithmic logic lives in `algorithms.js` and is imported by `main.js` at runtime (single source of truth):

| Function | Purpose |
|----------|---------|
| `shuffleArray()` | Fisher-Yates shuffle implementation |
| `getEffectiveBounds()` | Calculate min/max group sizes based on strictness |
| `distributeBalanced()` | Round-robin user distribution |
| `calculateTagPurity()` | Score for tag-based grouping quality |
| `calculateSizeBalance()` | Score for group size balance |
| `groupWithTags()` | Priority tag-based grouping |
| `groupWithMixing()` | Vertical mixing (e.g., Year 1 + Year 4) |
| `groupWithRevival()` | Active/Inactive user mixing |
| `buildWelcomeMessage()` | Template-based welcome message generation |
| `buildTagClusters()` | Tag popularity analysis |

### Test Coverage

#### shuffleArray
- Returns new array with same elements
- Handles empty and single-element arrays
- Deterministic output with mocked `Math.random` (and verifies input is not mutated)

#### getEffectiveBounds (Strictness 0-100)
| Strictness | Min Size | Max Size |
|------------|----------|----------|
| 0 | 2 | 20 |
| 50 | 4 | 15 |
| 100 | 5 | 10 |

- Community min/max overrides
- Edge case handling (min > max)

#### Group Distribution Algorithms

**distributeBalanced:**
- Round-robin distribution
- Respects community size bounds
- Handles single users

**groupWithTags:**
- Buckets users by priority tags
- Leftover placement with scoring
- Purity vs balance weighting
- Small group merging

**groupWithMixing:**
- Vertical cohort mixing
- Ratio-based distribution
- Variance tolerance by strictness

**groupWithRevival:**
- Active/Inactive separation
- Min active users per group
- Active ratio limits

#### Welcome Messages
- Tag clustering by popularity
- Template rotation
- Fallback for no tags

### Test Robustness Improvements (Anti-false-positive checks)

**shuffle_users**
- Added invariant checks for grouping outputs: all users placed exactly once (no drops, no duplicates).
- Strengthened tag bucketing assertions for `groupWithTags()` (strictness 100) to catch “ignores tags” regressions.
- Strengthened strictness assertions for `groupWithRevival()`:
  - strictness 100: verifies `minActivePerGroup` constraint in a scenario with enough active users.
  - strictness 0: verifies actives are not concentrated when possible.
- Made template selection deterministic by mocking `Math.random`, so “template rotation” is actually tested.
- `buildTagClusters()` now asserts actual name deduplication (not just “returns something”).

### Run Tests

```bash
cd functions/shuffle_users
npm test              # Run tests
npm run lint          # Syntax checks for main + algorithms
npm run test:watch    # Watch mode
npm run test:coverage # With coverage report
```

---

## 2. Mobile App - storageManagement

**Location:** `mobile-app/services/`

### Framework
- **Jest** with ts-jest preset
- **TypeScript** support

### Test File
- `services/__tests__/storageManagement.test.ts`

### Mock Infrastructure

| Mock File | Purpose |
|-----------|---------|
| `__mocks__/db.ts` | SQLite database operations |
| `__mocks__/expo-file-system.ts` | File system operations |
| `__mocks__/fileSystem.ts` | Path utilities |

### Functions Tested

| Function | Tests |
|----------|-------|
| `calculateStorageUsage()` | 5 tests |
| `clearGlobalCache()` | 3 tests |
| `deleteChatMedia()` | 4 tests |
| `cleanupOrphanedMedia()` | 1 test |

### Test Scenarios

#### calculateStorageUsage
- Empty database returns zeros
- Calculates total storage by conversation
- Separates by file type (image/video/file)
- Conversation name resolver support
- Excludes pending attachments

#### clearGlobalCache
- Empty directory handling
- Orphaned file deletion
- Preserving tracked files

#### deleteChatMedia
- Delete by conversation ID
- Filter by file type
- Handle non-existent files gracefully
- Update attachment status to pending

### Key Test Patterns

```typescript
// Mock SQL query results
let mockQueryResults: any[] = [];
jest.mock('../lib/db', () => ({
  db: {
    getAllAsync: jest.fn(() => Promise.resolve(mockQueryResults)),
    runAsync: jest.fn(),
  },
}));
```

### Test Robustness Improvements (Anti-false-positive checks)

**storageManagement**
- Added SQL-shape assertions (e.g., key `WHERE`/`GROUP BY`/filter clauses and expected params) so query regressions are caught even with mocked DB results.
- `cleanupOrphanedMedia()` test now asserts an orphaned file is actually deleted (previously it only asserted “resolves”).

### Run Tests

```bash
cd mobile-app
npm test -- storageManagement.test.ts
npm run lint
```

---

## 3. Mobile App - sync

**Location:** `mobile-app/services/`

### Framework
- **Jest** with ts-jest

### Test File
- `services/__tests__/sync.test.ts`

### Mock Infrastructure

| Mock | Purpose |
|------|---------|
| Appwrite databases | `listDocuments()` for message fetching |
| Appwrite storage | `getFile()` for metadata retrieval |
| react-native-appwrite | Query builder |
| lib/db | SQLite operations |

### Functions Tested

| Function | Tests |
|----------|-------|
| `syncMessages()` | 19 tests |

### Test Scenarios

#### Basic Sync
- Fetches messages from Appwrite
- Inserts text messages into SQLite
- Correct parameter binding

#### Attachments
- New attachment insertion
- Existing attachment metadata updates
- Preserves localPath and downloadStatus
- File metadata fetch from storage
- Legacy attachments array support

#### Type Handling
- MIME type inference (image/video/audio/file)
- Message type normalization (case insensitive)
- Legacy message type detection

#### Concurrency
- Deduplicates concurrent syncs for same conversation
- Queues syncs for different conversations
- `inFlightByConversation` map verification

#### Error Handling
- Storage fetch failures (graceful degradation)
- Missing file metadata handling

### Test Robustness Improvements (Anti-false-positive checks)

**sync**
- Replaced many “`params` contains value” assertions with exact parameter-order assertions for the SQL upsert/insert calls (catches swapped/shifted bindings).
- Verified attachment metadata updates do **not** touch `localPath` / `downloadStatus`, and that `INSERT` is not executed when an attachment already exists.
- Added stronger assertions around inferred message type + `hasAttachments` flags for legacy/metadata-fetch paths.

### SQL Operations Verified

```sql
-- Message upsert
INSERT INTO messages (...) VALUES (...)
ON CONFLICT(id) DO UPDATE SET ...

-- Attachment insert
INSERT INTO attachments (...) VALUES (...)

-- Attachment update (preserving local state)
UPDATE attachments SET bucketId=..., fileId=... WHERE id=...

-- Stale cleanup
DELETE FROM attachments WHERE messageId=? AND id!=?
```

### Run Tests

```bash
cd mobile-app
npm test -- sync.test.ts
npm run lint
```

---

## 3. Mobile App - media

**Location:** `mobile-app/services/`

### Framework
- **Jest** with ts-jest
- Uses `jest.useFakeTimers()` globally; tests requiring retry backoff advancement use `jest.advanceTimersByTimeAsync()`

### Test File
- `services/__tests__/media.test.ts`

### Mock Infrastructure

| Mock | Purpose |
|------|---------|
| expo-file-system/legacy | `getInfoAsync`, `downloadAsync`, `copyAsync`, `deleteAsync` |
| expo-network | `getNetworkStateAsync`, `NetworkStateType` |
| Appwrite storage | `getFileDownloadURL` |
| lib/db | `runAsync` for status and path updates |
| utils/fileSystem | `ensureDirExists`, `getMediaDirectory`, `getAbsolutePath` |
| hooks/useStorageSettings | `getStorageSettings` for auto-download policy |

### Functions Tested

| Function | Tests |
|----------|-------|
| `getExpectedFileUri()` | 2 tests |
| `shouldAutoDownload()` | 5 tests |
| `checkMediaExists()` | 4 tests |
| `cacheUploadedMediaFromLocal()` | 3 tests |
| `ensureMedia()` | 10 tests |

### Test Scenarios

#### getExpectedFileUri
- Canonical URI from fileId + fileName extension
- Fallback to attachment id and `.bin` extension

#### shouldAutoDownload
- Rejects non-image/video file types
- Rejects files exceeding `maxAutoDownloadSizeMB`
- Rejects when Wi-Fi-only is enabled and network is cellular
- Accepts valid image on Wi-Fi within size limit
- Returns false when network state check throws

#### checkMediaExists
- Returns URI and reconciles DB when file exists on disk
- Skips DB update when state is already correct
- Returns null when file does not exist
- Purges undersized files and resets to pending

#### cacheUploadedMediaFromLocal
- Copies source into cache and marks completed
- Reuses existing cached file without copy
- Returns null on copy failure

#### ensureMedia
- Returns immediately when local file already exists (skips download)
- Downloads missing file and transitions `downloading` → `completed`
- Marks as failed and cleans up partial file on HTTP error (status 500)
- Uses explicit `bucketId` when provided
- Dedupes concurrent downloads for the same target (single-flight)
- Redownloads when existing file is smaller than expected (purges + re-fetches)
- Accepts file from download result URI when target URI check misses it (alternate path)
- Retries verification on any failed probe (`!verifiedUri`) with 200ms + 300ms backoff (fake-timer advancement)
- Marks as failed when downloaded file is consistently undersized across all retry probes
- Rejects when undersized probe is followed by null-size probe (integrity guard: `observedConcreteSize` prevents null-size override of a concrete undersized reading; negative assertion verifies no `completed` update was written)

### Key Test Patterns

```typescript
// Retry backoff tests require fake-timer advancement:
const promise = ensureMedia(input);
await jest.advanceTimersByTimeAsync(200); // advance past first backoff
const uri = await promise;

// Rejection tests attach the handler BEFORE advancing timers to avoid
// unhandled-rejection failures:
const assertion = expect(promise).rejects.toThrow('...');
await jest.advanceTimersByTimeAsync(500);
await assertion;
```

### Run Tests

```bash
cd mobile-app
npm test -- media.test.ts
npm run test:media-regression  # alias
npm run lint
```

---

## 3.1 Mobile App - Extended Suites

The following Jest suites are included under `mobile-app`:

| Test File | Area | Tests |
|-----------|------|-------|
| `services/__tests__/sync.test.ts` | message sync upsert, attachment metadata merge, type normalization, single-flight behavior | 19 |
| `services/__tests__/storageManagement.test.ts` | media usage aggregation, cache clear, per-chat deletion, orphan cleanup | 13 |
| `services/__tests__/media.test.ts` | media download/existence/auto-download policies, verification retry + integrity guard | 24 |
| `hooks/__tests__/useLocalChat.test.tsx` | local message mapping + sync/refresh hook behavior | 5 |
| `src/lib/__tests__/AuthContext.test.tsx` | auth session/login/logout + vault clearing | 4 |
| `hooks/__tests__/useStorageSettings.test.tsx` | storage settings persistence + hook behavior | 7 |
| `utils/__tests__/fileSystem.test.ts` | path and media-directory utilities | 5 |
| `lib/__tests__/db.test.ts` | queued DB wrapper, init, clear-vault behavior | 9 |
| `src/services/__tests__/pollVotes.test.ts` | poll vote service success/error parsing paths | 3 |
| `src/components/utils/__tests__/audioMessageHelpers.test.ts` | audio bubble formatting helpers | 3 |
| `src/components/utils/__tests__/botMessageBubbleHelpers.test.ts` | bot bubble loading/touchable behavior helpers | 3 |
| `src/components/utils/__tests__/musicPlayerHelpers.test.ts` | lyric parsing and FLAC helper logic | 9 |
| `src/components/utils/__tests__/mediaGridHelpers.test.ts` | URL/media classification and formatter helpers | 6 |
| `src/components/utils/__tests__/imageMessageHelpers.test.ts` | local-path URI normalization helper | 4 |
| `src/screens/utils/__tests__/chatTimestamp.test.ts` | chat timestamp formatting and grouping helpers | 7 |
| `src/screens/utils/__tests__/pollFeed.test.ts` | poll feed projection + sorting/filter helpers | 4 |
| `src/screens/utils/__tests__/postInteractions.test.ts` | post interaction helper guards and transforms | 6 |
| `src/screens/utils/__tests__/postSharePayload.test.ts` | post-share payload shaping helpers | 3 |
| `src/screens/utils/__tests__/signupValidation.test.ts` | signup field validation + university email checks | 7 |

### Refactor to Enable Unit Testing

To make UI helper logic unit-testable without rendering heavy React Native components, pure helpers were extracted into:

- `src/components/utils/musicPlayerHelpers.ts`
- `src/components/utils/mediaGridHelpers.ts`
- `src/components/utils/imageMessageHelpers.ts`
- `src/components/utils/audioMessageHelpers.ts`
- `src/components/utils/botMessageBubbleHelpers.ts`
- `src/screens/utils/signupValidation.ts`

And the following components were updated to use those helpers:

- `src/components/MusicPlayer.tsx`
- `src/components/MediaGrid.tsx`
- `src/components/ImageMessageBubble.tsx`
- `src/components/AudioMessageBubble.tsx`
- `src/components/BotMessageBubble.tsx`
- `src/screens/SignupScreen.tsx`

---

## 4. Test Configuration

### Mobile App (`mobile-app/jest.config.js`)

```javascript
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  watchman: false,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  collectCoverageFrom: [
    'services/**/*.{ts,tsx}',
    'hooks/**/*.{ts,tsx}',
    'lib/**/*.{ts,tsx}',
    'utils/**/*.{ts,tsx}',
    'src/lib/**/*.{ts,tsx}',
    'src/screens/utils/**/*.{ts,tsx}',
    'src/components/utils/**/*.{ts,tsx}',
    '!**/__tests__/**',
    '!**/*.d.ts',
  ],
  testMatch: ['**/__tests__/**/*.test.{ts,tsx}'],
  moduleNameMapper: {
    '^./lib/db$': '<rootDir>/__mocks__/db.ts',
    '^../lib/db$': '<rootDir>/__mocks__/db.ts',
    '^../../lib/db$': '<rootDir>/__mocks__/db.ts',
    '^./utils/fileSystem$': '<rootDir>/__mocks__/fileSystem.ts',
    '^../utils/fileSystem$': '<rootDir>/__mocks__/fileSystem.ts',
    '^../../utils/fileSystem$': '<rootDir>/__mocks__/fileSystem.ts',
    '^expo-file-system(/legacy)?$': '<rootDir>/__mocks__/expo-file-system.ts',
  },
  transform: {
    '^.+\\.(ts|tsx)$': [
      'ts-jest',
      {
        tsconfig: {
          jsx: 'react-jsx',
        },
      },
    ],
  },
};
```

### shuffle_users (`functions/shuffle_users/vitest.config.js`)

```javascript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      reporter: ['text-summary', 'text', 'json-summary', 'json', 'html', 'lcov', 'cobertura'],
      include: ['src/**/*.js'],
      exclude: ['src/main.js'],
    },
  },
});
```

### Jest Setup (`mobile-app/jest.setup.js`)

- Test timeout set to 10 seconds.
- `globalThis.IS_REACT_ACT_ENVIRONMENT = true` is configured for React 19 `act()` compatibility in non-DOM test environments.

---

## 5. CI/CD Pipeline

### GitHub Actions (`.github/workflows/test.yml`)

Jobs:
1. **test-shuffle-users** - Node 22, runs Vitest
2. **test-mobile-app** - Node 23, runs Jest
3. **test-web-app** - Placeholder for Next.js tests
4. **lint** - Code quality checks (best-effort; does not fail the workflow on lint errors)

Triggers:
- Push to `main` or `develop`
- Pull requests to `main`

### GitLab CI (`.gitlab-ci.yml`)

Equivalent GitLab pipeline with:
- Stage-based execution (test → lint → coverage)
- Job-specific caches (avoids GitLab's 2-file limit for cache:key:files)
- Automatic execution of all Jest/Vitest suites on every pipeline run
- Parallel job execution
- Lint stage runs `npm run lint` and fails the pipeline on lint errors

**Coverage behavior (updated):**
- `test_shuffle_users` runs `npm run test:coverage` and publishes:
  - `functions/shuffle_users/coverage/cobertura-coverage.xml`
  - `functions/shuffle_users/coverage/coverage-summary.json`
- `test_mobile_app` runs `npm run test:coverage` (which runs all `**/__tests__/**/*.test.{ts,tsx}` suites) and publishes:
  - `mobile-app/coverage/cobertura-coverage.xml`
  - `mobile-app/coverage/coverage-summary.json`
- Both test jobs expose Cobertura artifacts via GitLab `artifacts:reports:coverage_report`, so merge requests receive native line-level coverage data.
- `coverage_report` stage now aggregates both `coverage-summary.json` files and generates:
  - `coverage/combined-coverage.md`
  - `coverage/combined-coverage.json`
  - A printed `Combined Lines Coverage: X%` metric parsed by GitLab job coverage regex.

**Cache Strategy:**
- Each job has its own cache key (e.g., `shuffle-users-$CI_COMMIT_REF_SLUG`)
- Test jobs use `policy: pull-push` (read/write)
- Lint jobs use `policy: pull` (read-only)

---

## 6. Running All Tests

### Quick Start

```bash
# Clone and setup
git clone <repository>
cd alumniconnect

# Install dependencies
npm install --legacy-peer-deps  # mobile-app
cd functions/shuffle_users && npm install

# Run tests
cd mobile-app && npm test
cd functions/shuffle_users && npm test
```

### Individual Test Suites

```bash
# Mobile app - all tests
cd mobile-app
npm test

# Mobile app - specific file
npm test -- storageManagement.test.ts
npm test -- sync.test.ts
npm test -- media.test.ts
npm test -- useLocalChat.test.tsx
npm test -- AuthContext.test.tsx
npm test -- useStorageSettings.test.tsx
npm test -- fileSystem.test.ts
npm test -- db.test.ts
npm test -- audioMessageHelpers.test.ts
npm test -- botMessageBubbleHelpers.test.ts
npm test -- musicPlayerHelpers.test.ts
npm test -- mediaGridHelpers.test.ts
npm test -- imageMessageHelpers.test.ts
npm test -- signupValidation.test.ts

# Mobile app - with coverage
npm run test:coverage

# Cloud function
cd functions/shuffle_users
npm test
npm run lint
npm run test:coverage
```

---

## 7. Test Design Patterns

### Pure Function Testing (shuffle_users)
- Extract algorithmic logic from handlers
- No side effects, deterministic inputs/outputs
- Invariant testing for stochastic algorithms (membership preserved, no duplicates)
- Range tests (e.g., strictness 0–100)

### Integration Testing with Mocks (Mobile)
- Mock external dependencies (Appwrite, FileSystem)
- Simulate SQL query results
- Verify correct SQL generation via SQL-fragment and param-order assertions

### Async Testing
- Promise resolution tracking
- Concurrent operation deduplication
- Transaction boundary verification

---

## 8. Future Enhancements

### Recommended Next Steps

1. **Web App Tests**
   - Next.js admin portal
   - Admin API routes

2. **Additional Cloud Functions**
   - chat_bot_handler - Rate limiting tests
   - GenerateThumbnail - Image processing
   - cleanup_messages - Batch operations

3. **E2E Testing**
   - Detox for React Native
   - Playwright for web

4. **Coverage Improvements**
- Snapshot (2026-02-11 local run):
  - Mobile app lines: **83.03%**
  - `shuffle_users` lines: **92.29%**
  - Combined lines (CI aggregate script): **87.83%**
- Target: maintain combined lines coverage above **85%** and continue increasing branch coverage.

---

## 9. Troubleshooting

### Common Issues

**Module not found errors:**
```bash
# Check jest.config.js moduleNameMapper
# Ensure paths match import statements
```

**TypeScript errors in tests:**
```bash
# Add @types/jest to devDependencies
npm install --save-dev @types/jest
```
- For `react-test-renderer` typing issues in this repo, use the local declaration file:
  - `mobile-app/src/types/react-test-renderer.d.ts`

**Watchman permission errors during Jest runs:**
- Jest is configured with `watchman: false` in `mobile-app/jest.config.js` to avoid Watchman permission issues (e.g., `fchmod(...watchman...): Operation not permitted`).
- If you want Watchman-based crawling, remove `watchman: false` and ensure Watchman can create/write its state directory on your machine.

---

## 10. File Reference

### Source Files
- `functions/shuffle_users/src/algorithms.js`
- `functions/shuffle_users/src/main.js`
- `mobile-app/services/storageManagement.ts`
- `mobile-app/services/sync.ts`
- `mobile-app/services/media.ts`
- `mobile-app/hooks/useLocalChat.ts`
- `mobile-app/hooks/useStorageSettings.ts`
- `mobile-app/lib/db.ts`
- `mobile-app/src/lib/AuthContext.tsx`
- `mobile-app/utils/fileSystem.ts`
- `mobile-app/src/components/utils/musicPlayerHelpers.ts`
- `mobile-app/src/components/utils/mediaGridHelpers.ts`
- `mobile-app/src/components/utils/imageMessageHelpers.ts`
- `mobile-app/src/components/utils/audioMessageHelpers.ts`
- `mobile-app/src/components/utils/botMessageBubbleHelpers.ts`
- `mobile-app/src/screens/utils/signupValidation.ts`
- `mobile-app/src/components/MusicPlayer.tsx`
- `mobile-app/src/components/MediaGrid.tsx`
- `mobile-app/src/components/ImageMessageBubble.tsx`
- `mobile-app/src/components/AudioMessageBubble.tsx`
- `mobile-app/src/components/BotMessageBubble.tsx`
- `mobile-app/src/screens/SignupScreen.tsx`

### Test Files
- `functions/shuffle_users/src/algorithms.test.js`
- `functions/shuffle_users/src/main.smoke.test.js`
- `mobile-app/services/__tests__/storageManagement.test.ts`
- `mobile-app/services/__tests__/sync.test.ts`
- `mobile-app/services/__tests__/media.test.ts`
- `mobile-app/hooks/__tests__/useLocalChat.test.tsx`
- `mobile-app/hooks/__tests__/useStorageSettings.test.tsx`
- `mobile-app/lib/__tests__/db.test.ts`
- `mobile-app/src/lib/__tests__/AuthContext.test.tsx`
- `mobile-app/utils/__tests__/fileSystem.test.ts`
- `mobile-app/src/components/utils/__tests__/musicPlayerHelpers.test.ts`
- `mobile-app/src/components/utils/__tests__/mediaGridHelpers.test.ts`
- `mobile-app/src/components/utils/__tests__/imageMessageHelpers.test.ts`
- `mobile-app/src/components/utils/__tests__/audioMessageHelpers.test.ts`
- `mobile-app/src/components/utils/__tests__/botMessageBubbleHelpers.test.ts`
- `mobile-app/src/screens/utils/__tests__/signupValidation.test.ts`

### Mock Files
- `mobile-app/__mocks__/db.ts`
- `mobile-app/__mocks__/expo-file-system.ts`
- `mobile-app/__mocks__/fileSystem.ts`

### Configuration
- `functions/shuffle_users/vitest.config.js`
- `functions/shuffle_users/package.json`
- `mobile-app/jest.config.js`
- `mobile-app/jest.setup.js`
- `mobile-app/package.json`
- `mobile-app/src/types/react-test-renderer.d.ts`
- `.github/workflows/test.yml`
- `.gitlab-ci.yml`

---

## Authors

Testing infrastructure set up for AlumniConnect project.
