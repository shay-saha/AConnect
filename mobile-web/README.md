# AlumniConnect Mobile Web (`mobile-web`)

Mobile-first Next.js client for AlumniConnect end users who prefer browser access instead of installing the React Native app.

## 1. Project Purpose

`mobile-web` provides a lightweight, smartphone-first web experience for core member flows:

- account sign-in/sign-up (automatic university-domain OTP path + manual-review fallback link)
- community join
- feed browsing (including media-rich feed posts)
- external share link entry (`/shared/post/[shareId]`) that opens a dedicated single-post page
- group and friend chat (web chat is text-only)
- profile view/edit
- onboarding questionnaire and update prompts

This app is intentionally opinionated in places to reduce web complexity and server pressure.

## 2. Current Product Scope

### Included

- welcome page with rotating quote and Connect entry point
- auth flow with Appwrite sessions, starter manual-review fallback, and starter password recovery link
- join-community flow by invite code
- member shell with 3 bottom tabs (`Feed`, `My Group`, `Friends`)
- feed with paginated posts and media rendering
- music metadata + custom in-card audio controls
- group and direct-message chat surfaces
- profile viewer + edit profile
- onboarding modal and onboarding-update banner
- unit/integration test suite with Jest

### Explicit Web Rules

- chat is **server-first** (no local-first vault on web)
- chat composer is **text-only**
- media/file upload in chat is **disabled**
- incoming media messages in chat are replaced with:
  - `Sorry you can't view this message in web, please use your mobile app instead.`

## 3. Tech Stack

- Next.js 15 (App Router)
- React 19
- TypeScript
- Appwrite Web SDK
- Jest + `ts-jest` + Testing Library

## 4. Quick Start

### Prerequisites

- Node.js 22+ (aligned with CI)
- npm
- Appwrite project with required database/collections/buckets

### Install

```bash
cd mobile-web
npm install
```

### Environment Setup

Use `.env.example` as the baseline.

```bash
cp .env.example .env.local
```

Fill all values in `.env.local` using your Appwrite project IDs.

### Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Build/Serve

```bash
npm run build
npm run start
```

## 5. Environment Variables

All runtime variables are public (`NEXT_PUBLIC_*`). Use `.env.example` as the baseline and define the auth/manual-review variables below explicitly in deployed environments.

### Required for app bootstrap

- `NEXT_PUBLIC_APPWRITE_ENDPOINT`
- `NEXT_PUBLIC_APPWRITE_PROJECT_ID`

### Database and collection IDs

- `NEXT_PUBLIC_DATABASE_ID` (preferred)
- `NEXT_PUBLIC_APPWRITE_DATABASE_ID` (legacy fallback alias)
- `NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID`
- `NEXT_PUBLIC_PROFILES_COLLECTION_ID`
- `NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID`
- `NEXT_PUBLIC_POSTS_COLLECTION_ID`
- `NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID` (defaults to `post_external_shares` if omitted)
- `NEXT_PUBLIC_MESSAGES_COLLECTION_ID`
- `NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID`
- `NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID`
- `NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID`
- `NEXT_PUBLIC_REPORTS_COLLECTION_ID`
- `NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID` (defaults to `music_metadata` if omitted)

### Storage bucket IDs

- `NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID` (preferred)
- `NEXT_PUBLIC_STORAGE_BUCKET_ID` (legacy fallback alias for feed bucket)
- `NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID`
- `NEXT_PUBLIC_THUMBNAILS_BUCKET_ID`

### Access control and function IDs

- `NEXT_PUBLIC_ADMIN_TEAM_ID` (used to block admin accounts from member mobile-web login)
- `NEXT_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID` (required for the OTP signup finalize flow; defaults to `complete_signup` if omitted)
- `NEXT_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` (recommended; defaults to `submit_report` if omitted)
- `NEXT_PUBLIC_MANUAL_SIGNUP_URL` (recommended absolute starter `/manual-signup` URL; `/account/recover` is derived from this host)

