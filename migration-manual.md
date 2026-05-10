# AlumniConnect Appwrite Migration Manual

This document explains how to replicate this project into a **new client-owned Appwrite project**.

Scope covered:
- Human-readable runbook (step-by-step)
- Inventory of database/tables (columns + indexes + permissions)
- Buckets + permissions
- Functions (triggers/events + execute permissions + variable keys)
- Platforms to add (Web, Android, iOS)
- Secrets handling guidance (keys + where to obtain values, no secret values in repo)

---

## 1. Before You Start (Checklist)

Prepare these items before clicking through Appwrite:

1. Client-owned Appwrite account with owner/admin access.
2. Existing codebase (this repo) with these reference files:
   - `appwrite.config.json`
   - `mobile-app/.env.example`
   - `mobile-web/.env.example`
   - `starter/.env.example`
3. Production web hostnames (if already known):
   - `starter` host (public manual signup, password recovery, operator pages, admin)
   - `mobile-web` host (used for external post-share links)
   If unknown, use `localhost` first and add production later.
4. AI provider credentials (if using bot/moderation features):
   - DeepSeek API key
   - OpenAI API key
5. Admin users that should belong to the `admins` team.
6. Operator users that should belong to the `operator` team.

---

## 2. High-Level Migration Strategy

Follow this order to avoid broken dependencies:

1. Create project.
2. Configure Auth methods/security.
3. Create `admins` and `operator` teams.
4. Create Database and all tables (with exact table IDs, columns, indexes, permissions).
5. Create storage buckets, including the public manual-review evidence bucket.
6. Create and deploy functions.
7. Set function events, execute permissions, and environment variables.
8. Add platforms (Web + Android + Apple).
9. Update app env files (`starter`, `mobile-app`, and `mobile-web`) with new IDs and public starter URLs.
10. Run smoke tests.

---

## 3. Step-by-Step Runbook (Console Driven)

### Step 1: Create the new Appwrite project

1. In Appwrite Console, create a new project.
2. Save:
   - New `PROJECT_ID`
   - Endpoint (for Cloud it is region-specific, e.g. `https://<region>.cloud.appwrite.io/v1`)

Reference from current project:
- Current endpoint: `https://fra.cloud.appwrite.io/v1`
- Current project name: `AlumniConnect`

### Step 2: Configure project Auth settings

In **Project Settings -> Auth**, replicate:

- Methods:
  - `jwt`: enabled
  - `phone`: enabled
  - `invites`: enabled
  - `anonymous`: enabled
  - `email-otp`: enabled
  - `magic-url`: enabled
  - `email-password`: enabled
- Security:
  - `duration`: `31536000`
  - `limit`: `0`
  - `sessionsLimit`: `10`
  - `passwordHistory`: `0`
  - `passwordDictionary`: `false`
  - `personalDataCheck`: `false`
  - `sessionAlerts`: `false`
  - `mockNumbers`: `[]`

Operational note:
- if you keep the built-in Appwrite `email-otp` signup flow, consider scheduling the `cleanup_abandoned_signups` function hourly to remove abandoned provisional auth users that never finish OTP verification
- built-in OTP emails are sent by Appwrite Auth, not by repo code, so also configure Auth email delivery
  - self-hosted Appwrite: set SMTP for Auth email sending
  - Appwrite Cloud: configure an email provider in Appwrite

### Step 3: Create admin and operator teams used by web/admin + operator ACLs

1. Go to **Auth/Teams**.
2. Create admin team:
   - Team ID: `694453210038d44b8541` (recommended to keep same for minimum code changes)
   - Name: `admins`
3. Create operator team:
   - Team ID: `operator` (recommended)
   - Name: `operator`
4. Add client admin users to `admins` and review operators to `operator`.

Why this matters:
- Web admin access check uses the `admins` team (`starter/src/lib/isAdmin.js`).
- `GenerateThumbnail` and `parse_music_metadata` execute permissions are scoped to the `admins` team in the current setup.
- Starter operator review access uses the `operator` team (`starter/src/lib/operatorAuth.js`).
- `review_signup_request` execute permission should be scoped to the `operator` team.
- Admin-only accounts should not be treated as operator accounts unless they are also added to `operator`.

### Step 4: Create database

1. Go to **Databases / TablesDB**.
2. Create database:
   - Database ID: `69443cdc0025709cffb9` (recommended)
   - Name: `AlumniConnect_DB`
   - Enabled: `true`

### Step 5: Create all tables exactly as documented

Use the **Database Inventory** section below in this file.

Important:
- Keep table IDs exactly as listed (e.g., `profiles`, `messages`, `shuffle_runs`) to reduce env/config churn.
- Ensure `rowSecurity` and table permissions match exactly.
- Create indexes exactly as listed (including unique vs key and sort order).
- Current manual-review flow also requires `manual_signup_requests`, which may not exist in older `appwrite.config.json` exports yet.

### Step 6: Create storage buckets

Use the **Bucket Inventory** section below.

Important:
- Existing media buckets use `fileSecurity=true`.
- `manual_signup_evidence` is the exception: it should use `fileSecurity=false` with bucket-level ACLs because starter `/api/manual-signup` uploads evidence server-side for the public form.

### Step 7: Create/deploy functions

Create these functions in **Functions**:
- `shuffle_users`
- `chat_bot_handler`
- `GenerateThumbnail`
- `parse_music_metadata`
- `bookings_alumni`
- `count_update`
- `poll_vote`
- `chat_poll_vote`
- `submit_report`
- `report_reminder`
- `complete_signup`
- `cleanup_abandoned_signups`
- `block_user`
- `manage_friendships`
- `review_signup_request`

For each function:
1. Set runtime/spec/timeout as listed in **Function Inventory**.
2. Deploy code from the corresponding repo path under `functions/...`.
3. Set execute permissions and trigger events exactly as listed.
4. Add environment variables listed in **Function Variable Keys**.
5. Redeploy function after any variable change (Appwrite applies variable updates on next deployment).

Notes:
- `functions/cleanup_messages` exists in repo but is **not** present in `appwrite.config.json` export and should be treated as not deployed unless intentionally added.
- `report_reminder` uses Appwrite Messaging email delivery. Configure at least one Messaging email provider in Appwrite Console before production cutover.
- `review_signup_request` also uses Appwrite Messaging email delivery for manual-signup approval emails.
- `complete_signup` does not send the OTP email itself. Appwrite Auth sends the OTP email, and the function only prechecks duplicate emails and finalizes signup after the code is entered.
- `cleanup_abandoned_signups` is intended to run on a schedule. In Appwrite scheduled executions, no request body is usually sent, so the function runs with its default `dryRun=false` and performs real cleanup.

### Step 8: Add platforms

Because platform definitions are not present in `appwrite.config.json`, configure manually:

1. **Web platform**:
   - Hostname: `localhost` (required for local web dev)
   - Add production hostnames separately (both `starter` and `mobile-web` domains)
2. **Android platform**:
   - Package name: `com.louisl404.mobileapp`
3. **Apple platform**:
   - Bundle identifier: `com.louisl404.mobileapp`

Why exact package/bundle matters:
- Mobile Appwrite client uses `EXPO_PUBLIC_APPWRITE_PLATFORM` and defaults to `com.louisl404.mobileapp` (`mobile-app/src/lib/appwrite.ts`).

