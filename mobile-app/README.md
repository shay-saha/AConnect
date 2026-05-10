# AlumniConnect Mobile App (`mobile-app`)

React Native + Expo mobile client for AlumniConnect.

This README is intentionally detailed and reflects the current codebase behavior, including the local-first Vault architecture documented in `Vault.md`.

## Table of Contents

1. [Current Product Scope](#current-product-scope)
2. [Tech Stack](#tech-stack)
3. [Setup](#setup)
4. [Environment Variables](#environment-variables)
5. [Runtime App Flow](#runtime-app-flow)
6. [Screen and Feature Guide](#screen-and-feature-guide)
7. [Chat Vault & Media System (Design Shift)](#chat-vault--media-system-design-shift)
8. [Vault Bug Postmortems (Integrated)](#vault-bug-postmortems-integrated)
9. [Operational Troubleshooting](#operational-troubleshooting)

## Current Product Scope

The mobile app currently provides:
- Auth (university-domain OTP signup, manual-review fallback link, password recovery link, login/logout), profile bootstrap, membership-aware routing
- Community join via invite flow
- Feed with image/video/audio support, full-screen music playback, and post interactions (like/comment/share)
- Shuffle group chat (active + historical groups)
- Friends graph with request workflow and direct messaging
- Alumni booking system (requests + calendar + time off)
- Local-first chat persistence (SQLite + on-disk media vault)
- Storage controls (auto-download policy + per-chat media cleanup)
- Onboarding questionnaire modal with flow-version update banner
- In-app reporting flow for unsafe messages

## Tech Stack

- React Native 0.81.5 via Expo SDK 54
- TypeScript
- NativeWind
- `react-native-appwrite`
- Reanimated + gesture-handler
- `expo-sqlite` + `expo-file-system/legacy`
- `expo-video`, `expo-image`, `expo-document-picker`, `expo-network`

## Setup

```bash
cd mobile-app
npm install
cp .env.example .env
```

Start dev server:

```bash
npx expo start -c
```

## Environment Variables

Use `mobile-app/.env.example` as the baseline and ensure the variables below are defined in your local or deployed env.

| Variable | Required | Purpose |
|---|---:|---|
| `EXPO_PUBLIC_APPWRITE_ENDPOINT` | Yes | Appwrite endpoint |
| `EXPO_PUBLIC_APPWRITE_PROJECT_ID` | Yes | Appwrite project ID |
| `EXPO_PUBLIC_APPWRITE_PLATFORM` | Yes | Platform ID matching app bundle/application ID |
| `EXPO_PUBLIC_DATABASE_ID` | Yes | Primary DB ID |
| `EXPO_PUBLIC_COMMUNITIES_COLLECTION_ID` | Yes | Communities collection |
| `EXPO_PUBLIC_PROFILES_COLLECTION_ID` | Yes | Profiles collection |
| `EXPO_PUBLIC_PROFILE_KUDOS_COLLECTION_ID` | Yes | Profile Kudos collection |
| `EXPO_PUBLIC_MEMBERSHIPS_COLLECTION_ID` | Yes | Memberships collection |
| `EXPO_PUBLIC_POSTS_COLLECTION_ID` | Yes | Feed posts collection |
| `EXPO_PUBLIC_POLLS_COLLECTION_ID` | Yes | Poll metadata collection |
| `EXPO_PUBLIC_POLL_VOTES_COLLECTION_ID` | Yes | Poll vote records collection |
| `EXPO_PUBLIC_POST_LIKES_COLLECTION_ID` | Yes | Post-like rows used for member like/unlike state |
| `EXPO_PUBLIC_POST_COMMENTS_COLLECTION_ID` | Yes | Post comments/replies collection |
| `EXPO_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID` | Yes | External share token records used by `mobile-web` route `/shared/post/:shareId` |
| `EXPO_PUBLIC_MESSAGES_COLLECTION_ID` | Yes | Chat messages collection |
| `EXPO_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID` | Yes | Shuffle groups collection |
| `EXPO_PUBLIC_FRIENDSHIPS_COLLECTION_ID` | Yes | Friend relationship collection |
| `EXPO_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID` | Yes | Onboarding flow definitions |
| `EXPO_PUBLIC_MUSIC_METADATA_COLLECTION_ID` | Yes | Music metadata collection |
| `EXPO_PUBLIC_REPORTS_COLLECTION_ID` | Optional (legacy) | Legacy direct-write report collection ID (current mainline report flow uses `submit_report`) |
| `EXPO_PUBLIC_AVAILABILITY_SLOTS_COLLECTION_ID` | Yes | Booking availability slots table |
| `EXPO_PUBLIC_BOOKINGS_COLLECTION_ID` | Yes | Bookings table |
| `EXPO_PUBLIC_STORAGE_BUCKET_ID` | Yes | Legacy/profile avatar bucket still used by profile/group/friends avatar helpers |
| `EXPO_PUBLIC_FEED_STORAGE_BUCKET_ID` | Yes | Feed media bucket |
| `EXPO_PUBLIC_CHAT_STORAGE_BUCKET_ID` | Yes | Chat media bucket |
| `EXPO_PUBLIC_THUMBNAILS_BUCKET_ID` | Yes | Thumbnail bucket |
| `EXPO_PUBLIC_BOOKINGS_FUNCTION_ID` | Yes | Booking function ID |
| `EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID` | Yes | Duplicate-email precheck + email-OTP finalize function (`complete_signup`) |
| `EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID` | Yes | Server-side counter + cleanup function (`count_update`) |
| `EXPO_PUBLIC_POLL_VOTE_FUNCTION_ID` | Yes | Authoritative poll vote mutation function (`poll_vote`) |
| `EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` | Yes | Report submission + anti-spam policy function (`submit_report`) |
| `EXPO_PUBLIC_MANUAL_SIGNUP_URL` | Recommended | Absolute starter `/manual-signup` URL used by the alumni fallback CTA and password-recovery link derivation |
| `EXPO_PUBLIC_MOBILE_WEB_BASE_URL` | Recommended | Public `mobile-web` base URL used for external post share links |
| `EXPO_PUBLIC_PUBLIC_WEB_URL` | Optional | Backward-compatible alias for external share base URL |
| `EXPO_PUBLIC_MOBILE_WEB_URL` | Optional | Backward-compatible alias for external share base URL |
| `EXPO_PUBLIC_EXTERNAL_SHARE_BASE_URL` | Optional | Backward-compatible alias for external share base URL |
| `EXPO_PUBLIC_ADMIN_TEAM_ID` | Yes | Team ID used to block admin accounts from member mobile sign-in |
| `EXPO_PUBLIC_STARTER_PUBLIC_URL` | Optional fallback | Starter public base URL used to derive `/manual-signup` and `/account/recover` when `EXPO_PUBLIC_MANUAL_SIGNUP_URL` is unset |

## Runtime App Flow

### 1. Bootstrap

`App.tsx` blocks main UI until local storage boot completes:
- `initVault()` initializes SQLite schema and reconciliation
- `ensureDirExists()` ensures `chat_media/` exists
- `cleanupOrphanedMedia()` runs best-effort cleanup

If initialization fails, app shows retry UI instead of partially booting.

### 2. Session/Membership Gate

`AuthContext` loads session, profile, and membership.

Routing behavior:
- no user session -> login/signup screens
- authenticated but no membership -> join community screen
- authenticated + membership -> main tab app

Auth entry behavior:
- signup keeps the automatic university/alumni email regex + OTP flow through `complete_signup`
- users who no longer have access to their school inbox are redirected to starter `/manual-signup`
- login links to starter `/account/recover` for password reset

### 3. Onboarding Version Gate

For active members:
- app fetches latest onboarding flow version for community
- if profile `onboardingStatus` is `not_answered` -> modal opens immediately
- if user is done but flow version increased -> update banner is shown
- if `needs_update` -> modal opens immediately

### 4. Main Tabs

- Feed
- My Group
- Friends

Overlay screens include settings, profile edit, profile viewer, and admin DM shell.

## Screen and Feature Guide

### Auth Screens

- `SignupScreen.tsx` keeps the automatic `.edu` / `.ac.uk` validation and OTP flow.
- A manual-review CTA is always visible on signup and opens the starter `/manual-signup` page.
- If the email fails the university-domain check, the error state repeats the same manual-review fallback.
- `LoginScreen.tsx` includes a `Forgot password?` link that opens starter `/account/recover`.
- External auth URLs are centralized in `src/screens/utils/authExternalLinks.ts`.

### Feed (`FeedScreen.tsx`)

- paginated fetch (`POSTS_PER_PAGE = 20`)
- `mediaUrls` IDs are hydrated via batched `storage.listFiles(...)`
- audio files are rendered separately from image/video grid
- inline music cards + full-screen music player with playback state sync
- post content truncation (`280` chars) with show more/less behavior
- like toggles are optimistic in UI and reconciled with server truth
- liked state uses a filled pin-red heart icon; unliked state uses white outline heart
- comment modal supports new comments + threaded replies with a safe-area aware composer
- users can delete their own comments; deleting a parent comment deletes its entire reply branch via `count_update` `deleteCommentCascade`
- internal share sends a `post_share` card into group chat/DM (opens target post in mobile feed)
- external share generates `mobile-web` link (`/shared/post/:shareId`) that requires login and same-community membership, then opens a dedicated single-post web page with a `Back to all posts` action
- external share write path now stores a lightweight token row (no extra top-comment snapshot read/fetch on link creation)
- post counters (`likeCount`, `commentCount`, `shareCount`) are synchronized via `count_update` function

### Group (`MyGroupScreen.tsx`)

- active group lookup by `communityId + active + members contains user`
- historical groups list (`active = false`), selectable for chat access
- member list with profile drill-down
- send friend request from group roster
- avatar URL resolution still references `STORAGE_BUCKET_ID` helper

### Friends (`FriendsScreen.tsx`)

- accepted friendship merge from both `userA` and `userB` perspectives
- pending inbound requests modal (accept/decline)
- swipe actions for conversation pinning
- per-conversation reminder interval persisted in AsyncStorage
- deterministic DM conversation ID: `dm_<sortedUserIds>`

### Bookings (`BookingsScreen.tsx`)

Student:
- **Browse**: select an alumni and choose **up to 2 consecutive** time slots (with optional note for alumni).
- **Submit**: a confirmation modal shows the booking summary before sending.
- **My bookings**: view requests with per-page dropdown + status filter; note previews (50 chars) tap-to-expand; cancel requires a reason.

Alumni:
- **Requests**: see incoming requests (sort: latest/oldest/upcoming), approve/reject (reject requires a reason), bulk select for approve/reject.
- **All requests**: historical list with per-page dropdown + status filter; note + reject-reason previews (50 chars) tap-to-expand; use **Load more** to fetch older history.
- **Calendar**: week grid with toggles (Confirmed / Pending / Both), 24-hour format, week navigation limited (back 2 weeks / forward 1 week), tap a student avatar to open their profile.
- **Set time off**: toggle “Set time off” in Calendar to mark individual slots (or a full day) as off/available.

Backend requirements:
- Appwrite Function `bookings_alumni` must be deployed and `EXPO_PUBLIC_BOOKINGS_FUNCTION_ID` must point to it.
- Booking system tables must exist in Appwrite: `availability_slots`, `bookings`, and `booking_slot_locks` (see `migration-manual.md`).

### Chat (`ChatScreen.tsx`)

- local-first renderer through `useLocalChat(conversationId)`
- realtime subscribe to messages collection + polling fallback every 15s
- optimistic attachment sends with temporary uploading bubbles
- type-aware bubbles: text/image/video/audio/file
- report workflow executes `submit_report` (sync Appwrite Function), which creates `reports` docs only when policy checks pass
- report policy blocks duplicate same-user reports, blocks re-report while a message is under active review, blocks re-report of blocked messages, and caps each message at 3 unique reporters
- image viewer modal with full-screen horizontal browsing
- bot response loading indicator heuristics for `@icebreaker` and session window
- keyboard handling via `useAnimatedKeyboard` to avoid overlap/gap

### Settings + Storage

- settings entry routes into storage screens
- `StorageSettingsScreen`:
  - usage calculation
  - free/total device storage display
  - auto-download toggles (Wi-Fi only, images, videos)
  - max auto-download size control
- `ManageStorageScreen`:
  - per-conversation media footprint
  - sort by size or recent
  - selective cleanup (images/videos/files+audio)

### Profile and Join Screens

- profile edit/view screens use Appwrite profile docs
- join flow binds user membership to community via invite process
- `AuthContext` self-heals missing profile docs on login

## Chat Vault & Media System (Design Shift)

The app is no longer server-first for chat. It follows a local-first Vault architecture.

### Architecture Overview

The system shifts chat from remote-first polling to local-first state:
- offline readability
- fast UI from local DB
- controlled attachment lifecycle
- deterministic reconciliation between server, DB, and disk

### Core Components

1. Chat Vault (`lib/db.ts`)
- SQLite via `expo-sqlite`
- single source of truth for chat UI
- WAL mode enabled
- `SafeDatabase` wrapper serializes all operations through a queue to prevent `INVALID_STATE_ERR`
- tables: `messages`, `attachments`, `conversation_sync_state`

2. Sync Engine (`services/sync.ts`)
- pulls from Appwrite and upserts into SQLite
- caches text/media/bot messages locally
- one-attachment-per-message model
- per-conversation single-flight guard to avoid overlapping sync runs
- dynamic history window uses oldest **seen** message (from chat viewability) as anchor
- when seen anchor moves older, sync additionally backfills up to 25 older messages from that point
- history sync is conversation-scoped; users must open each past shuffle group to build local history for that group

3. Media Manager (`services/media.ts`)
- chooses download behavior via policy (`shouldAutoDownload`)
- writes media files into `FileSystem.documentDirectory + chat_media/`
- tracks `downloadStatus` transitions (`pending`, `downloading`, `completed`, `failed`)
- normalizes DB path storage to relative paths
- retries verification whenever post-download verification fails (`!verifiedUri`), not only when candidate paths are missing
- post-download verification retries up to twice (200ms + 300ms backoff) to tolerate FS metadata lag on some devices
- integrity guard: if any verification probe observes a concrete undersized file, a later probe returning null size cannot override that finding
- auto-download errors are suppressed in UI (only manual tap-to-download surfaces errors to the user)

4. Storage Management (`services/storageManagement.ts`)
- computes usage from attachments + disk reconciliation
- supports orphan cleanup and targeted per-chat clearing
- uses bounded file-system probe concurrency, then applies DB updates transactionally

### Implementation Status

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Database foundation | ✅ Complete | WAL mode + serialized queue in place |
| Sync engine | ✅ Complete | Handles text/media/bot sync with oldest-seen anchor + 25 older context expansion |
| Message sending | ✅ Complete | Optimistic upload UI and one-attachment flow |
| Image caching | ✅ Complete | Auto-download policy aware |
| Video caching | ✅ Complete | Auto-download + local persistence |
| File/audio caching | ✅ Complete | Unified attachment pipeline |
| Storage settings | ✅ Complete | Per-chat breakdown and selective clear |
| Robustness paths | ✅ Complete | Download-state recovery + reconciliation |
| Storage separation | ✅ Complete | Dual-bucket model implemented |

### Storage Architecture (Buckets)

| Bucket | Purpose | Retention Policy | Env |
| :--- | :--- | :--- | :--- |
| Chat Bucket | DM/group chat media | 15 days server-side | `EXPO_PUBLIC_CHAT_STORAGE_BUCKET_ID` |
| Feed Bucket | Admin/community feed media | permanent | `EXPO_PUBLIC_FEED_STORAGE_BUCKET_ID` |

Notes:
- chat uploads in `ChatScreen.tsx` explicitly target chat bucket
- sync respects explicit `bucketId`; legacy messages may default to chat bucket
- local cache lifetime is user-managed and independent from server retention

### Q&A: Vault Logic

Q: What is cached locally?
A: text messages, bot messages, attachment metadata, and downloaded media files.

Q: How is usage computed?
A: from `attachments` rows where `downloadStatus = 'completed'` and `localPath` is set, then reconciled with disk.

Q: Are bot messages cached?
A: yes, bot messages are synced and stored exactly like user messages.

Q: How are crash/restart states handled?
A: startup reconciliation resets stuck `downloading` rows and validates `completed` paths against disk.

Q: How is concurrency controlled?
A: WAL + JS-level serialized queue (`SafeDatabase`) + sync single-flight per conversation. Reconciliation paths parallelize only file-system I/O (bounded workers) and keep DB writes transactional/serialized.

Q: How much history is synced for a conversation?
A: sync is anchored to the oldest message the user has seen in that conversation. On top of the viewed range, the vault keeps an extra 25-message older context window. As the user scrolls up and sees older messages, the anchor shifts and sync expands further.

### Appwrite Schema Requirements (Messages Collection)

The Vault expects these optional attributes in `messages`:

| Attribute | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `bucketId` | String | No | Source storage bucket |
| `fileId` | String | No | Attachment file ID |
| `mimeType` | String | No | MIME type |
| `fileName` | String | No | Original filename |
| `fileSize` | Integer | No | File size in bytes |

`body` and `type` should also exist in current schema.

### Local Vault Schema Additions (Sync State)

`conversation_sync_state` stores the client-side history anchor:

| Column | Type | Description |
| :--- | :--- | :--- |
| `conversationId` | TEXT (PK) | Conversation ID |
| `oldestSeenCreatedAt` | TEXT | Oldest message timestamp seen in chat UI |
| `oldestSeenCreatedAtMs` | INTEGER | Parsed millis for stable comparisons |
| `updatedAt` | TEXT | Last anchor update time |

### Missing Tasks & Roadmap

All previously listed Vault core tasks are implemented in current code.

## Vault Bug Postmortems (Integrated)

The following sections preserve the major bug investigations recorded in `Vault.md`.

### Media Persistence Issue (January 27, 2026)

Status: ✅ Resolved.

#### User-Reported Symptoms

1. Images turning black after scroll/re-entry.
2. Audio download spinner not ending.
3. Downloaded media reverting to undownloaded after dev-server restart.
4. Storage usage inconsistency.

#### Investigation Highlights

Initial hypotheses included:
- race conditions in verification logic
- absolute vs relative path mismatch
- dependency loops in media bubble effects
- stuck `downloading` states
- transaction isolation and sync ordering

Key discovery from logs:
- sync repeatedly inserted attachments that should have been preserved.

#### Root Cause

`INSERT OR REPLACE` was used for `messages` upsert in SQLite.

Because `attachments.messageId` has `ON DELETE CASCADE`, `INSERT OR REPLACE` (implemented as delete + insert) deleted message rows and cascaded attachment deletions on every sync pass.

#### Attempted Fixes (Chronological)

1. `verifiedRef` guard in media bubbles.
2. Remove `localUri` from dependency arrays.
3. Add download timeout.
4. Normalize DB storage to relative paths.
5. Enhance reconciliation to recover stuck states.
6. Move attachment sync outside transaction.
7. Attachment UPDATE+INSERT preservation pattern.
8. Replace message upsert with `ON CONFLICT DO UPDATE` ✅.

#### Final Solution

Changed message upsert from destructive replace to in-place conflict update:

```sql
INSERT INTO messages (...) VALUES (...)
ON CONFLICT(id) DO UPDATE SET
  type = excluded.type,
  body = excluded.body,
  hasAttachments = excluded.hasAttachments;
```

Why it works:
- message row is not deleted
- cascade delete is never triggered
- attachment rows and local media linkage persist

#### Lessons Learned

1. Avoid `INSERT OR REPLACE` with foreign keys.
2. Prefer `ON CONFLICT DO UPDATE` for stable upserts.
3. Verbose operational logging is essential during sync bugs.
4. UI symptoms may be downstream effects of silent data-model issues.

#### Files Modified (from postmortem)

- `services/sync.ts`
- `services/media.ts`
- `lib/db.ts`
- `src/components/AudioMessageBubble.tsx`
- `src/components/ImageMessageBubble.tsx`

#### Verification Procedure

1. Download media in chat.
2. Exit chat.
3. Restart Expo dev server with cache clear.
4. Re-enter chat.
5. Expected: media remains downloaded and playable.

Expected logs after fix:
- attachment rows should be updated/preserved, not reinserted as new after each sync.

### Audio Download UI Not Updating (January 27, 2026)

Status: ✅ Resolved (January 27, 2026) + ✅ Follow-up mitigation applied (February 19, 2026).

#### User-Reported Symptoms

1. First tap often did nothing.
2. Spinner continued even after successful download.
3. Screen freeze/unresponsive behavior.
4. Crashes after prolonged spinner scenarios.
5. Older list items needed more attempts.

#### Root Cause Analysis

Primary:
- excessive logging in render/high-frequency paths flooded JS thread.

Secondary:
- async callback state batching sometimes failed to visibly flush immediate UI changes.

Tertiary:
- FlatList recycling reset local refs; older cells required re-verification on mount.

#### Original Fix Sequence (January 27)

1. Add `localUriRef` guard.
2. Remove excessive logging ✅.
3. Use `setTimeout(0)` for state update flush ✅.
4. Use ref fallback when state stale ✅.
5. Dynamic key to force re-render ✅.
6. Add user-facing `Verifying...` state ✅.

#### Expected vs Bug Classification

| Behavior | Classification | Notes |
|---|---|---|
| freeze/CTD from logging | BUG | JS thread overload |
| UI not updating post-download | BUG | state flush/batching issue |
| old cells requiring re-verify | EXPECTED | FlatList recycling behavior |
| short verification delay | EXPECTED | file existence checks before action |

#### Files Modified (from postmortem)

- `src/components/AudioMessageBubble.tsx`
- `services/media.ts`

#### Key Takeaways

1. Avoid verbose logs in render/high-frequency loops.
2. Async state transitions may require forced tick flush patterns in RN.
3. Assume list virtualization and cell recycling in attachment UI design.
4. Always show explicit UI feedback for verification latency.

#### Follow-up Investigation Addendum (February 19, 2026)

User feedback after the January fix:
- app no longer froze/crashed and UI behaved better
- but first-tap download still had noticeable latency on weaker devices
- latency reduced if user stayed on chat screen for a while before tapping download

#### Follow-up Root Cause Analysis

Primary:
- `ensureMedia()` awaited `db.runAsync("downloadStatus = 'downloading'")` before starting network download.  
  Since DB writes are serialized through `SafeDatabase`, queue pressure from sync/reconciliation could delay download start.

Secondary:
- tap intent during pre-download verification was not explicitly queued in the audio bubble UI, so users experienced a "dead tap" period.

Tertiary:
- media bubbles were effectively always treated as visible in `ChatScreen`, allowing additional background media work in long lists.

#### Follow-up Fix Sequence (February 19)

1. Make `"downloading"` DB write best-effort/non-blocking in `ensureMedia()` ✅.
2. Add single-flight guard in `ensureMedia()` keyed by bucket/file target to dedupe concurrent downloads ✅.
3. Cache media directory initialization (`getMediaDirOnce`) to avoid repeated directory checks ✅.
4. Queue user tap intent in `AudioMessageBubble` while verification is running ✅.
5. Add explicit user states: `"Preparing download..."` and `"Preparing attachment..."` ✅.
6. Gate per-message media `isVisible` using `FlatList` viewability in `ChatScreen` ✅.
7. Add regression test for concurrent `ensureMedia()` calls (single network download expected) ✅.

#### Follow-up Expected vs Bug Classification

| Behavior | Classification | Notes |
|---|---|---|
| download waits behind DB queue before network starts | BUG | unnecessary precondition caused delayed first response |
| no visual feedback during pre-download prep | BUG | perceived dead tap |
| one short "Preparing..." delay on weaker phones | EXPECTED | verification + queue drain still required in some cases |
| improved but non-zero startup latency under heavy load | EXPECTED | bounded by device/storage/network conditions |

#### Files Modified (follow-up)

- `services/media.ts`
- `services/__tests__/media.test.ts`
- `src/components/AudioMessageBubble.tsx`
- `src/screens/ChatScreen.tsx`

#### Follow-up Verification

1. `npm run lint`
2. `npm run test:media-regression`
3. Manual verification on lower-end device:
   - enter chat with undownloaded audio
   - tap download immediately after entering
   - expect immediate visual state (`Preparing...` then `Downloading...`)
   - expect one tap to be sufficient; repeated taps should not trigger duplicate downloads
4. Observed outcome (Feb 19): latency remains slightly visible on weaker devices but response is dramatically improved and acceptable.

### Seen-Anchor History Sync Window (February 25, 2026)

Status: ✅ Implemented.

#### Problem Statement

Previous sync used a fixed server query window (`limit(50)`), so vault rebuilds (reinstall/clear) could lose older local history beyond the latest 50 server messages.

#### Required Behavior

1. Use the oldest message **seen by the user in chat UI** as the history anchor.
2. From that anchor, additionally sync 25 older messages (regardless of sender).
3. If user scrolls further up and sees older messages, move anchor and fetch the next older context slice.
4. Keep behavior conversation-scoped (including past shuffle groups).

#### Final Implementation

1. Added `conversation_sync_state` table in SQLite to persist oldest seen anchor per conversation.
2. Added `noteSeenMessage(conversationId, createdAt)` in `services/sync.ts`.
3. `ChatScreen` now uses `FlatList` viewability to detect oldest visible message, writes seen anchor, and triggers debounced sync.
4. `syncMessages()` now fetches using a dynamic window:
   - incremental newer slice from local newest
   - viewed-range backfill when anchor is older than local oldest
   - extra older-context fetch up to 25 messages beyond seen anchor
5. Existing per-conversation single-flight and message-id dedupe remain in place.

#### Files Modified

- `lib/db.ts`
- `services/sync.ts`
- `src/screens/ChatScreen.tsx`
- `services/__tests__/sync.test.ts`
- `lib/__tests__/db.test.ts`

#### Verification

1. `npm test -- sync.test.ts useLocalChat.test.tsx lib/__tests__/db.test.ts`
2. `npm run lint`

Expected outcome:
- tests and lint pass
- scrolling up to older messages causes vault to expand history from the new seen anchor plus 25 older messages.

### Sync + Vault Hardening Pass (February 25-26, 2026)

Status: ✅ Implemented.

#### Problem Scope

Follow-up hardening addressed several low/medium-risk gaps discovered during review:

1. sync transaction boundary and query safety
2. local query safety (`IN (...)` construction)
3. sync failure visibility in chat UI
4. date-parse edge handling for backfill guards
5. unbounded pagination safety
6. production log noise
7. schema/index tuning for common query paths
8. vault clear atomicity
9. reconciliation throughput for large attachment sets

#### Final Implementation

1. **Attachment metadata resolution remains outside DB transaction** (`services/sync.ts`):
   - storage metadata (`storage.getFile`) is resolved before transaction work.
   - transaction is now reserved for DB-only message upserts.

2. **Backfill timestamp guard hardened** (`services/sync.ts`):
   - finite checks are applied before comparing parsed dates for viewed-backfill bounds.
   - invalid bounds now emit a warning and skip only that backfill branch safely.

3. **Pagination safety cap added** (`services/sync.ts`):
   - paginated fetch now has a max-page guard (`MAX_SYNC_PAGES`) to prevent pathological full-history loops.
   - existing cursor-loop protection remains in place.

4. **Debug logging gated to development** (`services/sync.ts`, `hooks/useLocalChat.ts`):
   - verbose operational logs moved behind `NODE_ENV === 'development'` helpers.
   - warnings/errors remain visible for operational issues.

5. **Attachment query parameterization applied** (`hooks/useLocalChat.ts`):
   - `WHERE messageId IN (...)` now uses placeholders + params array.
   - removes manual SQL string interpolation for IDs.

6. **Sync error UX surfaced in chat** (`hooks/useLocalChat.ts`, `src/screens/ChatScreen.tsx`):
   - `useLocalChat` now exposes `syncError`.
   - chat screen renders a non-blocking warning banner while continuing to show cached local rows.
   - empty-state copy is suppressed when an error banner is active to avoid misleading “No messages yet”.

7. **`useLocalChat` return memoized** (`hooks/useLocalChat.ts`):
   - hook return object is wrapped in `useMemo` to avoid unnecessary identity churn for consumers.

8. **Schema/index improvements** (`lib/db.ts`):
   - added `idx_attachments_messageId` for attachment lookups/cleanup by `messageId`.
   - added composite `idx_messages_conv_createdAtMs` for dominant `conversationId + createdAtMs` query pattern.

9. **`clearVault` made atomic** (`lib/db.ts`):
   - table clears now execute inside a single transaction to avoid partial DB-cleared states on interruption.

10. **Reconciliation performance hardened** (`lib/db.ts`, `services/storageManagement.ts`):
   - file-system probes/deletes now run with bounded concurrency.
   - DB updates are applied in transactional batches after probe phase.
   - keeps DB serialization guarantees while reducing total reconciliation time on large media sets.

#### Files Modified

- `services/sync.ts`
- `services/__tests__/sync.test.ts`
- `hooks/useLocalChat.ts`
- `hooks/__tests__/useLocalChat.test.tsx`
- `src/screens/ChatScreen.tsx`
- `lib/db.ts`
- `lib/__tests__/db.test.ts`
- `services/storageManagement.ts`
- `services/__tests__/storageManagement.test.ts`

#### Verification

1. `npm test -- sync.test.ts useLocalChat.test.tsx db.test.ts storageManagement.test.ts`
2. `npm run lint`

Expected outcome:
- tests and lint pass
- sync failures remain non-fatal to local read path and are now user-visible
- reconciliation remains race-safe while scaling better for high attachment counts
- frequent message/attachment lookups use indexes aligned with query shape

### Transient Image Download Error Flash (March 2, 2026)

Status: ✅ Resolved.

#### User-Reported Symptoms

1. Fresh install (no cached media) → navigate to an older (past group) chat with images.
2. With auto-download enabled, a brief red error message appears under the image:
   `Downloaded file is incomplete (expected 5037280 bytes, got unknown)`
3. Error disappears on its own after a moment; image displays correctly.

#### Root Cause Analysis

Primary:
- `ensureMedia()` post-download verification only retried when *both* candidate file paths were completely missing (`allMissing`).
  If the file existed on disk but its size metadata had not fully flushed (common FS timing lag on some devices), verification failed immediately without retry.

Secondary:
- the `isLikelyCompleteLocalFile` helper treats `actualSize === null` as "likely complete" (optimistic), but a partially-flushed file could report a concrete size *smaller* than expected.  On retry the same file could flip to null size, overriding the earlier undersized reading and incorrectly accepting the file.

Tertiary:
- auto-download error was surfaced in the chat bubble UI identically to manual download errors, causing a confusing red flash that resolved on its own.

#### Fix Sequence

1. Broaden verification retry condition from `!verifiedUri && allMissing` to `!verifiedUri`, and retry up to twice with 200ms + 300ms backoff ✅.
2. Add integrity guard (`observedConcreteSize`): if any probe returns a concrete undersized reading, subsequent probes returning null size cannot override that finding ✅.
3. Remove now-unused `allMissing` from `probeCandidates` return shape ✅.
4. Suppress auto-download errors in `ImageMessageBubble` UI; only manual (tap-to-download) errors are shown to the user ✅.

#### Expected vs Bug Classification

| Behavior | Classification | Notes |
|---|---|---|
| brief red error flash during auto-download | BUG | FS metadata lag caused false-positive verification failure |
| undersized file accepted via null-size retry | BUG | optimistic null-size path could override concrete undersized reading |
| error not shown for auto-download failures | EXPECTED | transient FS issues self-resolve; user sees error only on manual tap |

#### Files Modified

- `services/media.ts`
- `services/__tests__/media.test.ts`
- `src/components/ImageMessageBubble.tsx`

#### Verification

1. `npm run test:media-regression`
2. `npm run lint`
3. Manual verification:
   - clear app data (fresh state, no cached media)
   - navigate to an older past-group chat with images
   - with auto-download on, images should appear without any red error flash
   - manually tap download on a failed image to confirm error text still appears for user-initiated downloads

## Operational Troubleshooting

### Chat media keeps re-downloading

- confirm `attachments.localPath` uses relative `chat_media/...`
- run storage refresh in settings to trigger reconciliation path
- ensure message upsert path remains `ON CONFLICT DO UPDATE`

### Brief error flash under images during auto-download

- typically caused by FS metadata lag after download completes; verification retries should handle it
- if still observed, check that `ensureMedia` retry backoff is in place (200ms + 300ms)
- confirm `ImageMessageBubble` only surfaces `downloadError` when `manualDownloadRef.current` is true
- persistent errors (not transient flash) indicate a genuine download failure — check network and storage bucket access

### Auto-download not triggering

- check Wi-Fi-only setting and current network type
- validate `maxAutoDownloadSizeMB` threshold
- verify attachment has non-null `fileSize`

### Older history missing after reinstall/clear vault

- open the target conversation and scroll up to mark older messages as seen
- wait for sync to run (realtime/polling or manual re-entry)
- confirm `conversation_sync_state.oldestSeenCreatedAt` is moving older
- remember this is per conversation; each past shuffle group needs to be opened separately

### Missing avatar/profile images

- verify `EXPO_PUBLIC_STORAGE_BUCKET_ID` points to bucket containing avatar files
- legacy avatar helpers still read from `STORAGE_BUCKET_ID`

### Onboarding modal not appearing

- check profile fields: `onboardingStatus`, `onboardingVersion`
- verify latest flow exists in `onboarding_flows` for member community
- verify `EXPO_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID`

### Report flow not visible in admin

- verify `EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` points to deployed `submit_report` function
- ensure `submit_report` execute permission includes `users`
- ensure `submit_report` variables include `APPWRITE_DATABASE_ID` (or `DATABASE_ID`) and `REPORTS_COLLECTION_ID`
- verify `submit_report` and starter admin use the same `reports` collection ID
- if submission shows "function not found", verify endpoint/project env and function ID are from the same Appwrite project

### Alumni without a school email are blocked at signup

- this is expected: the automatic mobile signup path still only accepts university/alumni email domains
- use the manual-review CTA to send applicants to starter `/manual-signup`
- verify `EXPO_PUBLIC_MANUAL_SIGNUP_URL` or `EXPO_PUBLIC_STARTER_PUBLIC_URL` is configured so the CTA can open the public starter page

### Manual-review or password-recovery link does not open

- prefer setting `EXPO_PUBLIC_MANUAL_SIGNUP_URL` to the full deployed starter `/manual-signup` URL
- if you use `EXPO_PUBLIC_STARTER_PUBLIC_URL` instead, it must point to the starter site root so the app can derive `/manual-signup` and `/account/recover`
- on device builds, use a reachable `https://` URL; `localhost` only works for local simulator/device setups with explicit networking access

### Like/comment/share actions fail

- verify `EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID` points to deployed `count_update` function
- ensure function execute permission includes current user scope (`users` or `any`)
- ensure function env vars include `POST_LIKES_COLLECTION_ID`, `POST_COMMENTS_COLLECTION_ID`, `POST_EXTERNAL_SHARES_COLLECTION_ID`
- for member comment deletion, ensure `count_update` includes `deleteCommentCascade` action (redeploy after updating function code)
- in local self-hosted Docker setups, set `APPWRITE_FUNCTION_DOCKER_HOST` if function logs show localhost endpoint rewrite/connectivity failures
- verify post interaction collection IDs in mobile `.env` match the actual Appwrite table IDs


## Vault.md Full Reference

The section below is included to preserve the full historical and technical detail from `mobile-app/Vault.md` (which is deprecated and since been removed from the codebase).

# Chat Vault & Media System

This document outlines the architecture, implementation status, and remaining tasks for the "Local-First" Chat Vault system in the mobile application.

## Architecture Overview

The system transitions the Chat experience from a server-first polling model to a **Local-First** architecture. This ensures messages are readable offline, provides instant "optimistic" UI, and handles media efficiently without repeated network requests.

### Core Components

1.  **Chat Vault (`lib/db.ts`)**:
    *   **Technology**: SQLite (via `expo-sqlite`).
    *   **Role**: The single source of truth for the Chat UI.
    *   **Architecture**:
        *   **WAL Mode**: Enabled (`PRAGMA journal_mode = WAL`) for high-concurrency non-blocking reads.
        *   **SafeDatabase**: A custom wrapper strictly serializes all DB operations (Reads, Writes, Transactions) into a single Promise queue to prevent `INVALID_STATE_ERR`.
    *   **Data**: Stores `messages`, `attachments`, and per-conversation sync-anchor state.
    *   **Schema**:
        *   `messages` (id, conversationId, body, type, ...)
        *   `attachments` (id, messageId, localPath, downloadStatus, fileSize, ...)
        *   `conversation_sync_state` (conversationId, oldestSeenCreatedAt, oldestSeenCreatedAtMs, updatedAt)

2.  **Sync Engine (`services/sync.ts`)**:
    *   **Strategy**: "Upsert" logic. Merges server data (Appwrite) into SQLite.
    *   **Caching Logic**: Synced messages (Text, Media, Bot responses) are kept locally indefinitely; history scope expands using an oldest-seen anchor + 25 older context window.
    *   **Trigger**: Sync is triggered when entering chat, realtime/polling updates, send/upload actions, and seen-anchor changes from chat viewability.
    *   **Constraint**: One attachment per message (1:1 relationship enforced).
    *   **Concurrency**: Includes per-conversation single-flight protection to avoid overlapping network requests.

3.  **Media Manager (`services/media.ts`)**:
    *   **Role**: Handles file download decisions and execution.
    *   **Storage**: Files saved to `FileSystem.documentDirectory + chat_media/`.
    *   **Intelligence**: Centralized `shouldAutoDownload()` checks settings, network type, and file size.
    *   **Robustness**: Explicitly tracks `downloading` state in DB to handle crashes/restarts.

4.  **Storage Management (`services/storageManagement.ts`)**:
    *   **Role**: Calculates disk usage and performs cleanup.
    *   **Capabilities**: Global cache clear (orphaned files) and per-chat selective deletion.
    *   **Calculation**: Aggregates usage from the `attachments` table (SQLite) and cross-references with actual files on disk.

---

## Implementation Status

| Feature | Status | Notes |
| :--- | :--- | :--- |
| **Database Foundation** | ✅ Complete | WAL Mode enabled + Global Serialized Queue implemented. |
| **Sync Engine** | ✅ Complete | Handles text/media/bot sync with oldest-seen anchor and +25 older context expansion. |
| **Message Sending** | ✅ Complete | "1 Image = 1 Message" logic with optimistic "Uploading" UI. |
| **Image Caching** | ✅ Complete | Smart auto-download with "WiFi Only" & size limits. |
| **Video Caching** | ✅ Complete | Includes auto-download logic respecting user settings. |
| **File/Audio Caching** | ✅ Complete | Auto-download logic fully integrated in `FileMessageBubble`. |
| **Storage Settings** | ✅ Complete | WeChat-style management (Breakdown by chat, selective clear). |
| **Robustness** | ✅ Complete | Tracks `downloading` state; migrated to modern FileSystem API. |
| **Storage Separation** | ✅ Complete | Implements Dual Bucket architecture (Chat vs Feed). |

---

## Storage Architecture (Buckets)

The application uses two distinct storage buckets to handle different retention requirements:

| Bucket | Purpose | Retention Policy | Appwrite ID Config |
| :--- | :--- | :--- | :--- |
| **Chat Bucket** | User-generated chat media (Images/Videos in DM & Groups) | **15 Days** (Server-Side) | `EXPO_PUBLIC_CHAT_STORAGE_BUCKET_ID` ("chatMedia") |
| **Feed Bucket** | Official/Admin Feed posts (Announcements, News) | **Permanent** | `EXPO_PUBLIC_FEED_STORAGE_BUCKET_ID` |

*   **Chat Uploads**: `ChatScreen.tsx` explicitly uploads to the **Chat Bucket** so files are subject to auto-cleanup on the server (while remaining cached forever locally in the Vault).
*   **Legacy Compatibility**: The Sync engine checks the `bucketId` field on each message. If missing (legacy messages), it defaults to `CHAT_BUCKET_ID` (for new/migrated messages) or respects the explicitly stored ID from `FEED_BUCKET_ID` if applicable.

---

## Q&A: Local Vault Logic

**Q: What is the caching logic?**
**A:** Pure text messages, media metadata, and files are cached into the Vault (SQLite + FileSystem). Syncing happens via `services/sync.ts` when chat opens, realtime/polling events occur, messages are sent, and when the oldest-seen anchor moves older. The server's 15-day retention policy does *not* apply to synced local rows; they remain until cleared by the user.

**Q: How does historical sync expansion work?**
**A:** The app stores the oldest message the user has *seen* in each conversation (`conversation_sync_state`). On top of syncing viewed range, it fetches up to 25 older messages beyond that anchor. If the user scrolls up further and sees older messages, the anchor shifts and sync expands again.

**Q: How is storage usage calculated?**
**A:** Storage usage is calculated by keying off the `attachments` table in SQLite, summing `fileSize` for rows where `downloadStatus = 'completed'` and `localPath` is not null. It also verifies these files exist on disk.
*   *Note*: If there are only a few pure text messages, usage will show as close to **0 KB** in the "Storage" screen because that screen tracks **Media** (files) usage, not the negligible size of SQLite text rows.

**Q: Does it cache messages from bot?**
**A:** **Yes.** The sync engine treats all messages equally regardless of `senderId`. Bot messages (text or potentially media) are synced and stored in SQLite just like user messages.

**Q: Has Robust Download State been implemented?**
**A:** **Yes.** `services/media.ts` now runs `UPDATE attachments SET downloadStatus = 'downloading'` *before* the async download begins. If the app crashes, the status remains `downloading` (or `pending` if reset on boot), preventing the UI from assuming it's done or stuck in limbo.

**Q: How is concurrency handled?**
**A:** We use a double-layer strategy:
1.  **WAL Mode**: SQLite is configured for Write-Ahead Logging to allow checking DB status without locking the entire file.
2.  **App-Level Mutex**: A `SafeDatabase` class wraps all calls (`runAsync`, `getAllAsync`, `withTransactionAsync`) in a single Promise chain. This ensures that even if UI reads and background Sync writes overlap in time, they are executed sequentially by the JavaScript engine, preventing `INVALID_STATE_ERR`.

---

## Appwrite Schema Requirements

The following attributes must be manually added to the Appwrite **`messages`** collection to support the Vault:

| Attribute | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `bucketId` | String | No | Storage bucket ID. |
| `fileId` | String | No | Unique file ID. |
| `mimeType` | String | No | MIME type (e.g., `video/mp4`). |
| `fileName` | String | No | Original filename. |
| `fileSize` | Integer | No | Size in bytes (Critical for auto-download logic). |

*Note: `body` and `type` should already exist.*

---

## Missing Tasks & Roadmap

*All core features and technical debt items from previous phases have been completed.*

---

## Bug Investigation Log: Media Persistence Issue (January 2026)

### Issue Summary
**Date:** January 27, 2026
**Status:** ✅ Resolved

Downloaded media files were reverting to "undownloaded" state after restarting the dev server, despite files still existing on disk.

---

### 1. User-Reported Symptoms

1. **Images turning black** - Images in chat would display correctly initially, then turn black when scrolling away and back
2. **Audio download infinite spinner** - Tapping download on audio files would show a spinner that never stopped, sometimes leading to app crash
3. **Media reverting to undownloaded state** - After restarting the dev server (`npx expo start -c`) or re-entering the chat, previously downloaded media files would show as needing to be downloaded again
4. **Storage usage inconsistency** - Storage usage display would jump around unpredictably

---

### 2. Investigation Journey

#### Initial Hypotheses

| Hypothesis | Investigation | Result |
|------------|---------------|--------|
| Race conditions in verification logic | Added extensive logging to track component state | Partially contributing |
| Absolute vs relative path storage | Checked DB values, found inconsistent path formats | Fixed but not root cause |
| `localUri` in dependency array causing loops | Removed from useEffect dependencies | Helped symptoms |
| Stuck `downloading` status on crash | Added reconciliation on app boot | Helped but not root cause |
| SQLite transaction isolation | Moved attachment sync outside transaction | No change |

#### Key Discovery Through Logging

Added logging to `syncMessages()` and observed:

```
[Sync] Inserted new attachment: 16fd5
[Sync] Inserted new attachment: bb7e5
```

These attachments **already existed** with `completed` status and valid `localPath`. The sync was treating them as new every time, meaning existing rows were being deleted.

#### Root Cause Identified

The culprit was in `services/sync.ts`:

```typescript
// PROBLEMATIC CODE
await tx.runAsync(
  'INSERT OR REPLACE INTO messages (id, conversationId, ...) VALUES (?, ?, ...);',
  [...]
);
```

**Why this was destructive:**

SQLite's `INSERT OR REPLACE` is actually **DELETE + INSERT** under the hood. The `attachments` table has a foreign key:

```sql
CREATE TABLE attachments (
  ...
  messageId TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  ...
);
```

Every time `syncMessages()` ran:
1. `INSERT OR REPLACE` deleted the existing message row
2. `ON DELETE CASCADE` automatically deleted all related attachment rows
3. A new message row was inserted
4. We'd try to "preserve" attachment data, but the rows were already gone

---

### 3. Attempted Fixes (Chronological)

#### Fix 1: Add `verifiedRef` to Prevent Re-verification
**File:** `src/components/AudioMessageBubble.tsx`, `ImageMessageBubble.tsx`
**Change:** Added `verifiedRef` to skip file verification if already confirmed
**Result:** ⚠️ Helped with UI flickering, not root cause

#### Fix 2: Remove `localUri` from Dependency Arrays
**File:** `src/components/AudioMessageBubble.tsx`
**Change:** Removed `localUri` from useEffect dependencies
**Result:** ⚠️ Reduced re-render loops, not root cause

#### Fix 3: Add Download Timeout
**File:** `services/media.ts`
**Change:** Added 60-second timeout to `FileSystem.downloadAsync()`
**Result:** ✅ Prevented infinite spinner, good defensive fix

#### Fix 4: Normalize to Relative Paths
**File:** `services/media.ts`
**Change:** Always store `chat_media/{fileId}.{ext}` instead of absolute paths
**Result:** ✅ Good cleanup, easier debugging

#### Fix 5: Enhanced `reconcileDBWithDisk()`
**File:** `lib/db.ts`
**Change:** On app boot, reset any `downloading` status back to `pending`
**Result:** ✅ Fixed stuck states after crash, good defensive fix

#### Fix 6: Move Attachment Sync Outside Transaction
**File:** `services/sync.ts`
**Change:** Process attachments after transaction commits using main `db` connection
**Result:** ❌ No change - CASCADE already deleted rows inside transaction

#### Fix 7: UPDATE + INSERT Pattern for Attachments
**File:** `services/sync.ts`
**Change:** Check if attachment exists, then UPDATE or INSERT accordingly
**Result:** ❌ Rows still showed as "new" because CASCADE deleted them first

#### Fix 8: Change Messages INSERT to ON CONFLICT DO UPDATE ✅
**File:** `services/sync.ts`
**Change:**
```typescript
// BEFORE (destructive)
'INSERT OR REPLACE INTO messages (...) VALUES (...);'

// AFTER (safe)
`INSERT INTO messages (id, conversationId, senderId, type, body, createdAt, createdAtMs, hasAttachments)
 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
 ON CONFLICT(id) DO UPDATE SET
   type = excluded.type,
   body = excluded.body,
   hasAttachments = excluded.hasAttachments;`
```
**Result:** ✅ **ROOT CAUSE FIXED** - Attachments now persist correctly

---

### 4. Final Solution

The fix was a single change to how messages are upserted in `syncMessages()`:

**Before:**
```sql
INSERT OR REPLACE INTO messages (...) VALUES (...)
```

**After:**
```sql
INSERT INTO messages (...) VALUES (...)
ON CONFLICT(id) DO UPDATE SET
  type = excluded.type,
  body = excluded.body,
  hasAttachments = excluded.hasAttachments;
```

#### Why This Works

- `ON CONFLICT DO UPDATE` performs an **in-place update** when the row exists
- The row is never deleted, so `ON DELETE CASCADE` is never triggered
- Foreign key relationships remain intact
- Attachment data (localPath, downloadStatus) is preserved

---

### 5. Lessons Learned

1. **SQLite `INSERT OR REPLACE` is dangerous with foreign keys** - It's actually DELETE + INSERT, which triggers CASCADE deletes
2. **Always use `ON CONFLICT DO UPDATE`** for upserts when foreign keys are involved
3. **Extensive logging is essential** - The root cause was only discovered by tracing exactly what the sync was doing to the DB
4. **Symptoms can mislead** - The visible issues (images turning black, spinners) were downstream effects of a silent data deletion happening on every sync

---

### 6. Files Modified

| File | Changes |
|------|---------|
| `services/sync.ts` | Changed messages INSERT to use ON CONFLICT DO UPDATE |
| `services/media.ts` | Added download timeout, normalized path storage, added `checkMediaExists()` |
| `lib/db.ts` | Enhanced `reconcileDBWithDisk()` to reset stuck downloading states |
| `src/components/AudioMessageBubble.tsx` | Added `verifiedRef`, cleaned up verification logic |
| `src/components/ImageMessageBubble.tsx` | Added verification logic, remote URI fallback |

---

### 7. Testing Verification

To verify the fix works:

1. Download some media files in chat
2. Exit the chat screen
3. Run `npx expo start -c` to restart with cache clear
4. Re-enter the chat
5. ✅ Media should still show as downloaded with working playback

**Logs should show:**
```
[Sync] Updated existing attachment, preserved: xxxxx completed chat_media/...
```

Instead of:
```
[Sync] Inserted new attachment: xxxxx
```

---

## Bug Investigation Log: Audio Download UI Not Updating (January 2026)

### Issue Summary
**Date:** January 27, 2026
**Status:** ✅ Resolved

Audio download button would complete downloads in the background, but the UI remained stuck on a spinner indefinitely. The app would sometimes freeze or crash.

---

### 1. User-Reported Symptoms

1. **Download button not responding to first tap** - Multiple taps required before download started
2. **Forever spinning after download completes** - Logs showed "Download completed" but UI kept showing spinner
3. **Screen freezes** - Unable to navigate to other screens, app became unresponsive
4. **Crash to desktop (CTD)** - App would crash after prolonged spinning
5. **Older audio files need more taps** - Files further back in chat history required more attempts

---

### 2. Root Cause Analysis

#### Primary Cause: Excessive Console Logging

The most severe issue (freeze + CTD) was caused by **excessive console.log statements during render**:

- `useAudioPlayerStatus` hook updates frequently (every frame during playback with `currentTime`)
- Debug logs were placed in render path and useEffect hooks
- Every state change triggered logs, which triggered more re-renders
- JS thread got flooded, causing freeze and eventual crash

#### Secondary Cause: React Native State Batching in Async Callbacks

After download completed inside an async function:
```typescript
const uri = await ensureMedia(...);
setLocalUri(uri);      // State set
setDownloading(false); // State set
// But no re-render happened!
```

React Native sometimes doesn't flush state updates inside async callbacks properly, especially in FlatList items.

#### Tertiary Cause: FlatList Recycling

When scrolling through chat, FlatList recycles components. Refs get reset when a component is recycled, requiring re-verification of file existence on disk. This is why older files (further in scroll history) needed more taps.

---

### 3. Attempted Fixes (Chronological)

#### Fix 1: Add `localUriRef` Guard
**File:** `AudioMessageBubble.tsx`
**Change:** Added ref to track localUri and guard useEffect from re-running
**Result:** ⚠️ Helped with race conditions, not the main issue

#### Fix 2: Remove Excessive Logging ✅
**File:** `AudioMessageBubble.tsx`, `media.ts`
**Change:** Removed ALL console.log statements from render path and frequent useEffects
**Result:** ✅ **Fixed freeze and CTD** - JS thread no longer flooded

#### Fix 3: Use `setTimeout(0)` for State Updates ✅
**File:** `AudioMessageBubble.tsx`
**Change:** Wrap state updates in setTimeout to force flush on next tick
```typescript
setTimeout(() => {
  setDownloading(false);
  setLocalUri(uri);
}, 0);
```
**Result:** ✅ State updates now trigger re-render consistently

#### Fix 4: Use Ref as Fallback for State ✅
**File:** `AudioMessageBubble.tsx`
**Change:** Use `localUriRef.current` as fallback when state doesn't update
```typescript
const effectiveLocalUri = localUri || localUriRef.current;
const isReadyToPlay = !!effectiveLocalUri;
```
**Result:** ✅ UI shows correct state even if React batching fails

#### Fix 5: Add Dynamic Key to Force Re-render ✅
**File:** `AudioMessageBubble.tsx`
**Change:** Add key that changes when download completes
```typescript
<View key={`audio-${attachment.id}-${isReadyToPlay ? 'ready' : 'pending'}`}>
```
**Result:** ✅ Forces React to treat as new component, ensuring re-render

#### Fix 6: Add "Verifying..." User Feedback ✅
**File:** `AudioMessageBubble.tsx`
**Change:** Show "Verifying..." text during file existence check
**Result:** ✅ Users understand why there's a brief delay on first tap

---

### 4. Expected vs Bug Classification

| Behavior | Classification | Explanation |
|----------|----------------|-------------|
| Freeze/CTD from logging | **BUG** | Performance issue from excessive logging in render path |
| UI not updating after download | **BUG** | React Native state batching issue in async callbacks |
| Older files needing more taps | **EXPECTED** | FlatList recycling resets component refs; verification needed each mount |
| Brief delay before download starts | **EXPECTED** | File existence verification runs before determining if download needed |

---

### 5. Final Solution Summary

The complete fix involved:

1. **Remove all debug logging** from render path and frequent hooks
2. **Use `setTimeout(0)`** to force state updates to flush
3. **Use ref as fallback** (`effectiveLocalUri`) for when state batching fails
4. **Add dynamic key** to force component re-render on state change
5. **Add user feedback** ("Verifying...") so users know something is happening

---

### 6. Files Modified

| File | Changes |
|------|---------|
| `src/components/AudioMessageBubble.tsx` | Removed logging, added setTimeout for state, effectiveLocalUri fallback, dynamic key, "Verifying..." text |
| `services/media.ts` | Removed verbose logging |

---

### 7. Key Takeaways

1. **Never put console.log in render path** for components with high-frequency updates (audio players, animations)
2. **State updates in async callbacks** may not trigger re-renders in React Native - use setTimeout(0) as workaround
3. **FlatList recycling** means you can't rely on refs persisting - verify state on each mount
4. **User feedback is critical** - even expected delays should be communicated to users

---

### 8. Follow-up Addendum: Download Start Latency (February 2026)

### Follow-up Summary
**Date:** February 19, 2026  
**Status:** ✅ Mitigated (not fully eliminated by design)

After the January fix, freeze/CTD and stuck-spinner issues were resolved, but users still observed first-tap latency before download visibly started, especially on weaker phones.

---

### Follow-up Symptoms

1. **Tap delay before download starts** - first tap appears inactive for a short period
2. **Latency depends on device performance** - faster devices show near-instant start; slower devices expose delay
3. **Latency reduced after staying in chat screen** - suggests initialization/queue contention effects

---

### Follow-up Root Cause

#### 1) Download start depended on serialized DB queue

`ensureMedia()` previously awaited:
```typescript
await db.runAsync('UPDATE attachments SET downloadStatus = ? WHERE id = ?;', ['downloading', id]);
```

Since all DB calls are serialized through `SafeDatabase`, this could block network start behind unrelated queue work (sync/reconciliation), causing delayed response after tap.

#### 2) No explicit queued-intent state in audio bubble

If tap happened while verification was still running, UI did not clearly represent "tap accepted, preparing", which felt like a dead tap.

#### 3) Over-broad visibility scope in chat media bubbles

Media bubbles were treated as visible more broadly than necessary, increasing background work in long threads.

---

### Follow-up Fixes Applied

1. **Non-blocking status transition** in `ensureMedia()`:
   - keep DB status update as best-effort
   - do not block download start on `downloadStatus = 'downloading'`
2. **Single-flight guard** in `ensureMedia()`:
   - added in-memory map keyed by `bucketId:fileId.ext`
   - concurrent callers share one in-flight promise (prevents duplicate download races)
3. **Media directory initialization caching**:
   - `getMediaDirOnce()` avoids repeated directory checks in hot path
4. **Tap intent queue + explicit prep states** in `AudioMessageBubble`:
   - queued tap while verifying
   - new labels: `"Preparing download..."`, `"Preparing attachment..."`
5. **Viewability-driven visibility** in `ChatScreen`:
   - per-item visibility from `FlatList` viewability callback
   - pass accurate `isVisible` to media bubbles to reduce off-screen workload
6. **Regression test for concurrency**:
   - added coverage to confirm concurrent `ensureMedia()` calls dedupe to a single download

---

### Follow-up Validation

Automated:
- `npm run lint` ✅
- `npm run test:media-regression` ✅

Behavioral outcome:
- first-tap responsiveness is dramatically improved
- residual short prepare delay may still appear on weaker devices under queue/load conditions
- current behavior accepted as stable and user-satisfactory

---

### Follow-up Files Modified

| File | Follow-up Changes |
|------|-------------------|
| `services/media.ts` | non-blocking downloading status write, single-flight guard, media-dir init caching |
| `services/__tests__/media.test.ts` | concurrent ensureMedia dedupe regression test |
| `src/components/AudioMessageBubble.tsx` | queued tap intent + explicit prepare UI state |
| `src/screens/ChatScreen.tsx` | per-message viewability/visibility wiring |