## 6. App Navigation and Route Map

### Authentication and entry routes

- `/`:
  - welcome page for signed-out users
  - auto-redirect to `/feed` if authenticated with membership
  - auto-redirect to `/join` if authenticated without membership
- `/login` (includes a starter password-recovery link)
- `/signup` (keeps the automatic university-domain signup flow and links to starter manual review)
- `/join`
- `/shared/post/[shareId]` (external share entry; requires login + same community, then renders only that post with a `Back to all posts` action)

### Member routes

- `/feed`
- `/groups`
- `/friends`
- `/profile`
- `/profile/edit`
- `/settings`
- `/chat/[conversationId]`
- `/group/[groupId]`

### Bottom tab behavior

Bottom tabs are only shown on:

- `/feed`
- `/groups`
- `/friends`

Tab config lives in `src/lib/navigation/memberTabs.ts`.

## 7. Architecture Overview

### Root and layouts

- `src/app/layout.tsx`: global HTML shell
- `src/app/page.tsx`: welcome page + auth-aware redirect
- `src/app/(member)/layout.tsx`: protected member shell, onboarding checks, bottom-tab host

### Appwrite integration

- `src/lib/publicEnv.ts`: env normalization + fallback logic
- `src/lib/appwrite.ts`: Appwrite client and exported IDs
- `src/lib/collections.ts`: centralized collection/bucket exports

### Auth/session state

- `src/lib/auth/AuthContext.tsx`:
  - session bootstrap (`account.get`)
  - profile auto-provisioning if missing
  - membership load
  - login/signup/logout actions
  - handles Appwrite “session already active” by reusing or replacing current session
- `src/app/(auth)/signup/page.tsx`:
  - keeps the regex/domain gate + `complete_signup` OTP flow
  - surfaces `Apply for manual review` links to starter when the user no longer has school inbox access
- `src/app/(auth)/login/page.tsx`:
  - supports safe `redirect` query param (used by `/shared/post/[shareId]` flow after login)
  - links to starter `/account/recover` for password resets
- `src/app/(auth)/authExternalLinks.ts`:
  - centralizes outbound manual-review and password-recovery URLs

### Feature modules

- feed: `src/components/feed/*`, `src/app/(member)/feed/page.tsx`
- chat: `src/components/chat/*`, `src/lib/chat/*`
- friends: `src/components/friends/*`, `src/app/(member)/friends/page.tsx`
- groups: `src/components/groups/*`, `src/app/(member)/groups/page.tsx`
- profile: `src/components/profile/*`, `src/app/(member)/profile*`
- onboarding: `src/components/onboarding/*`

## 8. Key Feature Behavior

### Authentication

- automatic signup still enforces the university/alumni email-domain gate and finalizes via `complete_signup`
- applicants who no longer have access to their school inbox are redirected to starter `/manual-signup`
- `Forgot password?` points to starter `/account/recover`

### Feed

- paginated server fetch from posts collection
- fetches file metadata in batches for media classification
- supports `focusPostId` query parameter for explicit feed deep-link focus/highlight
- focused-post navigation uses container-based scroll + retry verification to avoid nested-scroll bounce and keep highlight visible on mobile browsers
- `/shared/post/[shareId]` validates share token + community membership, then renders the post directly and shows clear error states for unavailable links or cross-community access
- shared-link route renders only the target post (instead of redirecting into feed scroll logic), with a top-left `Back to all posts` action for reliable navigation
- media handling:
  - videos use thumbnail-first rendering and load video player only when user clicks play
  - images use adaptive grid layouts for 1, 2, 3, and 4+ images
  - audio uses custom controls + metadata/lyrics lookup (`music_metadata`)

### Music metadata path

`FeedMusicPlayer` tries metadata lookup in this order:

1. `getDocument` by `metadataDocumentId` / media id candidate
2. fallback `listDocuments` by `fileId == mediaId`

### Music player reliability (fixed)