### Step 9: Configure project env files with new IDs

Update these files for the client project:

1. `mobile-app/.env`
   - Set `EXPO_PUBLIC_APPWRITE_PROJECT_ID`, `EXPO_PUBLIC_DATABASE_ID`, bucket IDs, table IDs.
   - Set poll IDs: `EXPO_PUBLIC_POLLS_COLLECTION_ID`, `EXPO_PUBLIC_POLL_VOTES_COLLECTION_ID`.
   - Set interaction IDs: `EXPO_PUBLIC_POST_LIKES_COLLECTION_ID`, `EXPO_PUBLIC_POST_COMMENTS_COLLECTION_ID`, `EXPO_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID`.
   - Set function ID: `EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID` (for server-side counter updates and comment-thread cascade deletion).
   - Set function ID: `EXPO_PUBLIC_POLL_VOTE_FUNCTION_ID` (for authoritative poll vote mutation).
   - Set function ID: `EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` (for report submission policy enforcement).
   - Set function ID: `EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID` (for duplicate-email precheck and OTP signup finalization; can stay `complete_signup` if you keep the same function ID).
   - Set `EXPO_PUBLIC_MANUAL_SIGNUP_URL` to the deployed starter `/manual-signup` URL, or set `EXPO_PUBLIC_STARTER_PUBLIC_URL` so the app can derive `/manual-signup` and `/account/recover`.
   - Set `EXPO_PUBLIC_MOBILE_WEB_BASE_URL` (or `EXPO_PUBLIC_PUBLIC_WEB_URL`) to the public `mobile-web` hostname used for external share links.
2. `starter/.env`
   - Set `NEXT_PUBLIC_APPWRITE_PROJECT_ID`, `NEXT_PUBLIC_APPWRITE_DATABASE_ID`, collection IDs, bucket IDs.
   - Set `APPWRITE_API_KEY` for starter `/api/manual-signup` (needs at least `databases.read`, `databases.write`, `storage.read`, `storage.write`).
   - Set poll IDs: `NEXT_PUBLIC_POLLS_COLLECTION_ID`, `NEXT_PUBLIC_POLL_VOTES_COLLECTION_ID`.
   - Set interaction IDs: `NEXT_PUBLIC_POST_LIKES_COLLECTION_ID`, `NEXT_PUBLIC_POST_COMMENTS_COLLECTION_ID`, `NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID`.
   - Set `NEXT_PUBLIC_SHUFFLE_FUNCTION_ID` to the new function ID of `shuffle_users`.
   - Set `NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID` to the new function ID of `count_update` (used by web admin post deletion cleanup).
   - Set `NEXT_PUBLIC_ADMIN_TEAM_ID` to admin team ID.
   - Set `NEXT_PUBLIC_OPERATOR_TEAM_ID` to the operator team ID.
   - Set `NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID` to `manual_signup_requests`.
   - Set `NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID` to `manual_signup_evidence`.
   - Set `NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID` to the deployed `review_signup_request` function ID.
   - Optional transition variable: `NEXT_PUBLIC_MOBILE_WEB_BASE_URL` (used only by deprecated `/shared/post/[shareId]` forwarder).
3. `mobile-web/.env`
   - Set `NEXT_PUBLIC_APPWRITE_ENDPOINT`, `NEXT_PUBLIC_APPWRITE_PROJECT_ID`, and `NEXT_PUBLIC_DATABASE_ID`.
   - Set table IDs including `NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID` (default `post_external_shares`).
   - Set `NEXT_PUBLIC_ADMIN_TEAM_ID`, `NEXT_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID`, and `NEXT_PUBLIC_SUBMIT_REPORT_FUNCTION_ID`.
   - Set `NEXT_PUBLIC_MANUAL_SIGNUP_URL` to the deployed starter `/manual-signup` URL so web auth pages can link to starter manual review and derive starter `/account/recover`.
   - Ensure auth + membership routes are deployed so `/shared/post/[shareId]` can render its dedicated shared-post page.

Recommendation:
- Do not rely on hardcoded fallback IDs in source. Always set explicit env vars in client deployments.

### Step 10: Smoke-test after migration

Run these checks in order:

1. Web admin login works and non-admin users are blocked from `/admin`.
2. Mobile signup/login works.
   - duplicate completed email is rejected on the signup page before a new OTP is sent
   - OTP email arrives from Appwrite Auth
   - successful OTP verification creates a member account and profile bootstrap uses bio `New member`
   - `mobile-web` signup uses the same `complete_signup` OTP path and shows the starter manual-review fallback link
   - `mobile-web` login shows the starter password-recovery link
3. Manual alumni fallback submission works.
   - signed-out applicant can open starter `/manual-signup`
   - the page rejects missing fields, non-zip uploads, and files larger than 30MB
   - a second submission from the same personal email is blocked until 7 days after the previous request
   - repeated submissions from the same IP are throttled after 3 accepted requests within 24 hours on the same starter instance
   - a successful submission creates one `.zip` file in `manual_signup_evidence` and one `pending` row in `manual_signup_requests`
4. Operator review works.
   - operator-team user can sign in to `/operator/login`
   - admin-only or non-operator accounts cannot access `/operator/requests`
   - approve creates an Appwrite user + `profiles` row, leaves membership empty, and sends the approval email with temporary password plus starter recovery link
   - reject updates the request status and review metadata without emailing the applicant
5. Starter password recovery works.
   - `/account/recover` sends a reset email
   - `/account/reset` accepts the Appwrite `userId` + `secret` link params and updates the password
6. Create a post with media (tests storage + DB + ACL).
7. Send chat media (tests `chatMedia` + `messages`).
8. Upload video/audio to feed bucket:
   - video triggers `GenerateThumbnail`
   - audio triggers `parse_music_metadata`
9. Execute `shuffle_users` from admin page and verify `shuffle_runs` updates.
10. Mention `@icebreaker` in chat and verify `chat_bot_handler` runs.
11. Booking smoke test:
   - Student can request 1 slot (and 2 consecutive slots) with an optional note.
   - Alumni can approve/reject and see the booking on Calendar.
12. Post interaction smoke test:
   - Member can like/unlike a post and sees no authorization error.
   - Member can comment and reply to another comment.
   - Member can delete their own comment; deleting a parent comment removes the full reply branch.
   - Internal share sends a `post_share` card message and opens the post in mobile feed.
   - External share creates `/shared/post/<shareId>` link on `mobile-web`; user must log in and belong to the same community, then a dedicated single-post page opens with a `Back to all posts` action.
   - External share signed-out behavior: `/shared/post/<shareId>` redirects to `/login?redirect=...`, then resumes share flow after login.
   - External share cross-community behavior: link resolves to clear error message and does not reveal cross-community post content.
13. Poll widget smoke test:
   - Admin can publish a poll post with at least two options from `starter` compose.
   - Member can vote, switch vote, and unvote from mobile feed.
   - Poll selection persists after refresh and results are shown after member vote.
   - `poll_vote` function execution returns canonical `voteCounts` and `totalVotes`.
