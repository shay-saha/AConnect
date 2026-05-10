# AlumniConnect Web Platform (`starter`)

`starter` is the Next.js web/admin app for AlumniConnect.

It includes:
- Public web shell (`/`, docs viewer, health page)
- Public manual alumni-review and password-recovery pages
- Admin login and access checks
- Separate operator login and review queue for manual alumni approvals
- Admin operations for community setup, onboarding flow, feed content, post management, shuffle orchestration, moderation, analytics, and bot settings
- Deprecated shared-post forwarder (`/shared/post/[shareId]`) that redirects to `mobile-web`

## Table of Contents

1. [Architecture Summary](#architecture-summary)
2. [Prerequisites](#prerequisites)
3. [Setup](#setup)
4. [Environment Variables](#environment-variables)
5. [Runbook](#runbook)
6. [Notification System (goey-toast)](#notification-system-goey-toast)
7. [Route Map](#route-map)
8. [Admin Portal Guide](#admin-portal-guide)
9. [Shuffle Algorithms (Updated)](#shuffle-algorithms-updated)
10. [APIs and Function Integration](#apis-and-function-integration)
11. [Collection/Data Model Notes](#collectiondata-model-notes)
12. [Troubleshooting](#troubleshooting)

## Architecture Summary

- Framework: Next.js 15 (App Router), React 19, Tailwind CSS 4
- Backend: Appwrite (Auth, Teams, Databases, Storage, Functions)
- Core pattern: thin web client + Appwrite collections + cloud function execution for shuffle logic

Key runtime touchpoints:
- Appwrite browser SDK client: `src/lib/appwrite.js`
- Admin membership gate: `src/lib/isAdmin.js`
- Admin shell and navigation: `src/app/admin/layout.js`
- Shuffle control panel: `src/app/admin/shuffle/page.js`
- Onboarding flow builder: `src/app/admin/onboarding/page.js`

## Prerequisites

- Node.js 18+
- npm
- Existing Appwrite project with required collections, bucket(s), and function(s)
- Admin users added to Appwrite Team used by `NEXT_PUBLIC_ADMIN_TEAM_ID`
- Operator users added to Appwrite Team used by `NEXT_PUBLIC_OPERATOR_TEAM_ID`

## Setup

```bash
cd starter
npm install
cp .env.example .env
```

Then fill `.env` values from your Appwrite project.

## Environment Variables

Use `starter/.env.example` as the baseline and define all variables below so runtime behavior does not depend on hardcoded fallbacks.

| Variable | Required | Purpose |
|---|---:|---|
| `NEXT_PUBLIC_APPWRITE_ENDPOINT` | Yes | Appwrite endpoint URL |
| `NEXT_PUBLIC_APPWRITE_PROJECT_ID` | Yes | Appwrite project ID |
| `NEXT_PUBLIC_APPWRITE_DATABASE_ID` | Yes | Primary DB ID |
| `APPWRITE_API_KEY` | Yes for `/api/manual-signup` | Server-side Appwrite key used by the manual signup submission route (needs `databases.read`, `databases.write`, `storage.write`, `storage.read`) |
| `NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID` | Yes | Communities collection |
| `NEXT_PUBLIC_COMMUNITY_SETTINGS_COLLECTION_ID` | Yes | Bot/provider settings collection |
| `NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID` | Yes | Community membership records |
| `NEXT_PUBLIC_MESSAGES_COLLECTION_ID` | Yes | Chat messages (group/DM/admin) |
| `NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID` | Yes | Versioned onboarding trees |
| `NEXT_PUBLIC_POSTS_COLLECTION_ID` | Yes | Feed posts |
| `NEXT_PUBLIC_POLLS_COLLECTION_ID` | Yes (for poll widget) | Poll metadata rows keyed by `postId` |
| `NEXT_PUBLIC_POLL_VOTES_COLLECTION_ID` | Yes (for poll widget) | Poll vote rows used for poll delete cleanup |
| `NEXT_PUBLIC_POST_LIKES_COLLECTION_ID` | Yes | Post-like rows used by feed/admin counters and cleanup |
| `NEXT_PUBLIC_POST_COMMENTS_COLLECTION_ID` | Yes | Post comments/replies used by admin post detail view |
| `NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID` | Yes | External share token records used by `mobile-web` `/shared/post/[shareId]` |
| `NEXT_PUBLIC_PROFILES_COLLECTION_ID` | Yes | User/admin/bot profiles |
| `NEXT_PUBLIC_REPORTS_COLLECTION_ID` | Yes | Reported-message moderation queue |
| `NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID` | Yes | Shuffle groups |
| `NEXT_PUBLIC_SHUFFLE_RUNS_COLLECTION_ID` | Yes | Shuffle execution progress/status docs |
| `NEXT_PUBLIC_STORAGE_BUCKET_ID` | Yes | Media bucket used by admin post/media/profile flows |
| `NEXT_PUBLIC_SHUFFLE_FUNCTION_ID` | Yes | Appwrite function ID (`shuffle_users`) |
| `NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID` | Yes | Appwrite function ID (`count_update`) used for post interaction cleanup on delete |
| `NEXT_PUBLIC_ADMIN_TEAM_ID` | Yes | Team ID for admin authorization check |
| `NEXT_PUBLIC_OPERATOR_TEAM_ID` | Yes | Team ID for operator authorization at `/operator/*` |
| `NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID` | Yes | Manual alumni signup review queue collection |
| `NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID` | Yes | Dedicated evidence zip bucket used by `/manual-signup` |
| `NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID` | Yes | Appwrite function ID (`review_signup_request`) used by operator approve/reject actions |
| `NEXT_PUBLIC_MOBILE_WEB_BASE_URL` | Optional | Used by deprecated `/shared/post/[shareId]` forwarder to redirect old links to `mobile-web` |

## Runbook

```bash
npm run dev
```

Primary entry points:
- Landing/public: `http://localhost:3000`
- Manual signup: `http://localhost:3000/manual-signup`
- Password recovery: `http://localhost:3000/account/recover`
- Admin login: `http://localhost:3000/login`
- Operator login: `http://localhost:3000/operator/login`
- Admin shell: `http://localhost:3000/admin`

## Notification System (goey-toast)

The web app now uses a centralized toast system based on `goey-toast` instead of mixed in-page banners and browser `alert(...)` calls.

Implementation references:
- Global mount/config: `src/components/AppToaster.jsx`
- Shared API: `src/lib/notify.js`
- Global style + provider mount: `src/app/layout.js`

### Visual Standard

- Position: top-center
- Theme: dark
- Offset/gap tuned globally in `AppToaster`
- One shared toaster instance for the entire app shell

### Design Semantics

Use the following semantic mapping consistently:

| Scenario | API | Notes |
|---|---|---|
| Immediate successful outcome | `notify.success(title, options?)` | Short confirmation; default duration is short |
| Validation or recoverable caution | `notify.warning(title, options?)` | Use before network calls when input is invalid/incomplete |
| Operational failure | `notify.error(title, options?)` | Include actionable error details in `description` when possible |
| Neutral status/info | `notify.info(title, options?)` | Non-critical status updates |
| User-triggered async operation with clear start/end | `notify.promise(promise, { loading, success, error })` | Preferred for save/delete/upload/import/export actions |

Default toast durations are centralized in `src/lib/notify.js`:
- success: ~2800ms
- info: ~3200ms
- warning: ~4500ms
- error: ~6000ms

### Promise Toast Contract

For async actions that fit `promise` semantics:

1. Validate inputs first using warning/error toasts.
2. Create a single promise for the operation.
3. Call `notify.promise(...)` with `loading/success/error` messages.
4. `await` that same promise for local state updates.
5. Do not emit extra success/error toasts for the same operation result.

This keeps UX consistent (`loading -> success/error`) and avoids duplicate notifications.

### Where Promise Toasts Are Applied

Current promise-style actions include:
- Dashboard (`/admin`): create organization, publish post, delete post
- Posts (`/admin/posts`): delete post
- Settings (`/admin/settings`): save settings
- Onboarding (`/admin/onboarding`): save flow
- Profile (`/admin/profile`): upload avatar, save profile
- Supervision (`/admin/monitor`): block content, dismiss report
- Health (`/health`): manual ping

### Where Promise Toasts Are Intentionally Not Used

- Shuffle execution progress in `/admin/shuffle` remains in-page via the dedicated run tracker (`runStatus`, `runProgress`, logs, terminal states).
- Fatal boot states (for pages with full-screen error fallback) still use full-page error UI.
- Immediate field validation remains direct warning/error toasts (not promise toasts).

## Route Map

### Public

- `/` - landing page
- `/login` - admin login
- `/manual-signup` - public manual signup request form
- `/account/recover` - public password recovery request page
- `/account/reset` - public password reset completion page
- `/docs` - in-app markdown docs viewer (loads `/api/docs` -> `public/docs.md`)
- `/health` - dev health diagnostics for env/connectivity
- `/shared/post/[shareId]` - deprecated forwarder that redirects to `mobile-web` shared-link route
  - new external links should point directly to `mobile-web`; this route exists for backward compatibility only

### Operator

- `/operator/login` - operator-only login for manual signup review
- `/operator/requests` - review queue for pending manual signup applications and evidence bundles

### Admin

- `/admin` - dashboard + post composition + organization bootstrap + onboarding reset (hidden)
- `/admin/posts` - post management list with counters and threaded comment inspection
- `/admin/onboarding` - onboarding flow builder (question tree editor)
- `/admin/shuffle` - shuffle config + execution + run progress + live groups
- `/admin/monitor` - group chat monitoring + report moderation actions
- `/admin/settings` - bot/provider/models/safeguards configuration
- `/admin/chat` - admin direct messaging with members
- `/admin/analytics` - community analytics overview
- `/admin/profile` - admin profile management

## Admin Portal Guide

### Access and Authorization

1. Admin opens `/login` and authenticates with Appwrite email/password session.
2. `checkAdmin()` verifies current user is in Appwrite Team `NEXT_PUBLIC_ADMIN_TEAM_ID`.
3. Non-admin or unauthenticated users are redirected back to `/login` from admin routes.

Implementation references:
- `src/lib/auth.js`
- `src/lib/isAdmin.js`
- `src/app/admin/layout.js`

### Manual Signup Request Portal

The starter app now owns the non-school-email fallback path for alumni signup:

1. Applicant opens `/manual-signup` from the landing page footer or from member signup fallback links.
2. The page validates `fullName`, personal `email`, `explanation`, and exactly one `.zip` evidence file up to 30MB.
3. The page posts to `POST /api/manual-signup`, which enforces a 7-day cooldown per personal email before using the Appwrite server key.
4. The same route also applies a lightweight IP throttle: up to 3 accepted submissions per observed IP over a rolling 24-hour window on each running starter instance.
5. The route uploads the zip to `NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID` and creates a `pending` row in `NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID`.
6. Operator opens `/operator/login` and signs in with a normal Appwrite email/password account.
7. `checkOperator()` verifies membership in `NEXT_PUBLIC_OPERATOR_TEAM_ID`; admin-only accounts do not pass this check.
8. `/operator/requests` lists pending-first requests, lets the operator open/download the evidence zip, add an internal review note, and approve or reject.
9. Approve/reject actions execute `NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID` (`review_signup_request`).
10. Approval creates the Appwrite user + default `profiles` row, registers an Appwrite email target for that user, and sends the applicant an approval email.
11. Password recovery is handled by `/account/recover` and `/account/reset` through Appwrite Auth recovery APIs.

Implementation references:
- `src/app/manual-signup/page.js`
- `src/app/api/manual-signup/route.js`
- `src/app/account/recover/page.js`
- `src/app/account/reset/page.js`
- `src/lib/manualSignup.js`
- `src/lib/manualSignupServer.js`
- `src/lib/operatorAuth.js`
- `src/app/operator/login/page.js`
- `src/app/operator/requests/page.js`

Throttle note:
- The IP throttle is intentionally lightweight and instance-local. It relies on forwarded IP headers and in-memory state, so it helps against basic repeat abuse but is not a substitute for a distributed rate limiter or CAPTCHA.

### Dashboard (`/admin`)

Main responsibilities:
- First-time org bootstrap: create a community with generated invite code.
- Feed publishing: create posts with optional multi-file media uploads.
- Post lifecycle: list latest posts and delete post (including server-side cleanup of likes/comments/external share docs) + associated storage files.
- Onboarding reset tool: reset all member `onboardingStatus` to `not_answered` and clear tags. (hidden)

Notable behavior:
- Admin self-healing profile creation if profile document is missing.
- Post type is auto-detected from uploaded files (`Video`, `Audio`, `Article`).
- Poll mode can be toggled in compose:
  - requires at least 2 non-empty options
  - disables content/media inputs
  - writes `posts` (`type=Poll`) + `polls` (`$id=postId`) in one flow with rollback if poll write fails
- File-size guards before upload:
  - video: 200MB
  - image: 100MB
  - audio: 100MB
  - generic file: 100MB
- Storage permissions are applied at upload time.

### Onboarding Flow Builder (`/admin/onboarding`)

The onboarding flow is a versioned question tree stored in `onboarding_flows`:
- `root_question_id`
- `questions` map keyed by internal question IDs
- each question includes:
  - `text`
  - `type`: `single_select` or `multi_select`
  - `options[]` with `label`, `value`, `next_question_id`

Behavior details:
- Root question cannot be deleted.
- Each question must keep at least one option.
- Deleting a question automatically nulls references pointing to it.
- Save increments `version` only when the flow structure changed; unchanged saves are skipped.

#### Step-by-Step Tutorial: Build a Real Example Flow

Goal: tag members with year + focus area.

1. Open `/admin/onboarding` and select the root question (`q_root`).
2. Rename root to: `Which year are you in?`
3. Replace options with:
   - `Year 1` (`value: year_1`)
   - `Year 2` (`value: year_2`)
   - `Year 3+` (`value: year_3_plus`)
4. Click `Add Question` and create `What areas interest you most?`.
5. Set this second question type to `multi_select`.
6. Add options such as:
   - `AI/ML` (`ai_ml`)
   - `Web Development` (`web_dev`)
   - `Cybersecurity` (`cyber`)
   - `Data Science` (`data_science`)
7. For all root options, set `Next Step` to the second question.
8. Ensure second question options use `End Flow` as next step.
9. Click `Save Flow`.
10. Validate on mobile by logging in with a member profile; the modal should collect both year and topic tags.

Operational recommendation:
- Keep option `value`s stable and machine-friendly (`snake_case`) because shuffle recipes match using stored tag values.

### Shuffle Manager (`/admin/shuffle`)

The shuffle manager is the control plane for group generation and scheduling.

Config persisted on community document:
- `shuffleEnabled`
- `shuffleIntervalDays`
- `minGroupSize` / `maxGroupSize`
- `activeRecipe`
- `priorityTags`
- `targetGroupSize`
- `customStrictnessEnabled`
- `strictness`
- `lastShuffleAt`

Execution model:
- Manual run: calls `functions.createExecution()` with `type: "manual"`.
- Progress tracking: UI polls `shuffle_runs` using `runId` and displays phase/progress/logs.
- Terminal states: `completed`, `failed`, `skipped`.

Live group management:
- Shows active groups with profile avatar hydration.
- Supports member removal from group directly in admin UI.

Responsive behavior (narrow windows):
- Admin sidebar auto-collapses when viewport width is `<= 1200px`.
- Sidebar expansion is locked in this state (expand control is disabled/greyed out) to preserve usable content width.
- Shuffle header now wraps responsively; subtitle (`Command center for ...`) truncates instead of overflowing.
- Toggle controls in Shuffle cards use non-shrinking switch rails and contained knob translation to prevent protrusion on narrow layouts.
- Floating `Save Config` button now uses a fixed width and fixed bottom-right placement (no full-width expansion on small windows).

### Supervision / Moderation (`/admin/monitor`)

Includes two moderation lanes:

1. Group message monitoring
- select active shuffle group
- fetch and stream message history (realtime + polling safety net)

2. Reports queue moderation
- loads pending reports from `reports`
- clicking a report opens target conversation and highlights reported message
- deep-link preselect is supported: `/admin/monitor?reportId=<reportId>`
- report rows show reporter display name for faster triage
- `Block Message` action:
  - replaces body with blocked notice
  - clears attachments array
  - marks report as `resolved`
- `Dismiss` action:
  - leaves original message untouched
  - marks report as `dismissed`
- if a message payload is an internal post share card (for example `postid...`/`post_share` payload), monitor view renders:
  - `share cards are not visible in monitoring view`
- reminder escalation:
  - event-driven `report_reminder` function runs on new report creation
  - sends an HTML email notification to the community admin immediately

3. Dashboard pending-report widget
- dashboard `Messages` card shows latest `10` pending reports
- list is internally scrollable
- each row links to `/admin/monitor?reportId=...`

### Bot Settings (`/admin/settings`)

`community_settings` control surface includes:
- bot enable toggle
- provider selection (`deepseek` / `openai`)
- API key fields
- model discovery and selection via `/api/models`
- layered safeguards:
  - custom instructions (`systemPrompt`)
  - blocked keywords
  - moderation key and fail policy
  - output audit toggle, guidelines, dedicated audit key/model, audit fail policy

Important runtime note:
- `shuffle_users` currently sends templated welcome messages (AI welcome generation path is intentionally disabled in function code).
- `chat_bot_handler` remains the function for bot conversational behavior in chat.

### Admin Messages (`/admin/chat`)

- Admin can DM any member from one interface.
- Conversation IDs follow deterministic format:
  - `dm_${[adminId, memberId].sort().join("_")}`
- Realtime updates with polling fallback.

### Analytics (`/admin/analytics`)

Current analytics page computes:
- total members
- posts today / total posts
- active shuffle groups
- posts-by-type breakdown
- day-of-week member growth distribution
- latest members list

### My Profile (`/admin/profile`)

Admin profile editor/view. Uses same profile collection model as mobile users and bot profile.

## Shuffle Algorithms (Updated)

The web UI recipes map to implementations in `functions/shuffle_users/src/algorithms.js`.

| UI Recipe | Internal Algorithm | Core Strategy |
|---|---|---|
| `random` | `distributeBalanced` | Randomized balanced round-robin with strictness + min/max constraints |
| `study` / `match` | `groupWithTags` | Tag-homogeneous grouping via purity/balance weighted scoring + leftover optimization |
| `mentor` | `groupWithMixing` | Vertical tag mixing with expected-ratio targets and strictness-based variance tolerance |
| `revival` | `groupWithRevival` | Active/inactive mixing using `lastActivityAt` threshold and strictness-driven active distribution |

### Strictness Semantics

Strictness (`0..100`) affects both composition and size tolerance:
- effective group bounds are computed and then clamped by community min/max
- low strictness favors balance/fill and wider tolerance
- high strictness favors purity/ratio constraints and can trigger rebalancing paths

### Scheduled vs Manual Runs

- Manual runs always execute immediately.
- Scheduled runs first enforce:
  - `shuffleEnabled === true`
  - elapsed interval from `lastShuffleAt` >= `shuffleIntervalDays`
- If not due, function returns `skipped` and writes a terminal `shuffle_runs` record.

### Function Safeguards

- Concurrency guard rejects overlapping recent runs for the same community.
- No successful groups => function fails without updating `lastShuffleAt`.
- Old active groups are deactivated after new round creation (best effort).

## APIs and Function Integration

### Next.js API Routes

- `POST /api/models`
  - server-side proxy for provider model listing
  - prevents exposing provider calls directly from browser
- `GET /api/docs`
  - serves `public/docs.md` to in-app docs viewer

### Appwrite Functions Used by Starter

- `shuffle_users`
  - executes grouping algorithms
  - writes `shuffle_groups`
  - writes progress/result into `shuffle_runs`
  - sends templated group welcome messages
- `chat_bot_handler` (configured in settings collection)
  - chat bot responses and moderation/audit pipeline
- `count_update`
  - used by admin post deletion flows to run `cleanupPostArtifacts`
  - also used by mobile interaction flows (`syncLikeCount`, `syncCommentCount`, `bumpShareCount`, `deleteCommentCascade`)
  - removes `post_likes`, `post_comments`, and `post_external_shares` rows for a deleted post
- `report_reminder` (event-driven)
  - listens to `reports` create events
  - sends immediate email notification to the owning community admin
- `submit_report` (invoked by mobile and mobile-web member clients)
  - enforces anti-spam report policy server-side before creating `reports` rows
  - blocks duplicate reporter submissions, pending/blocked message re-reports, and final-decision overflow
  - allows re-report after `dismissed`, but only by reporters who have not already reported that message and only until 3 unique reporters total
- `review_signup_request` (invoked by starter operator queue)
  - verifies the reviewer belongs to the operator team
  - approves or rejects `manual_signup_requests`
  - on approval, creates the applicant Appwrite user + profile and sends the approval email through Appwrite Messaging

## Collection/Data Model Notes

The web app directly depends on these collection-level concepts:
- `communities`: admin ownership, invite code, shuffle config/state
- `profiles`: user/admin/bot display and status fields
- `memberships`: user-to-community relation
- `posts`: feed posts + media references
- `post_likes`: one-like-per-user-per-post rows
- `post_comments`: comments and threaded replies for feed posts
- `post_external_shares`: external share token records (`postId`, `communityId`, metadata); legacy snapshot fields are retained only for backward compatibility
- `messages`: DM/group chat payloads
- `onboarding_flows`: versioned question-tree JSON structure
- `shuffle_groups`: round membership with active flag
- `shuffle_runs`: async run status/progress/logs
- `community_settings`: bot/provider/safety fields
- `reports`: moderation queue for reported messages (`status`)
- `manual_signup_requests`: manual alumni signup review queue (`pending`, `approved`, `rejected`) with evidence file references, reviewer metadata, and approved Appwrite user ID

## Troubleshooting

### `Configuration Error: Shuffle Function ID is missing`

- Ensure `NEXT_PUBLIC_SHUFFLE_FUNCTION_ID` is set in `starter/.env`.
- Confirm the function exists and is executable in Appwrite.

### Admin gets redirected to `/login` even after logging in

- Verify user is in Appwrite Team `NEXT_PUBLIC_ADMIN_TEAM_ID`.
- Confirm the ID points to the correct team (do not rely on fallback in production).

### Shuffle runs stay in pending/no progress

- Verify `NEXT_PUBLIC_SHUFFLE_RUNS_COLLECTION_ID` is set and collection exists.
- Check function logs for auth/env issues (`APPWRITE_FUNCTION_*`, API key/JWT).
- Ensure function has permissions to read/write required collections.

### Reports do not appear in Supervision

- Confirm member clients are configured with `submit_report` function ID:
  - `EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` (mobile-app)
  - `NEXT_PUBLIC_SUBMIT_REPORT_FUNCTION_ID` (mobile-web)
- Confirm `submit_report` function is deployed and can write `reports` rows.
- Confirm `NEXT_PUBLIC_REPORTS_COLLECTION_ID` matches the actual collection ID.

### Report notification emails are not sent

- Confirm `report_reminder` function is deployed and bound to `reports` create events.
- Confirm Messaging email provider is configured in Appwrite.
- Confirm `report_reminder` function variables include `APPWRITE_API_KEY` with `databases.read`, `users.read`, `messages.write`.

### Manual signup submissions fail

- Confirm `NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID` and `NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID` match the Appwrite resources created for the fallback flow.
- Confirm the evidence bucket allows public create access, uses `fileSecurity=false`, and accepts `.zip` uploads up to 30MB.
- Confirm the request collection allows public create and operator-team read/update/delete.

### Operator login or queue access is denied

- Verify `NEXT_PUBLIC_OPERATOR_TEAM_ID` points to the actual Appwrite operator team.
- Ensure the reviewing account is a member of that operator team; admin team membership alone is not enough.
- If `/operator/login` shows `Missing NEXT_PUBLIC_OPERATOR_TEAM_ID.`, fix the env and restart the dev server.

### Approve/reject action fails in `/operator/requests`

- Ensure `NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID` points to deployed `review_signup_request`.
- Confirm the function execute permission is restricted to the operator team.
- Confirm function vars include `APPWRITE_DATABASE_ID`, `MANUAL_SIGNUP_REQUESTS_COLLECTION_ID`, `PROFILES_COLLECTION_ID`, `OPERATOR_TEAM_ID`, `APPROVAL_LOGIN_URL`, and `APPROVAL_RECOVERY_URL`.

### Password recovery emails are not sent

- `starter` uses Appwrite Auth recovery emails, not a custom repo mailer.
- Confirm Appwrite Auth email delivery is configured and the starter web origin is allowed as a platform/redirect target.
- Confirm `/account/recover` and `/account/reset` are reachable on the deployed starter host.

### Docs page shows missing docs

- Ensure `starter/public/docs.md` exists.
- `/docs` renders what `/api/docs` returns, not this README.

### Media upload errors

- Validate Appwrite bucket limits and permissions.
- Bucket should allow intended read rules for client playback paths.

### Post deletion leaves orphan likes/comments/share links

- Ensure `NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID` is set and points to deployed `count_update`.
- Confirm function execute permission allows admin web sessions (`users` or `any`).
- Confirm function env vars include `POST_LIKES_COLLECTION_ID`, `POST_COMMENTS_COLLECTION_ID`, and `POST_EXTERNAL_SHARES_COLLECTION_ID`.
- For local/self-hosted Docker runs, set `APPWRITE_FUNCTION_DOCKER_HOST` when function logs show localhost endpoint connectivity errors.