The feed audio player had a first-play race condition where users could see `Buffering audio...` but audio would only start after an extra pause/play interaction.

Fixes implemented:

- replaced fragile fallback-state checks with explicit ref-based recovery guards
- preserved user play intent through transient media events during initial recovery
- primed authenticated blob fallback on first play for remote Appwrite URLs
- added retry-based replay logic after recovery instead of relying on a single `canplay` edge
- hardened recovery handling when pause/error ordering varies between browsers
- added `favicon.ico` to remove unrelated 404 console noise

Status:

- issue is fixed in `mobile-web`
- expected behavior is now: tap play -> short `Buffering audio...` state -> playback starts without a second user action

Notes:

- console traces from browser extensions such as `bootstrap-autofill-overlay.js` are not generated by app code and are unrelated to player state handling

### Chat (critical policy)

- chat read path is server-first (Appwrite documents + realtime/poll refresh)
- send path is strictly text payload (`type: "text"`)
- media messages are detected and replaced on render for non-senders
- reporting messages execute `submit_report` Appwrite Function (sync) instead of direct report-table writes
- server-side report policy blocks duplicate same-user reports, blocks re-report while pending, blocks re-report for blocked messages, and caps each message at 3 unique reporters

### Groups and friends

- `Groups` tab contains in-tab group conversation surface using `ChatScreen`
- member list opens within the groups surface and links to profile viewer
- `Friends` supports pending request accept/decline and DM opening

### Profile

- profile menu (top-right avatar) links to `/profile/edit`
- profile viewer can show self or other users (`/profile?userId=...`)
- edit profile supports avatar upload and updates display name/bio

### Onboarding

- member layout checks latest onboarding flow version per community
- shows modal for incomplete onboarding
- shows update banner if questionnaire version increases

## 9. Project Structure

```text
mobile-web/
  docs/
    known-limitations.md
    testing.md
  public/
  src/
    app/
      (auth)/
      (member)/
      layout.tsx
      page.tsx
      globals.css
    components/
      chat/
      feed/
      friends/
      groups/
      navigation/
      onboarding/
      profile/
    lib/
      appwrite.ts
      collections.ts
      publicEnv.ts
      auth/
      chat/
      navigation/
      welcome/
      __tests__/
  .env.example
  jest.config.js
  package.json
```

## 10. Testing Strategy

`mobile-web` uses a unit/integration testing strategy with browser-like rendering in `jsdom`.

### Test stack

- test runner: Jest
- transpilation: `ts-jest`
- DOM test environment: `jest-environment-jsdom`
- component testing: `@testing-library/react`
- assertions/matchers: `@testing-library/jest-dom`

### Test discovery and coverage config

- test file pattern: `**/__tests__/**/*.test.{ts,tsx}`
- CSS module handling in tests: `jest.styleMock.js`
- coverage source include: `src/**/*.{ts,tsx}`
- coverage source exclude: `src/**/*.d.ts`, `src/**/__tests__/**`

Relevant config files:

- `jest.config.js`
- `jest.setup.js`
- `jest.styleMock.js`

### Commands

```bash
npm run lint
npm test -- --runInBand
npm run test:coverage -- --runInBand
```

### Coverage artifacts

- text summary in terminal
- machine-readable summary: `coverage/coverage-summary.json`
- lcov: `coverage/lcov.info`
- Cobertura XML (for GitLab): `coverage/cobertura-coverage.xml`

### Current coverage baseline

Latest local run (February 23, 2026) via `npm run test:coverage -- --runInBand --watch=false`:

- statements: `80.54%` (`2165/2688`)
- branches: `64.71%` (`864/1335`)
- functions: `78.73%` (`385/489`)
- lines: `82.29%` (`1985/2412`)

### Full test suite inventory

Current suite size: `47` suites, `185` tests.

App route and layout tests:

- `src/app/__tests__/layout.test.tsx`
- `src/app/__tests__/page.test.tsx`
- `src/app/(auth)/__tests__/signupValidation.test.ts`
- `src/app/(auth)/login/__tests__/page.test.tsx`
- `src/app/(auth)/signup/__tests__/page.test.tsx`
- `src/app/(member)/__tests__/layout.test.tsx`
- `src/app/(member)/chat/[conversationId]/__tests__/page.test.tsx`
- `src/app/(member)/feed/__tests__/page.test.tsx`
- `src/app/(member)/friends/__tests__/page.test.tsx`
- `src/app/(member)/group/[groupId]/__tests__/page.test.tsx`
- `src/app/(member)/groups/__tests__/page.test.tsx`
- `src/app/(member)/join/__tests__/page.test.tsx`
- `src/app/(member)/profile/__tests__/page.test.tsx`
- `src/app/(member)/profile/edit/__tests__/page.test.tsx`
- `src/app/(member)/settings/__tests__/page.test.tsx`
- `src/app/shared/post/[shareId]/__tests__/page.test.tsx`

Component tests:

- `src/components/chat/__tests__/ChatComposer.test.tsx`
- `src/components/chat/__tests__/ChatScreen.test.tsx`
- `src/components/chat/__tests__/MessageBubble.test.tsx`
- `src/components/feed/__tests__/FeedMusicPlayer.test.tsx`
- `src/components/feed/__tests__/MediaGrid.test.tsx`
- `src/components/feed/__tests__/PostCard.test.tsx`
- `src/components/feed/__tests__/mediaGridLayout.test.ts`
- `src/components/feed/__tests__/musicLyrics.test.ts`
- `src/components/feed/__tests__/postMediaClassifier.test.ts`
- `src/components/feed/__tests__/postPaginationState.test.ts`
- `src/components/friends/__tests__/FriendsList.test.tsx`
- `src/components/friends/__tests__/friendChatPreferences.test.ts`
- `src/components/friends/__tests__/friendListMapping.test.ts`
- `src/components/friends/__tests__/friendRequestActions.test.ts`
- `src/components/groups/__tests__/GroupList.test.tsx`
- `src/components/groups/__tests__/GroupMembersPanel.test.tsx`
- `src/components/groups/__tests__/groupSelectionState.test.ts`
- `src/components/navigation/__tests__/MemberBottomTabs.test.tsx`
- `src/components/onboarding/__tests__/OnboardingModal.test.tsx`
- `src/components/onboarding/__tests__/OnboardingUpdateBanner.test.tsx`
- `src/components/onboarding/__tests__/onboardingFlowLogic.test.ts`
- `src/components/profile/__tests__/ProfileHeader.test.tsx`
- `src/components/profile/__tests__/profileTagsParser.test.ts`

Library and domain tests:

- `src/lib/__tests__/appwrite.test.ts`
- `src/lib/__tests__/publicEnv.test.ts`
- `src/lib/auth/__tests__/AuthContext.test.tsx`
- `src/lib/chat/__tests__/chatService.test.ts`
- `src/lib/chat/__tests__/messagePolicy.test.ts`
- `src/lib/chat/__tests__/messageTimestamp.test.ts`
- `src/lib/navigation/__tests__/memberTabs.test.ts`
- `src/lib/welcome/__tests__/sayings.test.ts`

### High-value regressions currently covered

- login flow remains resilient when an Appwrite session is already active
- signup validation and payload normalization
- member layout redirects (`/login`, `/join`, `/feed`) and onboarding visibility states
- join-community flow validation and outcomes (required code, invalid code, existing membership, successful membership creation)
- feed behavior (admin CTA, pagination, empty/error states, no-membership guard)
- feed media behavior (video thumbnail-first click-to-play, image fullscreen viewer, audio custom controls)
- feed audio reliability (first-tap recovery path, preserved play intent during recovery, no second tap required)
- feed lyrics behavior (dual-language line splitting and same-timestamp translation pairing with shared highlight/scroll)
- chat behavior (text-only compose, media fallback policy, send/report flows)
- groups/friends in-tab behavior and navigation links
- profile viewer/edit flows including avatar upload update path
- Appwrite env resolution and missing-key detection