14. Report workflow smoke test:
   - Member can submit a new report from mobile/mobile-web.
   - Report appears in starter supervision (`/admin/monitor`) as `pending`.
   - While pending, repeat reports on the same message are rejected by `submit_report`.
   - After admin blocks the message (`status=resolved`), repeat reports are rejected with blocked/final decision messaging.
   - After admin dismisses (`status=dismissed`), new reports are allowed until 3 unique reporters total for that message.
15. Report email notification smoke test:
   - On report creation, `report_reminder` execution succeeds.
   - Community admin receives `[AlumniConnect] New report submitted` email (requires Messaging provider configuration).
16. Verify counters:
    - `posts.likeCount` and `posts.commentCount` are synced by `count_update`.
    - `posts.shareCount` increments after internal/external share.
    - deleting a comment thread updates `posts.commentCount` correctly.
    - `profiles.kudosCount` increments when another user gives kudos and decrements on revoke (via `bumpKudosCount` or DB event trigger).
17. Verify post-delete cleanup:
    - Delete a poll post in starter admin and confirm `post_likes`, `post_comments`, `post_external_shares`, `poll_votes`, and `polls` rows for that `postId` are removed.

---

## 4. Database Inventory (Tables, Columns, Indexes, Permissions)

Project database count: `1`

- Database ID: `69443cdc0025709cffb9`
- Database name: `AlumniConnect_DB`
- Enabled: `true`

Table inventory below is sourced from `appwrite.config.json`.