### CI/CD integration

- GitLab `test_mobile_web` runs `npm ci` then `npm run test:coverage -- --runInBand`
- GitLab `lint_mobile_web` runs `npm ci` then `npm run lint`
- Cobertura output is published and consumed by GitLab coverage reporting.

### Current testing scope boundary

- unit and integration tests are in place for route, component, and domain layers
- end-to-end browser/device automation is intentionally deferred

## 11. CI/CD (GitLab)

Defined at repo root: `../.gitlab-ci.yml`.

Mobile-web specific jobs:

- `test_mobile_web`:
  - runs `npm ci`
  - runs `npm run test:coverage -- --runInBand`
  - publishes coverage artifacts including Cobertura report
- `lint_mobile_web`:
  - runs `npm ci`
  - runs `npm run lint`

Combined root coverage aggregation also includes `mobile-web/coverage/coverage-summary.json`.

## 12. Known Limitations

### Chat on web

- no media compose/upload controls (text only)
- incoming media is not viewable in web chat
- fallback message is shown instead

### Offline/storage

- no local-first vault equivalent
- no SQLite media cache behavior from RN app
- no native storage management controls

### Feature-scope differences vs RN app

- native sharing/gesture interactions are simplified on web
- some advanced RN media UX is intentionally reduced

### Testing scope

- unit tests are in place
- E2E automation is deferred

## 13. Troubleshooting

### "Missing NEXT_PUBLIC_APPWRITE_ENDPOINT or NEXT_PUBLIC_APPWRITE_PROJECT_ID"

Your env is incomplete. Start from `.env.example` and restart dev server after edits.

### CORS / Origin not allowed (403)

Add your web origin (for local dev, usually `http://localhost:3000`) as an allowed Appwrite platform/host for this project.

### Login errors when a session already exists

Auth layer handles common Appwrite active-session conflicts, but stale cookies can still interfere. Sign out and retry, or clear site cookies.

### Signup rejects personal email addresses

- this is expected: the automatic web signup path still only accepts university/alumni email domains
- the supported fallback path is starter `/manual-signup`
- verify `NEXT_PUBLIC_MANUAL_SIGNUP_URL` points to the deployed starter host so the CTA resolves correctly

### Forgot-password or manual-review link points to the wrong host

- set `NEXT_PUBLIC_MANUAL_SIGNUP_URL` to the full starter `/manual-signup` URL
- the login page derives `/account/recover` from that same host
- in deployed environments, do not leave this value pointed at `localhost`

### Feed music not playing

- verify file permissions and bucket access in Appwrite
- verify media URL is reachable from browser
- verify metadata exists in `music_metadata` (if relying on metadata fields)

## 14. Development Guidelines

- keep chat web behavior text-only unless product rules are intentionally changed
- add or update unit tests with every behavior change (do not defer)
- keep environment usage centralized in `src/lib/publicEnv.ts` and `src/lib/appwrite.ts`
- keep auth fallback URLs centralized in `src/app/(auth)/authExternalLinks.ts`
- avoid introducing local-first assumptions from RN app into web flows

## 15. Scripts Reference

From `package.json`:

- `npm run dev`: start local dev server
- `npm run build`: production build
- `npm run start`: run production server
- `npm run lint`: TypeScript type check (`tsc --noEmit`)
- `npm test`: run Jest suite
- `npm run test:watch`: watch-mode tests
- `npm run test:coverage`: run tests with coverage outputs

---

If you are new to the codebase, start with this order:

1. configure `.env.local` from `.env.example`
2. run `npm run dev`
3. walk through `/`, `/login`, `/join`, `/feed`, `/groups`, `/friends`
4. run `npm run lint && npm test -- --runInBand`
5. read `src/lib/auth/AuthContext.tsx` and `src/lib/chat/messagePolicy.ts` before changing auth/chat flows