### `profiles` (Profiles)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `update("users")`, `read("any")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `displayName` | `string` | `true` | `false` | 80 | - | - | - | - | - |
| `bio` | `string` | `false` | `false` | 1000 | - | `Welcome to my page!` | - | - | - |
| `avatarUrl` | `string` | `false` | `false` | - | `url` | - | - | - | - |
| `status` | `string` | `false` | `false` | - | `enum` | `offline` | `online, offline, busy` | - | - |
| `memberType` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `tags` | `string` | `false` | `true` | 100 | - | - | - | - | - |
| `onboardingStatus` | `string` | `false` | `false` | - | `enum` | `not_answered` | `done, not_answered, needs_update` | - | - |
| `onboardingVersion` | `integer` | `false` | `false` | - | - | `0` | - | -9223372036854776000 | 9223372036854776000 |
| `lastActivityAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `topSkills[]` | `string` | `false` | `true` | 2000 | - | - | - | - | - |
| `availableToWork` | `boolean` | `false` | `false` | - | - |`false` | - | - | - |

Indexes:
- `none`

Current behavior notes:
- `memberType` is now the canonical role field for `student` / `alumni`.
- `tags` should only contain non-role tags such as interests or year-level values; do not store `student` or `alumni` in `tags`.
- For migrated projects, backfill existing profiles by moving any legacy `student` / `alumni` tag into `memberType` and removing it from `tags`.
- The active onboarding flow should ask whether the user is `student` or `alumni` as the first required question so `memberType` is captured before other profile tags are saved.

### `profile_kudos` (profile_kudos)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `update("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `profileId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `giverId` | `string` | `true` | `false` | 100 | - | - | - | - | - |

Indexes:
- `profileId_idx` (`key`) columns=`profileId`, orders=`ASC`
- `giverId_idx` (`key`) columns=`giverId`, orders=`ASC`
- `profileId_giverId_id` (`unique`) columns=`profileId, giverId`, orders=`ASC, ASC`

### `posts` (posts)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `type` | `string` | `true` | `false` | - | `enum` | - | `Article, Video, Audio, File, Poll` | - | - |
| `title` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `content` | `string` | `false` | `false` | 20000 | - | - | - | - | - |
| `mediaUrls` | `string` | `false` | `true` | 20000 | - | - | - | - | - |
| `authorId` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `likeCount` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `commentCount` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `shareCount` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |

Indexes:
- `none`

### `polls` (polls)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `authorId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `title` | `string` | `true` | `false` | 280 | - | - | - | - | - |
| `options` | `string` | `true` | `true` | 240 | - | - | - | - | - |
| `voteCounts` | `integer` | `true` | `true` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `totalVotes` | `integer` | `true` | `false` | - | - | `0` | - | -9223372036854776000 | 9223372036854776000 |
| `resultsVisibility` | `string` | `true` | `false` | - | `enum` | `after_vote` | `after_vote, always, after_close` | - | - |
| `allowUnvote` | `boolean` | `true` | `false` | - | - | `true` | - | - | - |
| `closesAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |

Indexes:
- `communityId_idx` (`key`) columns=`communityId`, orders=`ASC`

### `poll_votes` (poll_votes)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `postId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `userId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `optionIndex` | `integer` | `true` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |

Indexes:
- `post_user_unique` (`unique`) columns=`postId, userId`, orders=`ASC, ASC`
- `postId_idx` (`key`) columns=`postId`, orders=`ASC`
- `userId_idx` (`key`) columns=`userId`, orders=`ASC`

### `chat_poll_votes` (chat_poll_votes)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `messageId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `conversationId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `communityId` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `userId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `optionIndex` | `integer` | `true` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |

Indexes:
- `message_user_unique` (`unique`) columns=`messageId, userId`, orders=`ASC, ASC`
- `messageId_idx` (`key`) columns=`messageId`, orders=`ASC`
- `conversationId_idx` (`key`) columns=`conversationId`, orders=`ASC`
- `userId_idx` (`key`) columns=`userId`, orders=`ASC`

### `post_likes` (post_likes)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `update("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `postId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `userId` | `string` | `true` | `false` | 100 | - | - | - | - | - |

Indexes:
- `postId_idx` (`key`) columns=`postId`, orders=`ASC`
- `userId_idx` (`key`) columns=`userId`, orders=`ASC`
- `potsId_userId_idx` (`unique`) columns=`postId, userId`, orders=`ASC, ASC`

### `post_comments` (post_comments)
- Database ID: `69443cdc0025709cffb9`
- Row security: `false`
- Table permissions: `create("users")`, `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `postId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `userId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `authorName` | `string` | `false` | `false` | 120 | - | - | - | - | - |
| `content` | `string` | `true` | `false` | 2000 | - | - | - | - | - |
| `parentCommentId` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `rootCommentId` | `string` | `false` | `false` | 100 | - | - | - | - | - |

Indexes:
- `postId_idx` (`key`) columns=`postId`, orders=`ASC`
- `postId_parentCommentId_idx` (`key`) columns=`postId, parentCommentId`, orders=`ASC, ASC`
- `postId_rootCommentId_idx` (`key`) columns=`postId, rootCommentId`, orders=`ASC, ASC`

Current behavior notes:
- Mobile member comment deletion is executed through `count_update` action `deleteCommentCascade` (owner-validated, server-side cascade), so collection-wide `delete("users")` permission is not required for reply-thread cleanup.

### `post_external_shares` (post_external_shares)
- Database ID: `69443cdc0025709cffb9`
- Row security: `false`
- Table permissions: `read("any")`, `create("users")`, `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `postId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `sharedBy` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `postTitle` | `string` | `true` | `false` | 200 | - | - | - | - | - |
| `postContent` | `string` | `false` | `false` | 20000 | - | - | - | - | - |
| `postType` | `string` | `false` | `false` | 32 | - | - | - | - | - |
| `postMediaUrls` | `string` | `false` | `true` | 20000 | - | - | - | - | - |
| `topComments` | `string` | `false` | `true` | 4000 | - | - | - | - | - |

Indexes:
- `postId_idx` (`key`) columns=`postId`, orders=`ASC`
- `shareBy_idx` (`key`) columns=`sharedBy`, orders=`ASC`

Current behavior notes:
- External links now resolve through `mobile-web` and require authenticated users in the same community.
- `topComments` is now a legacy compatibility column (the current mobile external-share flow writes lightweight token rows and does not depend on comment snapshots).
- Security recommendation for new deployments: remove `read("any")` from table permissions and keep `read("users")` to avoid anonymous access paths.

### `shuffle_groups` (shuffle_groups)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `active` | `boolean` | `false` | `false` | - | - | `true` | - | - | - |
| `members` | `string` | `false` | `true` | 200000 | - | - | - | - | - |
| `roundNumber` | `integer` | `false` | `false` | - | - | `0` | - | -9223372036854776000 | 9223372036854776000 |

Indexes:
- `none`

### `communities` (communities)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `adminUserId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `name` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `bannerUrl` | `string` | `false` | `false` | - | `url` | - | - | - | - |
| `inviteCode` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `shuffleEnabled` | `boolean` | `false` | `false` | - | - | `false` | - | - | - |
| `shuffleIntervalDays` | `integer` | `false` | `false` | - | - | `7` | - | -9223372036854776000 | 9223372036854776000 |
| `minGroupSize` | `integer` | `false` | `false` | - | - | `3` | - | 2 | 9223372036854776000 |
| `maxGroupSize` | `integer` | `false` | `false` | - | - | `5` | - | -9223372036854776000 | 9223372036854776000 |
| `lastShuffleAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `activeRecipe` | `string` | `false` | `false` | 100 | - | `random` | - | - | - |
| `strictness` | `integer` | `false` | `false` | - | - | `50` | - | 0 | 100 |
| `priorityTags` | `string` | `false` | `true` | 10000 | - | - | - | - | - |
| `targetGroupSize` | `integer` | `false` | `false` | - | - | `5` | - | 2 | 50 |
| `customStrictnessEnabled` | `boolean` | `false` | `false` | - | - | `false` | - | - | - |

Indexes:
- `none`

### `friendships` (friendships)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `update("users")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `userA` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `userB` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `status` | `string` | `true` | `false` | - | `enum` | - | `pending, accepted` | - | - |
| `lastInteractionAt` | `datetime` | `false` | - | - | - | - | - | - | - |

Indexes:
- `none`

### `messages` (messages)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `conversationId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `senderId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `body` | `string` | `true` | `false` | 1000 | - | - | - | - | - |
| `attachments` | `string` | `false` | `true` | 200000 | - | - | - | - | - |
| `type` | `string` | `true` | `false` | 16 | - | - | - | - | - |
| `pollOptions` | `string` | `false` | `true` | 280 | - | - | - | - | - |
| `pollVoteCounts` | `integer` | `false` | `true` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `pollTotalVotes` | `integer` | `false` | `false` | - | - | `0` | - | -9223372036854776000 | 9223372036854776000 |
| `pollResultsVisibility` | `string` | `false` | `false` | - | `enum` | `after_vote` | `after_vote, always, after_close` | - | - |
| `pollAllowUnvote` | `boolean` | `false` | `false` | - | - | `true` | - | - | - |
| `pollClosesAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `bucketId` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `fileId` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `mimeType` | `string` | `false` | `false` | 16 | - | - | - | - | - |
| `fileName` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `fileSize` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |

Indexes:
- `none`

### `memberships` (memberships)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `userId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `role` | `string` | `true` | `false` | - | `enum` | - | `member, admin` | - | - |

Indexes:
- `none`

### `onboarding_flows` (onboarding_flows)
- Database ID: `69443cdc0025709cffb9`
- Row security: `false`
- Table permissions: `read("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `version` | `integer` | `true` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `structure` | `string` | `true` | `false` | 10000 | - | - | - | - | - |
| `activeRecipe` | `string` | `false` | `false` | 20 | - | `random` | - | - | - |
| `strictness` | `integer` | `false` | `false` | - | - | `50` | - | 0 | 100 |
| `priorityTags` | `string` | `false` | `true` | 10000 | - | - | - | - | - |
| `targetGroupSize` | `integer` | `false` | `false` | - | - | `5` | - | 2 | 50 |

Indexes:
- `idx_community` (`key`) columns=`communityId`, orders=`ASC`

### `community_settings` (community_settings)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `icebreakerEnabled` | `boolean` | `false` | `false` | - | - | `false` | - | - | - |
| `aiProvider` | `string` | `false` | `false` | 50 | - | `DeepSeek` | - | - | - |
| `aiApiKey` | `string` | `false` | `false` | 512 | - | - | - | - | - |
| `icebreakerBotId` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `systemPrompt` | `string` | `false` | `false` | 1000 | - | - | - | - | - |
| `blockedKeywords` | `string` | `false` | `true` | 255 | - | - | - | - | - |
| `enableModerationApi` | `boolean` | `false` | `false` | - | - | `false` | - | - | - |
| `openaiApiKey` | `string` | `false` | `false` | 512 | - | - | - | - | - |
| `enableAudit` | `boolean` | `false` | `false` | - | - | `false` | - | - | - |
| `auditGuidelines` | `string` | `false` | `false` | 1000 | - | - | - | - | - |
| `useChatKeyForAudit` | `boolean` | `false` | `false` | - | - | `true` | - | - | - |
| `auditApiKey` | `string` | `false` | `false` | 512 | - | - | - | - | - |
| `chatModel` | `string` | `false` | `false` | 255 | - | `deepseek-chat` | - | - | - |
| `auditModel` | `string` | `false` | `false` | 255 | - | `deepseek-chat` | - | - | - |
| `moderationFailPolicy` | `string` | `false` | `false` | 16 | - | `open` | - | - | - |
| `auditFailPolicy` | `string` | `false` | `false` | 16 | - | `open` | - | - | - |

Indexes:
- `idx_community` (`unique`) columns=`communityId`, orders=`ASC`

### `reports` (reports)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `messageId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `conversationId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `reporterId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `reason` | `string` | `true` | `false` | 1000 | - | - | - | - | - |
| `status` | `string` | `false` | `false` | 16 | - | `pending` | - | - | - |
| `communityId` | `string` | `true` | `false` | 255 | - | - | - | - | - |

Indexes:
- `idx_status` (`key`) columns=`communityId, status`, orders=`asc, asc`
- `idx_message_lookup` (`key`) columns=`messageId, conversationId`, orders=`asc, asc`

### `music_metadata` (music_metadata)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `fileId` | `string` | `true` | `false` | 36 | - | - | - | - | - |
| `bucketId` | `string` | `true` | `false` | 36 | - | - | - | - | - |
| `fileName` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `title` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `artist` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `album` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `year` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `genre` | `string` | `false` | `false` | 255 | - | - | - | - | - |
| `trackNumber` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `duration` | `integer` | `false` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `lyrics` | `string` | `false` | `false` | 65535 | - | - | - | - | - |
| `coverArtId` | `string` | `false` | `false` | 36 | - | - | - | - | - |
| `mimeType` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `processedAt` | `string` | `false` | `false` | 30 | - | - | - | - | - |

Indexes:
- `none`

### `shuffle_runs` (shuffle_runs)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("team:694453210038d44b8541")`, `read("team:694453210038d44b8541")`, `update("team:694453210038d44b8541")`, `delete("team:694453210038d44b8541")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `communityId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `type` | `string` | `true` | `false` | 127 | - | - | - | - | - |
| `status` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `progress` | `integer` | `false` | `false` | - | - | `0` | - | -9223372036854776000 | 9223372036854776000 |
| `phase` | `string` | `false` | `false` | 127 | - | - | - | - | - |
| `error` | `string` | `false` | `false` | 2000 | - | - | - | - | - |
| `startedAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `completedAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `updatedAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `clientRequestId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `result` | `string` | `false` | `false` | 65535 | - | - | - | - | - |
| `logs` | `string` | `false` | `true` | 20000 | - | - | - | - | - |

Indexes:
- `idx_community` (`key`) columns=`communityId`, orders=`ASC`
- `idx_status` (`key`) columns=`status`, orders=`ASC`
- `idx_community_status` (`key`) columns=`communityId, status`, orders=`ASC, ASC`
- `idx_started_desc` (`key`) columns=`startedAt`, orders=`DESC`
- `idx_community_started` (`key`) columns=`communityId, startedAt`, orders=`ASC, DESC`

### `availability_slots` (Availability_slots)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `create("users")`, `read("users")`, `update("users")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `AlumniId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `StartTime` | `datetime` | `true` | `false` | - | - | - | - | - | - |
| `EndTime` | `datetime` | `true` | `false` | - | - | - | - | - | - |
| `State` | `string` | `true` | `false` | - | `enum` | - | `open, pending, booked, blocked` | - | - |

Indexes:
- `alumni_state_start` (`key`) columns=`AlumniId, State, StartTime`, orders=`ASC, ASC, ASC`
- `alumni_start` (`unique`) columns=`AlumniId, StartTime`, orders=`ASC, ASC`

### `bookings` (Bookings)
- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `StudentId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `AlumniId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `CommunityId` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `SlotIds` | `string` | `false` | `true` | 100 | - | - | - | - | - |
| `StartTime` | `datetime` | `true` | `false` | - | - | - | - | - | - |
| `EndTime` | `datetime` | `true` | `false` | - | - | - | - | - | - |
| `Status` | `string` | `true` | `false` | - | `enum` | - | `pending, confirmed, rejected, cancelled, expired` | - | - |
| `Message` | `string` | `false` | `false` | 1000 | - | - | - | - | - |
| `CancelReason` | `string` | `false` | `false` | 300 | - | - | - | - | - |

Indexes:
- `student_start` (`key`) columns=`StudentId, StartTime`, orders=`ASC, ASC`
- `alumni_status_start` (`key`) columns=`AlumniId, Status, StartTime`, orders=`ASC, ASC, ASC`
- `status_starttime` (`key`) columns=`Status, StartTime`, orders=`ASC, ASC`

### `booking_slot_locks` (Booking_slot_locks)
Used by `bookings_alumni` to make slot reservation safe under concurrency (prevents double booking).

- Database ID: `69443cdc0025709cffb9`
- Row security: `false` (document security OFF)
- Table permissions: `none` (server-only; function uses `APPWRITE_API_KEY`)

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `SlotId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `BookingId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `AlumniId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `StudentId` | `string` | `true` | `false` | 100 | - | - | - | - | - |
| `ExpiresAt` | `datetime` | `true` | `false` | - | - | - | - | - | - |

Indexes:
- `none` (function reads locks by document ID = SlotId)

### `blocked_users` (blocked_users)

- Database ID: `69443cdc0025709cffb9`
- Row security: `true`
- Table permissions: `read("users")`, `delete("users")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `userId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `blockedUserId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `blockedAt` | `datetime` | `true` | `false` | - | - | - | - | - | - |

Indexes:
- `userId` (`key`) columns=`userId`, orders=`ASC`
- `blockedUserId` (`key`) columns=`blockedUserId`, orders=`ASC`
- `blockAt` (`key`) columns=`blockedAt`, orders=`DESC`
- `userId_blockedUserId` (`unique`) columns=`userId, blockedUserId`, orders=`ASC, ASC`

### `manual_signup_requests` (manual_signup_requests)
Used by starter `/manual-signup` and `/operator/requests` for the alumni no-school-email fallback flow.

- Database ID: `69443cdc0025709cffb9`
- Row security: `false` (document security OFF)
- Table permissions: `read("team:operator")`, `update("team:operator")`, `delete("team:operator")`

| Column | Type | Required | Array | Size | Format | Default | Allowed Values | Min | Max |
|---|---|---:|---:|---:|---|---|---|---|---|
| `fullName` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `email` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `explanation` | `string` | `true` | `false` | 5000 | - | - | - | - | - |
| `status` | `string` | `true` | `false` | - | `enum` | `pending` | `pending, approved, rejected` | - | - |
| `evidenceBucketId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `evidenceFileId` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `evidenceFileName` | `string` | `true` | `false` | 255 | - | - | - | - | - |
| `evidenceFileSize` | `integer` | `true` | `false` | - | - | - | - | -9223372036854776000 | 9223372036854776000 |
| `reviewNote` | `string` | `false` | `false` | 5000 | - | - | - | - | - |
| `reviewedAt` | `datetime` | `false` | `false` | - | - | - | - | - | - |
| `reviewedByUserId` | `string` | `false` | `false` | 100 | - | - | - | - | - |
| `approvedUserId` | `string` | `false` | `false` | 100 | - | - | - | - | - |

Indexes:
- `none`

Operational notes:
- Public applicants no longer create rows directly. Starter `/api/manual-signup` uses `APPWRITE_API_KEY` server-side, validates the request, and enforces a 7-day cooldown per personal email before creating the row.
- Starter `/api/manual-signup` also applies a lightweight in-memory IP throttle (3 accepted submissions / 24 hours / instance) based on forwarded client IP headers. This is only a partial safeguard and is not distributed across multiple starter instances.
- `reviewNote`, `reviewedAt`, `reviewedByUserId`, and `approvedUserId` stay empty until operator review runs.

---

## 5. Bucket Inventory (Settings + Permissions)

### `69457a120032ce0b23ae` (media)
- Enabled: `true`
- fileSecurity: `true`
- Maximum file size: `200000000` bytes
- Allowed file extensions: `all`
- Compression: `none`
- Encryption: `false`
- Antivirus: `true`
- Bucket-level permissions: `none`

### `thumbnails` (Thumbnails)
- Enabled: `true`
- fileSecurity: `true`
- Maximum file size: `5000000` bytes
- Allowed file extensions: `all`
- Compression: `none`
- Encryption: `false`
- Antivirus: `false`
- Bucket-level permissions: `none`

### `chatMedia` (chatMedia)
- Enabled: `true`
- fileSecurity: `true`
- Maximum file size: `200000000` bytes
- Allowed file extensions: `all`
- Compression: `none`
- Encryption: `false`
- Antivirus: `false`
- Bucket-level permissions: `none`

### `manual_signup_evidence` (manual_signup_evidence)
- Enabled: `true`
- fileSecurity: `false`
- Maximum file size: `31457280` bytes
- Allowed file extensions: `zip`
- Compression: `none`
- Encryption: `false`
- Antivirus: `true`
- Bucket-level permissions: `read("team:operator")`, `update("team:operator")`, `delete("team:operator")`

Operational notes:
- For the existing media buckets with `fileSecurity=true`, file access is controlled primarily by per-file ACL set at upload time.
- Current code examples:
  - Mobile chat uploads use `Permission.read(Role.any())`.
  - Mobile avatar uploads use `Permission.read(Role.any())`.
  - Web admin post uploads use read-any + owner update/delete permissions.
- `manual_signup_evidence` still uses bucket-level ACLs instead of per-file ACLs, but uploads now go through starter `/api/manual-signup` with `APPWRITE_API_KEY` rather than guest browser writes.

---

## 6. Function Inventory (Triggers + Execute Permissions + Runtime)

### `shuffle_users` (`69459056000da113c675`)
- Path: `functions/shuffle_users`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `300` seconds
- Execute permissions: `any`
- Trigger events: `none`

### `chat_bot_handler` (`696c1c8800085d1d12a9`)
- Path: `functions/chat_bot_handler`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `15` seconds
- Execute permissions: `any`
- Trigger events: `databases.69443cdc0025709cffb9.tables.messages.rows.*.create`, `databases.69443cdc0025709cffb9.tables.messages.rows.*.update`

### `GenerateThumbnail` (`697587cf002a489b48c0`)
- Path: `functions/GenerateThumbnail`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `180` seconds
- Execute permissions: `team:694453210038d44b8541`
- Trigger events: `buckets.69457a120032ce0b23ae.files.*.create`, `buckets.69457a120032ce0b23ae.files.*.delete`, `buckets.69457a120032ce0b23ae.files.*.update`

### `parse_music_metadata` (`6978dbc2003d183bec65`)
- Path: `functions/parse_music_metadata`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `60` seconds
- Execute permissions: `team:694453210038d44b8541`
- Trigger events: `buckets.69457a120032ce0b23ae.files.*.create`, `buckets.69457a120032ce0b23ae.files.*.delete`, `buckets.69457a120032ce0b23ae.files.*.update`, `buckets.69457a120032ce0b23ae`

### `bookings_alumni` (`6993a4280032a4523452`)
- Path: `functions/bookings_alumni`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `15` seconds
- Execute permissions: `any`, `users`
- Trigger events: `none`

### `count_update` (`699647f6003bffef4120`)
- Path: `functions/count_update`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `30` seconds
- Execute permissions: `any` (recommended: `users`)
- Trigger events:
  - `databases.<DB_ID>.tables.profile_kudos.rows.*.create`
  - `databases.<DB_ID>.tables.profile_kudos.rows.*.delete`
  - When triggered by a `profile_kudos` event the function reconciles `profiles.kudosCount` from canonical `profile_kudos` rows.
- Supported actions (HTTP): `syncLikeCount`, `syncCommentCount`, `bumpShareCount`, `syncKudosCount`, `deleteCommentCascade`, `cleanupPostArtifacts`
- Concurrency note: kudos updates use a reconcile loop (`count -> write -> verify/retry`) to avoid lost updates from concurrent function executions.
- Local self-hosted note: when runtime endpoint resolves to `localhost`/`127.0.0.1` inside Docker, function rewrites host using `APPWRITE_FUNCTION_DOCKER_HOST` or detected Docker gateway.

### `poll_vote` (`poll_vote`)
- Path: `functions/poll_vote`
- Runtime: `node-22`
- Spec: `s-1vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `30` seconds
- Execute permissions: `users`
- Trigger events: `none` (invoked by mobile app on poll vote/unvote/switch)
- Supported actions: `submitVote`
- Behavior: applies vote mutation, paginates and recounts `poll_votes`, then writes canonical `voteCounts`/`totalVotes` into `polls`.

### `chat_poll_vote` (`chat_poll_vote`)
- Path: `functions/chat_poll_vote`
- Execute permissions: `users` (recommended)
- Trigger events: `none` (invoked by mobile app + mobile-web on chat poll vote/unvote/switch)
- Supported actions: `createPoll`, `submitVote`, `getPollState`
- Behavior: validates and creates user chat polls server-side, applies vote mutations, and, when needed, reconciles public chat poll totals. Vote mutations and stale public-count writes are serialized with a short-lived per-message lock stored in `chat_poll_votes`, and those lock rows are filtered out before the function recounts votes and writes canonical `pollVoteCounts`/`pollTotalVotes` into `messages`.

### `submit_report` (`submit_report`)
- Path: `functions/submit_report`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `30` seconds
- Execute permissions: `users`
- Trigger events: `none` (invoked by mobile app + mobile-web report submit flow)
- Behavior: validates report payload and enforces anti-spam report policy before writing a `pending` row in `reports`.

### `report_reminder` (`report_reminder`)
- Path: `functions/report_reminder`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `30` seconds
- Execute permissions: `none` (event-triggered)
- Trigger events: `databases.69443cdc0025709cffb9.tables.reports.rows.*.create`
- Behavior: sends branded HTML email to the community admin when a new report is created.

### `complete_signup` (`69ad90770032f1f2bc78`)
- Path: `functions/complete_signup`
- Runtime: `node-16.0`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `15` seconds
- Execute permissions: `any`
- Trigger events: `none` (invoked by `mobile-app` and `mobile-web` during signup)
- Behavior:
  - prechecks duplicate emails before the OTP step
  - finalizes built-in Appwrite email-OTP signup after the user enters the code
  - updates user `name`, `password`, and `emailVerification`

### `cleanup_abandoned_signups` (`69addef0002bb4102a94`)
- Path: `functions/cleanup_abandoned_signups`
- Runtime: `node-16.0`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `15` seconds
- Execute permissions: `team:696e1d93001d6c001a97` in the current project export
- Recommended execute permissions in a fresh project: schedule-only or admins only
- Trigger events: `none`
- Schedule: `0 * * * *`
- Behavior: deletes clearly abandoned provisional auth users from the built-in Appwrite OTP signup flow.

### `block_user` (`69a8ad0f000daeb02242`)
- Path: `functions/block_user`
- Runtime: `node-16`

### `review_signup_request` (`review_signup_request`)
- Path: `functions/review_signup_request`
- Runtime: `node-22`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `15` seconds
- Execute permissions: `any`
- Trigger events: `When a user attempts to block another user`

### `manage_friendships` (`69b0836c002358935a0e`)
- Path: `functions/manage_friendships`
- Runtime: `node-16`
- Spec: `s-0.5vcpu-512mb`
- Entrypoint: `src/main.js`
- Build command: `npm install`
- Enabled: `true`
- Logging: `true`
- Timeout: `15` seconds
- Execute permissions: `any`
- Trigger events: `none`
- Timeout: `30` seconds
- Execute permissions: `team:operator`
- Trigger events: `none` (invoked by starter `/operator/requests`)
- Behavior:
  - verifies the reviewer belongs to the operator team
  - loads the target `manual_signup_requests` row and rejects already-reviewed requests
  - on approve, rejects duplicate emails, creates the Appwrite user + `profiles` row, sends the approval email, and marks the request `approved`
  - on reject, records review metadata and marks the request `rejected` without emailing the applicant

## 7. Function Variable Keys (Names Only)

`appwrite.config.json` export does not include function variable definitions in this project snapshot, so this list is derived from source code under `functions/*/src/main.js`.

### `shuffle_users`
Variable keys:
- `API_KEYS_COLLECTION_ID`
- `APPWRITE_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_ENDPOINT`
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_JWT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `APPWRITE_PROJECT_ID`
- `COMMUNITIES_COLLECTION_ID`
- `MEMBERSHIPS_COLLECTION_ID`
- `MESSAGES_COLLECTION_ID`
- `PROFILES_COLLECTION_ID`
- `SHUFFLE_GROUPS_COLLECTION_ID`
- `SHUFFLE_RUNS_COLLECTION_ID`

### `chat_bot_handler`
Variable keys:
- `API_KEYS_COLLECTION_ID`
- `APPWRITE_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `MESSAGES_COLLECTION_ID`
- `PROFILES_COLLECTION_ID`
- `SHUFFLE_GROUPS_COLLECTION_ID`

### `GenerateThumbnail`
Variable keys:
- `APPWRITE_API_KEY`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `MEDIA_BUCKET_ID`
- `THUMBNAILS_BUCKET_ID`

### `parse_music_metadata`
Variable keys:
- `APPWRITE_API_KEY`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `DATABASE_ID`
- `MEDIA_BUCKET_ID`
- `MUSIC_METADATA_COLLECTION_ID`
- `THUMBNAILS_BUCKET_ID`

### `bookings_alumni`
Variable keys:
- `APPWRITE_API_KEY`
- `APPWRITE_DATABASE_ID`
- `BOOKINGS_CRON_SECRET`
- `PROFILES_COLLECTION_ID`
- `COMMUNITIES_COLLECTION_ID` (optional, default `communities`)
- `MEMBERSHIPS_COLLECTION_ID` (optional, default `memberships`)
- `AVAILABILITY_SLOTS_COLLECTION_ID`
- `BOOKINGS_COLLECTION_ID`
- `BOOKING_SLOT_LOCKS_COLLECTION_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_ENDPOINT`
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_FUNCTION_PROJECT_ID`

### `count_update`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `POSTS_COLLECTION_ID` (optional, default `posts`)
- `POST_LIKES_COLLECTION_ID` (optional, default `post_likes`)
- `POST_COMMENTS_COLLECTION_ID` (optional, default `post_comments`)
- `POST_EXTERNAL_SHARES_COLLECTION_ID` (optional, default `post_external_shares`)

### `poll_vote`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `POSTS_COLLECTION_ID` (optional, default `posts`)
- `POLLS_COLLECTION_ID` (optional, default `polls`)
- `POLL_VOTES_COLLECTION_ID` (optional, default `poll_votes`)
- `APPWRITE_ADMIN_TEAM_ID` (optional, default `694453210038d44b8541`)

### `chat_poll_vote`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ADMIN_TEAM_ID` (default `694453210038d44b8541`)
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `MESSAGES_COLLECTION_ID` (optional, default `messages`)
- `CHAT_POLL_VOTES_COLLECTION_ID` (optional, default `chat_poll_votes`)
- `CHAT_POLL_VOTE_LOCK_TTL_MS` (optional, default `15000`)
- `CHAT_POLL_VOTE_LOCK_MAX_ATTEMPTS` (optional, default `40`)
- `CHAT_POLL_VOTE_LOCK_RETRY_DELAY_MS` (optional, default `25`)
- `SHUFFLE_GROUPS_COLLECTION_ID` (optional, default `shuffle_groups`)
- `FRIENDSHIPS_COLLECTION_ID` (optional, default `friendships`)

### `submit_report`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `REPORTS_COLLECTION_ID` (optional, default `reports`)
- `APPWRITE_ADMIN_TEAM_ID` (optional, default `694453210038d44b8541`)

### `report_reminder`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `REPORTS_COLLECTION_ID` (optional, default `reports`)
- `COMMUNITIES_COLLECTION_ID` (optional, default `communities`)
- `PROFILES_COLLECTION_ID` (optional, default `profiles`)
- `REPORT_REMINDER_ADMIN_MONITOR_URL` (optional, preferred monitor deep-link URL)
- `ADMIN_MONITOR_URL` (optional legacy alias)

### `complete_signup`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `PROFILES_COLLECTION_ID` (optional, default `profiles`)
- `MEMBERSHIPS_COLLECTION_ID` (optional, default `memberships`)

### `cleanup_abandoned_signups`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `PROFILES_COLLECTION_ID` (optional, default `profiles`)
- `MEMBERSHIPS_COLLECTION_ID` (optional, default `memberships`)
- `SIGNUP_CLEANUP_MIN_AGE_MINUTES` (optional, default `60`)
- `SIGNUP_CLEANUP_SCAN_LIMIT` (optional, default `200`)

### `block_user`
Variable keys:
- `API_KEYS_COLLECTION_ID`
- `APPWRITE_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_ENDPOINT`
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_JWT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `APPWRITE_PROJECT_ID`
- `PROFILES_COLLECTION_ID`
- `SHUFFLE_GROUPS_COLLECTION_ID`
- `FRIENDSHIPS_COLLECTION_ID`
- `BLOCKED_USERS_COLLECTION_ID`

### `manage_friendships`
Variable keys:
- `API_KEYS_COLLECTION_ID`
- `APPWRITE_API_KEY`
- `APPWRITE_DATABASE_ID`
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_ENDPOINT`
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_JWT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `APPWRITE_PROJECT_ID`
- `FRIENDSHIPS_COLLECTION_ID`
- `BLOCKED_USERS_COLLECTION_ID`

### `review_signup_request`
Variable keys:
- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_ENDPOINT`
- `APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)
- `APPWRITE_DOCKER_HOST`
- `APPWRITE_FUNCTION_DOCKER_HOST`
- `APPWRITE_FUNCTION_RUNTIME_NAME`
- `APPWRITE_FUNCTION_RUNTIME_VERSION`
- `MANUAL_SIGNUP_REQUESTS_COLLECTION_ID` (optional, default `manual_signup_requests`)
- `PROFILES_COLLECTION_ID` (optional, default `profiles`)
- `OPERATOR_TEAM_ID` (required)
- `APPROVAL_LOGIN_URL` (recommended; used in the approval email)
- `APPROVAL_RECOVERY_URL` (recommended; used in the approval email)

---

## 8. Platforms To Add

Configure these in **Project Settings -> Platforms**:

1. Web
- Type: Web App
- Hostname/domain to add for local development: `localhost`
- Also add your real production web hostname (for example `app.yourdomain.com`) once decided.

2. Android
- Type: Android App
- Package name: `com.louisl404.mobileapp`

3. Apple (iOS)
- Type: Apple App
- Bundle identifier: `com.louisl404.mobileapp`

Source of truth in repo:
- `mobile-app/app.json`
- `mobile-app/src/lib/appwrite.ts` (`EXPO_PUBLIC_APPWRITE_PLATFORM` must match platform identifier)

---

## 9. Secrets Handling (Do Not Commit Secret Values)

Rule:
- Commit **keys/names only** in docs and templates.
- Store actual values only in Appwrite secret variables or secure admin UI flows.
- Never commit real secret values to `.env`, source code, or markdown.

### Secret/Key Inventory

| Key Name | Where Used | Secret? | Where To Obtain Value |
|---|---|---:|---|
| `APPWRITE_API_KEY` | Functions (`shuffle_users`, `chat_bot_handler`, `GenerateThumbnail`, `parse_music_metadata`, `bookings_alumni`, `count_update`, `poll_vote`, `chat_poll_vote`, `submit_report`, `report_reminder`, `complete_signup`, `cleanup_abandoned_signups`, `review_signup_request`) | Yes | Create an Appwrite API key in the new client project (minimum scopes required by each function's DB/Storage operations). |
| `APPWRITE_FUNCTION_API_KEY` | Optional fallback in `shuffle_users`, `count_update`, `poll_vote`, `chat_poll_vote`, `submit_report`, `report_reminder`, `complete_signup`, `cleanup_abandoned_signups`, and `review_signup_request` | Managed by Appwrite (build/runtime context dependent) | Dynamic key variable provided by Appwrite build/runtime internals. Do not hardcode in repo; prefer explicit `APPWRITE_API_KEY` secret for stable behavior. |
| `APPWRITE_FUNCTION_JWT` | Runtime auth in `shuffle_users` | Managed by Appwrite | Auto-provided by Appwrite function runtime; do not hardcode. |
| `APPWRITE_FUNCTION_API_ENDPOINT` | Runtime endpoint in server functions | Managed by Appwrite | Auto-provided by Appwrite function runtime; do not hardcode in repo. |
| `APPWRITE_FUNCTION_PROJECT_ID` | Runtime project ID in server functions | Managed by Appwrite | Auto-provided by Appwrite function runtime. |
| `aiApiKey` | Stored in `community_settings` table; used by bot generation/audit | Yes | Obtain from selected AI provider dashboard (DeepSeek/OpenAI). Enter via admin settings UI or secure admin process. |
| `openaiApiKey` | Stored in `community_settings`; used for moderation API and optional chat/audit | Yes | OpenAI API key dashboard. |
| `auditApiKey` | Stored in `community_settings`; optional separate key for audit path | Yes | Provider dashboard (DeepSeek/OpenAI) per your policy. |

### Practical setup guidance

1. In each function settings page, mark sensitive variables as **Secret** when available.
2. Keep non-sensitive IDs (database/table/bucket IDs) as plain variables.
3. Restrict API key scopes to least privilege.
4. Rotate keys after handover and update function variables.

---

## 10. ID Mapping Checklist (Old -> New Project)

Use this table while migrating env files and console settings:

| Item | Current Value | Keep Same ID? | Notes |
|---|---|---:|---|
| Project ID | `6946004d003785727a5c` | No (new project gets new ID) | Update all app env vars. |
| Database ID | `69443cdc0025709cffb9` | Recommended Yes | Reduces config changes. |
| Team ID (`admins`) | `694453210038d44b8541` | Recommended Yes | Used in ACLs and admin checks. |
| Team ID (`operator`) | `operator` | Recommended Yes | Used by starter `/operator/*` access checks and `review_signup_request` execute ACL. |
| Feed/media bucket ID | `69457a120032ce0b23ae` | Recommended Yes | Trigger source for thumbnail/music functions. |
| Thumbnails bucket ID | `thumbnails` | Yes | Referenced by env defaults and code. |
| Chat bucket ID | `chatMedia` | Yes | Used by mobile chat uploads. |
| Manual signup requests table ID | `manual_signup_requests` | Yes | Used by starter `/manual-signup` and `/operator/requests`. |
| Manual signup evidence bucket ID | `manual_signup_evidence` | Yes | Dedicated manual-signup evidence bucket used by starter `/api/manual-signup`. |
| Post likes table ID | `post_likes` | Yes | Used by mobile like/unlike writes and counter sync. |
| Post comments table ID | `post_comments` | Yes | Used by mobile comments/replies and admin post management comments view. |
| Post external shares table ID | `post_external_shares` | Yes | Used by `mobile-web` shared-link resolver (`/shared/post/<shareId>`) to map share token -> post/community. |
| Polls table ID | `polls` | Yes | Stores poll metadata and canonical vote counters (`voteCounts`, `totalVotes`). |
| Poll votes table ID | `poll_votes` | Yes | Stores per-user vote rows keyed by post/user; used by `poll_vote` recount. |
| Chat poll votes table ID | `chat_poll_votes` | Yes | Stores per-user vote rows keyed by message/user; `chat_poll_vote` also uses short-lived internal lock rows here during concurrent vote writes and filters them out of recounts. |
| Shuffle function ID | `69459056000da113c675` | No (usually new) | Update `NEXT_PUBLIC_SHUFFLE_FUNCTION_ID`. |
| Count update function ID | `699647f6003bffef4120` | No (usually new) | Update `EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID` and `NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID`. |
| Poll vote function ID | `poll_vote` | No (usually new) | Update `EXPO_PUBLIC_POLL_VOTE_FUNCTION_ID`. |
| Chat poll vote function ID | `chat_poll_vote` | No (usually new) | Update `EXPO_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID` and `NEXT_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID`. |
| Submit report function ID | `submit_report` | No (usually new) | Update `EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` and `NEXT_PUBLIC_SUBMIT_REPORT_FUNCTION_ID`. |
| Report reminder function ID | `report_reminder` | No (usually new) | Event-driven function for report email; set `REPORT_REMINDER_ADMIN_MONITOR_URL` after deployment. |
| Complete signup function ID | `69ad90770032f1f2bc78` | No (usually new) | Update `EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID`, or keep the deployed function ID as `complete_signup` to match the mobile-app default. |
| Cleanup abandoned signups function ID | `69addef0002bb4102a94` | No (usually new) | Schedule hourly if you keep built-in Appwrite email-OTP signup. |
| Review signup request function ID | `review_signup_request` | Yes | Update `NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID` in starter. |

---

## 11. Post-Handover Maintenance Notes

1. Keep `appwrite.config.json` updated after any schema/permission/function change.
2. Re-run this runbook when onboarding a new environment (staging/client production).
3. After migration, immediately rotate all sensitive keys and update function secrets.
4. Keep admin membership in `admins` team current to avoid admin lockout.

---

## 12. Reference Docs (Appwrite)

Official docs reviewed for current behavior:

1. [Appwrite Web quick start (platform hostname guidance)](https://appwrite.io/docs/quick-starts/web)
2. [Appwrite React Native quick start (Android/iOS platform and `setPlatform`)](https://appwrite.io/docs/quick-starts/react-native)
3. [Functions docs (variables and redeploy behavior)](https://appwrite.io/docs/products/functions)
4. [Functions API reference (`secret` variable support)](https://appwrite.io/docs/references/cloud/server-nodejs/functions)
5. [Permissions model (resource + role-based ACL)](https://appwrite.io/docs/products/auth/permissions)
6. [API keys docs](https://appwrite.io/docs/advanced/platform/api-keys)
