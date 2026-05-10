# Local Appwrite Backend Setup

This guide gets a new developer from zero to a working local Appwrite backend for this repo, plus working local `starter` and `mobile-app` clients.

## What This Guide Assumes

- Local project ID is `alumniconnect-demo`, not `alumniconnect_demo`.
  The current Appwrite CLI rejects underscores in custom project IDs.
- You have been given a local-ready `appwrite.config.json` whose top-level `projectId` is already `alumniconnect-demo`.
- The repo-root `appwrite.config.json` is intentionally gitignored and untracked in this repo.
- The push replicates project settings, tables schema, buckets, teams, and functions/code.
  It does not copy live rows, users, or files.

## 1. Prerequisites

- Docker Desktop or Docker Engine with Docker Compose v2
- Enough machine resources for Appwrite
  Official minimums are 2 CPU cores, 4 GB RAM, and 2 GB swap
- Node.js and npm for the frontend apps
- The provided local-ready `appwrite.config.json`

Recommended local ports and hosts for this guide:

- Appwrite Console: `http://localhost`
- Appwrite API endpoint from the host machine: `http://localhost/v1`
- `starter`: `http://localhost:3000`
- `mobile-app`:
  - iOS simulator: `http://localhost/v1`
  - Android emulator: `http://10.0.2.2/v1`
  - physical device: `http://<LAN_IP>/v1`

## 2. Install Appwrite Locally

Appwrite's official self-hosting docs use a Docker installer. Run it in a dedicated folder outside this repo so the generated Appwrite Docker files stay separate from your project code.

Example:

```bash
mkdir -p ~/appwrite-local
cd ~/appwrite-local

docker run -it --rm \
  --volume /var/run/docker.sock:/var/run/docker.sock \
  --volume "$(pwd)"/appwrite:/usr/src/code/appwrite:rw \
  --entrypoint="install" \
  appwrite/appwrite:1.8.1
```

During the installer prompts:

1. Use the default HTTP/HTTPS ports unless you already have a conflict.
2. Choose a strong secret key.
3. Use `localhost` as the main hostname for local development.
4. Use `localhost` as the DNS A record hostname as well.

After installation:

```bash
cd ~/appwrite-local/appwrite
docker compose up -d --remove-orphans
```

Then wait for Appwrite to finish starting.
On macOS and Windows this can take a few minutes.

Open the Console in your browser:

- `http://localhost`

If your local setup lands on `https://localhost` instead, that is still expected for localhost/self-signed development setups.
If you use the HTTPS local endpoint, the CLI section below must also include `appwrite client --self-signed true`.

## 3. Create Your Local Console Account

When the local Console loads, register an account there.

Important:

- This account is local to your self-hosted Appwrite instance only.
- It is not your Appwrite Cloud account.
- Credentials and sessions from Appwrite Cloud do not carry over automatically.

## 4. Install the Appwrite CLI

Appwrite Functions are pushed through the Appwrite CLI.

Recommended install options from the official CLI docs:

Homebrew:

```bash
brew install appwrite
```

npm fallback:

```bash
npm install -g appwrite-cli
```

Verify the install:

```bash
appwrite --version
```

## 5. Point the CLI to Your Local Instance

The CLI often points to Appwrite Cloud or a previously used project by default.
Switch it to your local instance before doing anything else.

For plain HTTP localhost:

```bash
appwrite client --endpoint http://localhost/v1
```

If your local instance is on self-signed HTTPS instead:

```bash
appwrite client --endpoint https://localhost/v1
appwrite client --self-signed true
```

Now log in to the local instance:

```bash
appwrite login --endpoint http://localhost/v1 --email "YOUR_LOCAL_APPWRITE_EMAIL" --password "YOUR_LOCAL_APPWRITE_PASSWORD"
```

If you are using `https://localhost/v1`, use that endpoint instead when logging in.

## 6. Create the Local Project

Create the local Appwrite project with the exact ID used by the local-ready config:

```bash
appwrite projects create --project-id alumniconnect-demo --name "AlumniConnect Demo"
```

Then make sure the CLI is targeting that project:

```bash
appwrite client --endpoint http://localhost/v1 --project-id alumniconnect-demo
```

If you are on self-signed HTTPS, use:

```bash
appwrite client --endpoint https://localhost/v1 --project-id alumniconnect-demo
appwrite client --self-signed true
```

## 7. Place the Provided `appwrite.config.json`

Put the provided local-ready `appwrite.config.json` in the repo root:

- [appwrite.config.json](/alumniconnect/appwrite.config.json)

That file is not tracked by git in this repo, which is intentional.

Verify it targets the local project:

```bash
node -e "console.log(require('./appwrite.config.json').projectId)"
```

Expected output:

```text
alumniconnect-demo
```

The config file can still contain live resource IDs for databases, tables, buckets, teams, and functions.
That is expected.
Those IDs are the deployment blueprint you want to recreate locally.

The important part is that the CLI is already pointed at your local Appwrite instance and local project.
Per the Appwrite CLI docs, the endpoint and project configured with `appwrite client` take precedence over the local `appwrite.config.json`.

## 8. Push the Backend Resources

From the repo root:

```bash
appwrite push all --all --force
```

What this should create in the local project:

- project settings
- 1 database
- 24 tables
- 5 buckets
- 2 teams
- 15 functions

What this does not create:

- live data rows
- live user accounts
- live uploaded files

After the push, wait for all function deployments to finish building in the Console before continuing.

### If `appwrite push all --all --force` does not complete cleanly

Local Appwrite setups can partially succeed.
For example, settings may push successfully while buckets or some function deployments fail.
If that happens, do not start over from scratch immediately.

Instead, switch to the interactive push flow and push each category one by one:

```bash
appwrite push
```

The CLI will show categories like:

- `Settings (Project)`
- `Functions (Deployment)`
- `Tables (TablesDB)`
- `Buckets (Storage)`
- `Teams (Auth)`

Recommended recovery workflow:

1. Run `appwrite push`
2. Select `Settings (Project)` and let it finish
3. Run `appwrite push` again
4. Select `Functions (Deployment)` and let it finish
5. Repeat the same process for `Tables (TablesDB)`, `Buckets (Storage)`, and `Teams (Auth)`

This is useful because:

- it isolates which category is actually failing
- it avoids mixing successful and failed resources in one long output stream
- it lets you retry only the category that failed instead of rerunning everything

Additional notes:

- `appwrite push all --all --force` can partially succeed. For example, some functions may deploy while a few others fail, or tables may begin creating while bucket validation fails.
- A later interactive push does not undo the resources that were already created successfully. It only helps you continue category by category.
- If one category fails, fix that category's error first, then run `appwrite push` again and retry only that category.
- You do not need to delete the project and start over unless the local project is clearly in a bad state and repeated retries still fail.

Expected local resources after a successful push:

- Database: `69443cdc0025709cffb9`
- Teams:
  - `694453210038d44b8541` -> `admins`
  - `operator` -> `operator`
- Buckets:
  - `69457a120032ce0b23ae` -> `media`
  - `thumbnails` -> `Thumbnails`
  - `chatMedia` -> `chatMedia`
  - `BetaAssets` -> `BetaAssets`
  - `manual_signup_evidence` -> `manual_signup_evidence`

## 9. Add the Missing Appwrite Platforms

The current config does not represent project platforms.
Add these manually in the Appwrite Console under Project Settings -> Platforms.

### Web

Add a Web platform for local `starter`.

- Hostname: `localhost`

If you later test `starter` from a LAN IP such as `192.168.x.x:3000`, add that host as an additional web platform too.

### Android

Add an Android platform for the React Native app.

- Package name: `com.louisl404.mobileapp`

### Apple

Add an Apple platform for the React Native app.

- Bundle identifier: `com.louisl404.mobileapp`

## 10. Create One Shared Local Server API Key

This repo has multiple functions and one server-side `starter` route that expect a server API key.
For local development, the simplest setup is to create one shared key and reuse it everywhere a server key is needed.

Create it in the Console:

- Overview -> Integration -> API Keys -> Create API key

Name suggestion:

- `local-dev-backend`

Give it these scopes:

- `sessions.write`
- `users.read`
- `users.write`
- `teams.read`
- `databases.read`
- `databases.write`
- `rows.read`
- `rows.write`
- `files.read`
- `files.write`
- `messages.write`
- `targets.read`
- `targets.write`

Save the key value immediately.
Treat it as a secret.
Do not put it in client-side mobile or browser env vars.

This guide refers to that key as:

- `<LOCAL_SERVER_API_KEY>`

## 11. Configure `starter`

Copy the example env file:

```bash
cp .env.example .env.local
```

Use this as the local baseline:

```dotenv
NEXT_PUBLIC_APPWRITE_ENDPOINT=http://localhost/v1
NEXT_PUBLIC_APPWRITE_PROJECT_ID=alumniconnect-demo
NEXT_PUBLIC_APPWRITE_DATABASE_ID=69443cdc0025709cffb9

APPWRITE_API_KEY=<LOCAL_SERVER_API_KEY>

NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID=communities
NEXT_PUBLIC_COMMUNITY_SETTINGS_COLLECTION_ID=community_settings
NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID=memberships
NEXT_PUBLIC_MESSAGES_COLLECTION_ID=messages
NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID=onboarding_flows
NEXT_PUBLIC_POSTS_COLLECTION_ID=posts
NEXT_PUBLIC_POLLS_COLLECTION_ID=polls
NEXT_PUBLIC_POLL_VOTES_COLLECTION_ID=poll_votes
NEXT_PUBLIC_POST_LIKES_COLLECTION_ID=post_likes
NEXT_PUBLIC_POST_COMMENTS_COLLECTION_ID=post_comments
NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID=post_external_shares
NEXT_PUBLIC_PROFILES_COLLECTION_ID=profiles
NEXT_PUBLIC_REPORTS_COLLECTION_ID=reports
NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID=shuffle_groups
NEXT_PUBLIC_SHUFFLE_RUNS_COLLECTION_ID=shuffle_runs

NEXT_PUBLIC_STORAGE_BUCKET_ID=69457a120032ce0b23ae

NEXT_PUBLIC_SHUFFLE_FUNCTION_ID=69459056000da113c675
NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID=699647f6003bffef4120
NEXT_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID=chat_poll_vote
NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID=review_signup_request

NEXT_PUBLIC_ADMIN_TEAM_ID=694453210038d44b8541
NEXT_PUBLIC_OPERATOR_TEAM_ID=operator

NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID=manual_signup_requests
NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID=manual_signup_evidence
```

Notes:

- `APPWRITE_API_KEY` is only for server-side use in `starter/src/app/api/manual-signup/route.js`.
- `NEXT_PUBLIC_STORAGE_BUCKET_ID` should point to the pushed `media` bucket: `69457a120032ce0b23ae`.
- `NEXT_PUBLIC_OPERATOR_TEAM_ID` must be exactly `operator`.

Start the app:

```bash
cd starter
npm install
npm run dev
```

Expected local URLs:

- `http://localhost:3000`
- `http://localhost:3000/login`
- `http://localhost:3000/operator/login`
- `http://localhost:3000/admin`
- `http://localhost:3000/manual-signup`
- `http://localhost:3000/account/recover`

## 12. Configure `mobile-app`

Copy the example env file:

```bash
cd mobile-app
cp .env.example .env.local
```

Use the same common values everywhere, but choose the network endpoints that match your test target.

### Common values

```dotenv
EXPO_PUBLIC_APPWRITE_PROJECT_ID=alumniconnect-demo
EXPO_PUBLIC_APPWRITE_PLATFORM=com.louisl404.mobileapp

EXPO_PUBLIC_DATABASE_ID=69443cdc0025709cffb9

EXPO_PUBLIC_COMMUNITIES_COLLECTION_ID=communities
EXPO_PUBLIC_PROFILES_COLLECTION_ID=profiles
EXPO_PUBLIC_PROFILE_KUDOS_COLLECTION_ID=profile_kudos
EXPO_PUBLIC_MEMBERSHIPS_COLLECTION_ID=memberships
EXPO_PUBLIC_POSTS_COLLECTION_ID=posts
EXPO_PUBLIC_POLLS_COLLECTION_ID=polls
EXPO_PUBLIC_POLL_VOTES_COLLECTION_ID=poll_votes
EXPO_PUBLIC_CHAT_POLL_VOTES_COLLECTION_ID=chat_poll_votes
EXPO_PUBLIC_POST_LIKES_COLLECTION_ID=post_likes
EXPO_PUBLIC_POST_COMMENTS_COLLECTION_ID=post_comments
EXPO_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID=post_external_shares
EXPO_PUBLIC_MESSAGES_COLLECTION_ID=messages
EXPO_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID=shuffle_groups
EXPO_PUBLIC_FRIENDSHIPS_COLLECTION_ID=friendships
EXPO_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID=onboarding_flows
EXPO_PUBLIC_MUSIC_METADATA_COLLECTION_ID=music_metadata
EXPO_PUBLIC_REPORTS_COLLECTION_ID=reports
EXPO_PUBLIC_AVAILABILITY_SLOTS_COLLECTION_ID=availability_slots
EXPO_PUBLIC_BOOKINGS_COLLECTION_ID=bookings
EXPO_PUBLIC_BLOCKED_USERS_COLLECTION_ID=blocked_users

EXPO_PUBLIC_BOOKINGS_FUNCTION_ID=6993a4280032a4523452
EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID=699647f6003bffef4120
EXPO_PUBLIC_POLL_VOTE_FUNCTION_ID=poll_vote
EXPO_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID=chat_poll_vote
EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID=submit_report
EXPO_PUBLIC_BLOCK_USER_FUNCTION_ID=block_user
EXPO_PUBLIC_MANAGE_FRIENDSHIP_FUNCTION_ID=manage_friendships
EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID=complete_signup

EXPO_PUBLIC_STORAGE_BUCKET_ID=69457a120032ce0b23ae
EXPO_PUBLIC_FEED_STORAGE_BUCKET_ID=69457a120032ce0b23ae
EXPO_PUBLIC_CHAT_STORAGE_BUCKET_ID=chatMedia
EXPO_PUBLIC_THUMBNAILS_BUCKET_ID=thumbnails

EXPO_PUBLIC_ADMIN_TEAM_ID=694453210038d44b8541
```

### iOS simulator

```dotenv
EXPO_PUBLIC_APPWRITE_ENDPOINT=http://localhost/v1
EXPO_PUBLIC_STARTER_PUBLIC_URL=http://localhost:3000
EXPO_PUBLIC_MANUAL_SIGNUP_URL=http://localhost:3000/manual-signup
EXPO_PUBLIC_PASSWORD_RECOVERY_URL=http://localhost:3000/account/recover
```

### Android emulator

```dotenv
EXPO_PUBLIC_APPWRITE_ENDPOINT=http://10.0.2.2/v1
EXPO_PUBLIC_STARTER_PUBLIC_URL=http://10.0.2.2:3000
EXPO_PUBLIC_MANUAL_SIGNUP_URL=http://10.0.2.2:3000/manual-signup
EXPO_PUBLIC_PASSWORD_RECOVERY_URL=http://10.0.2.2:3000/account/recover
```

### Physical device

Replace `<LAN_IP>` with the IP address of the machine running Appwrite and `starter`.

```dotenv
EXPO_PUBLIC_APPWRITE_ENDPOINT=http://<LAN_IP>/v1
EXPO_PUBLIC_STARTER_PUBLIC_URL=http://<LAN_IP>:3000
EXPO_PUBLIC_MANUAL_SIGNUP_URL=http://<LAN_IP>:3000/manual-signup
EXPO_PUBLIC_PASSWORD_RECOVERY_URL=http://<LAN_IP>:3000/account/recover
```

Start the app:

```bash
cd mobile-app
npm install
npx expo start -c
```

Notes:

- This guide ignores `mobile-web`.
- Set `EXPO_PUBLIC_BLOCK_USER_FUNCTION_ID` and `EXPO_PUBLIC_MANAGE_FRIENDSHIP_FUNCTION_ID` explicitly.
  The code still has old hardcoded fallback IDs that do not match the current config.
- If you switch between simulator and emulator, update the network-dependent URLs and restart Expo.

## 13. Configure Function Variables

Open Appwrite Console -> Functions -> each function -> Settings -> Variables.

Rules for this repo:

- Do not assume `appwrite push all --all --force` has fully configured function variables.
  In this repo, most function vars are not captured in `appwrite.config.json`.
- Use secret variables for keys and secrets.
- Appwrite runtime injects `APPWRITE_FUNCTION_API_ENDPOINT` and `APPWRITE_FUNCTION_PROJECT_ID` for deployed functions.
  Most functions can rely on those automatically.
- Two legacy functions still read `APPWRITE_ENDPOINT` and `APPWRITE_PROJECT_ID` directly.
  You must set those manually for them.
- If a function logs a localhost/Docker connectivity error, only then add `APPWRITE_FUNCTION_DOCKER_HOST`.
  On macOS and Windows, `host.docker.internal` is usually the right value.

### Shared values used below

Use these values consistently when the variable is needed:

| Key | Value |
| --- | --- |
| `APPWRITE_API_KEY` | `<LOCAL_SERVER_API_KEY>` |
| `APPWRITE_DATABASE_ID` | `69443cdc0025709cffb9` |
| `APPWRITE_ADMIN_TEAM_ID` | `694453210038d44b8541` |
| `OPERATOR_TEAM_ID` | `operator` |
| `APPWRITE_ENDPOINT` | `http://localhost/v1` |
| `APPWRITE_PROJECT_ID` | `alumniconnect-demo` |
| `REPORT_REMINDER_ADMIN_MONITOR_URL` | `http://localhost:3000/admin/monitor` |
| `APPROVAL_LOGIN_URL` | `http://localhost:3000` |
| `APPROVAL_RECOVERY_URL` | `http://localhost:3000/account/recover` |

Because this guide explicitly ignores `mobile-web`, there is no dedicated local web member-login route to use in the manual-signup approval email.
Set `APPROVAL_LOGIN_URL` to a harmless local landing page such as `http://localhost:3000`, or replace it with your own local member-login URL if you create one.

### Function matrix

| Function | Function ID | Trigger | Required vars | Optional vars | Notes |
| --- | --- | --- | --- | --- | --- |
| `shuffle_users` | `69459056000da113c675` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `COMMUNITIES_COLLECTION_ID=communities`, `MEMBERSHIPS_COLLECTION_ID=memberships`, `SHUFFLE_GROUPS_COLLECTION_ID=shuffle_groups`, `PROFILES_COLLECTION_ID=profiles`, `MESSAGES_COLLECTION_ID=messages`, `API_KEYS_COLLECTION_ID=community_settings`, `SHUFFLE_RUNS_COLLECTION_ID=shuffle_runs`, `BLOCKED_USERS_COLLECTION_ID=blocked_users` | `APPWRITE_FUNCTION_DOCKER_HOST` | Used by the admin portal shuffle flow. Runtime endpoint/project vars are enough. |
| `chat_bot_handler` | `696c1c8800085d1d12a9` | Messages row create/update | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `MESSAGES_COLLECTION_ID=messages`, `API_KEYS_COLLECTION_ID=community_settings`, `SHUFFLE_GROUPS_COLLECTION_ID=shuffle_groups`, `PROFILES_COLLECTION_ID=profiles` | none | Reads bot/provider config from `community_settings`. |
| `GenerateThumbnail` | `697587cf002a489b48c0` | `media` bucket file create/delete/update | `APPWRITE_API_KEY`, `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `MEDIA_BUCKET_ID=69457a120032ce0b23ae`, `THUMBNAILS_BUCKET_ID=thumbnails` | none | Legacy function. It does not read `APPWRITE_FUNCTION_API_ENDPOINT`, so set `APPWRITE_ENDPOINT` and `APPWRITE_PROJECT_ID` manually. |
| `parse_music_metadata` | `6978dbc2003d183bec65` | `media` bucket file create/delete/update | `APPWRITE_API_KEY`, `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `DATABASE_ID=69443cdc0025709cffb9`, `MEDIA_BUCKET_ID=69457a120032ce0b23ae`, `THUMBNAILS_BUCKET_ID=thumbnails`, `MUSIC_METADATA_COLLECTION_ID=music_metadata` | none | Legacy function. Same manual endpoint/project requirement as `GenerateThumbnail`. |
| `bookings_alumni` | `6993a4280032a4523452` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `PROFILES_COLLECTION_ID=profiles`, `COMMUNITIES_COLLECTION_ID=communities`, `MEMBERSHIPS_COLLECTION_ID=memberships`, `AVAILABILITY_SLOTS_COLLECTION_ID=availability_slots`, `BOOKINGS_COLLECTION_ID=bookings`, `BOOKING_SLOT_LOCKS_COLLECTION_ID=booking_slot_locks` | `BOOKINGS_INCOMING_REQUESTS_URL`, `BOOKINGS_ALL_REQUESTS_URL`, `BOOKINGS_CRON_SECRET`, `APPWRITE_FUNCTION_DOCKER_HOST` | If you test booking emails, use absolute local URLs instead of leaving the defaults relative. `BOOKINGS_CRON_SECRET` is required if you manually call the expiry action outside the schedule trigger. |
| `count_update` | `699647f6003bffef4120` | Manual/on-demand and `profile_kudos` create/delete | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `POSTS_COLLECTION_ID=posts`, `POST_LIKES_COLLECTION_ID=post_likes`, `POST_COMMENTS_COLLECTION_ID=post_comments`, `POST_EXTERNAL_SHARES_COLLECTION_ID=post_external_shares`, `PROFILES_COLLECTION_ID=profiles`, `PROFILE_KUDOS_COLLECTION_ID=profile_kudos` | `APPWRITE_FUNCTION_DOCKER_HOST` | Needed by both `starter` and `mobile-app`. |
| `poll_vote` | `poll_vote` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `POSTS_COLLECTION_ID=posts`, `POLLS_COLLECTION_ID=polls`, `POLL_VOTES_COLLECTION_ID=poll_votes` | `APPWRITE_ADMIN_TEAM_ID`, `APPWRITE_FUNCTION_DOCKER_HOST` | Execute is `users`. Used by the mobile app feed poll UI. |
| `submit_report` | `submit_report` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `REPORTS_COLLECTION_ID=reports`, `APPWRITE_ADMIN_TEAM_ID` | `APPWRITE_FUNCTION_DOCKER_HOST` | Execute is `users`. Used by the mobile app report flow. |
| `report_reminder` | `report_reminder` | `reports` row create | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID` | `REPORTS_COLLECTION_ID=reports`, `COMMUNITIES_COLLECTION_ID=communities`, `PROFILES_COLLECTION_ID=profiles`, `REPORT_REMINDER_ADMIN_MONITOR_URL`, `APP_ICON_URL` | If you test local email links, set `REPORT_REMINDER_ADMIN_MONITOR_URL=http://localhost:3000/admin/monitor`. You can leave `APP_ICON_URL` blank. |
| `chat_poll_vote` | `chat_poll_vote` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `MESSAGES_COLLECTION_ID=messages`, `SHUFFLE_GROUPS_COLLECTION_ID=shuffle_groups`, `FRIENDSHIPS_COLLECTION_ID=friendships`, `CHAT_POLL_VOTES_COLLECTION_ID=chat_poll_votes` | `APPWRITE_ADMIN_TEAM_ID`, `CHAT_POLL_VOTE_LOCK_TTL_MS`, `CHAT_POLL_VOTE_LOCK_MAX_ATTEMPTS`, `CHAT_POLL_VOTE_LOCK_RETRY_DELAY_MS`, `APPWRITE_FUNCTION_DOCKER_HOST` | Used by mobile chat polls and `starter` admin monitor. |
| `complete_signup` | `complete_signup` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID` | `PROFILES_COLLECTION_ID=profiles`, `MEMBERSHIPS_COLLECTION_ID=memberships`, `APPWRITE_FUNCTION_DOCKER_HOST` | Executes the email-OTP completion flow. This requires Appwrite Auth email delivery if you want to test actual OTP emails. Not required for the base smoke test in this guide. |
| `cleanup_abandoned_signups` | `cleanup_abandoned_signups` | Schedule `0 * * * *` | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID` | `PROFILES_COLLECTION_ID=profiles`, `MEMBERSHIPS_COLLECTION_ID=memberships`, `SIGNUP_CLEANUP_MIN_AGE_MINUTES`, `SIGNUP_CLEANUP_SCAN_LIMIT`, `APPWRITE_FUNCTION_DOCKER_HOST` | Hourly cleanup for stale provisional OTP users. |
| `review_signup_request` | `review_signup_request` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `MANUAL_SIGNUP_REQUESTS_COLLECTION_ID=manual_signup_requests`, `PROFILES_COLLECTION_ID=profiles`, `OPERATOR_TEAM_ID=operator`, `APPROVAL_LOGIN_URL`, `APPROVAL_RECOVERY_URL` | `APP_ICON_URL`, `APPWRITE_FUNCTION_DOCKER_HOST` | Important: set `OPERATOR_TEAM_ID=operator`. The built-in defaults still point at live URLs. Because this guide ignores `mobile-web`, use a local placeholder for `APPROVAL_LOGIN_URL` unless you add your own member-login web route. |
| `block_user` | `block_user` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID` | `PROFILES_COLLECTION_ID=profiles`, `BLOCKED_USERS_COLLECTION_ID=blocked_users`, `SHUFFLE_GROUPS_COLLECTION_ID=shuffle_groups`, `FRIENDSHIPS_COLLECTION_ID=friendships`, `APPWRITE_FUNCTION_DOCKER_HOST` | Used by the mobile app user-block flow. |
| `manage_friendships` | `manage_friendships` | Manual/on-demand | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID` | `FRIENDSHIPS_COLLECTION_ID=friendships`, `BLOCKED_USERS_COLLECTION_ID=blocked_users`, `APPWRITE_FUNCTION_DOCKER_HOST` | Used by the mobile app friendship request flow. |
| `cleanup_messages` | not in provided config | repo-only, not pushed by default | `APPWRITE_API_KEY`, `APPWRITE_DATABASE_ID`, `MESSAGES_COLLECTION_ID=messages` | none | This directory exists in `/functions`, but it is not in the current `appwrite.config.json`, so the standard push does not create it locally. Ignore unless you intentionally add it. |

## 14. Create Mock Users

For the base smoke test, create the users manually in the Appwrite Console.
This avoids blocking on SMTP or OTP email setup.

Create these accounts under Auth -> Users:

1. One admin user
2. One operator user
3. At least two regular users

Use known email addresses and passwords so you can log in easily.

Then assign team membership:

- add the admin user to `admins`
- add the operator user to `operator`
- keep the regular users out of both teams

Recommended approach:

- create all users in the Console first
- then use Teams -> Memberships to assign admin/operator roles

You can also do this with the CLI if you prefer, but the Console is simpler for the first local setup.

## 15. Smoke Test The Whole Stack

### Admin portal

1. Start `starter`.
2. Open `http://localhost:3000/login`.
3. Log in with the admin account.
4. Open the admin portal.
5. Create a community.
6. Copy that community's invite code.

### Mobile app

1. Start `mobile-app`.
2. Log in with a regular user account.
3. Join the community using the invite code created from `starter`.
4. Repeat with at least one more regular user.

Expected behavior:

- The mobile app should create a `profiles` row on first login if that user does not already have one.
- Once the membership row exists, the user should leave the join screen and enter the app.

After that, test freely:

- feed
- onboarding
- group chat
- friends
- moderation/report flow

## 16. Validation Checklist

Work through this list in order.

### Appwrite and CLI

- Console opens at `http://localhost`
- your local Console account can sign in
- `appwrite --version` works
- CLI is pointed at the local instance, not Cloud
- local project `alumniconnect-demo` exists
- `node -e "console.log(require('./appwrite.config.json').projectId)"` prints `alumniconnect-demo`

### Resource push

- `appwrite push all --all --force` completes from repo root
- local Appwrite now contains:
  - 1 database
  - 24 tables
  - 5 buckets
  - 15 deployed functions
  - `admins` and `operator` teams
- all 15 configured functions finish building successfully

### Function variables

- every function used by `starter` or `mobile-app` has the variables listed above
- `review_signup_request` has `OPERATOR_TEAM_ID=operator`
- `GenerateThumbnail` and `parse_music_metadata` have manual `APPWRITE_ENDPOINT` and `APPWRITE_PROJECT_ID`
- shared server key is present as `APPWRITE_API_KEY` wherever required

### Frontends

- `starter` can sign in as the admin user
- the admin user can create a community
- `mobile-app` can sign in as regular users
- regular users can join the admin-created community

## 17. Troubleshooting Notes

### The CLI still seems to target Cloud

Run `appwrite client` again with the local endpoint and project:

```bash
appwrite client --endpoint http://localhost/v1 --project-id alumniconnect-demo
```

If you use self-signed HTTPS locally:

```bash
appwrite client --endpoint https://localhost/v1 --project-id alumniconnect-demo
appwrite client --self-signed true
```

### A function cannot reach `localhost`

If the function logs show a localhost rewrite or connectivity problem from inside Docker, add:

- `APPWRITE_FUNCTION_DOCKER_HOST=host.docker.internal`

Only do this if the logs show the problem.
Most functions in this repo already try to rewrite localhost automatically.

### OTP signup or recovery emails do not work

That is separate from the base smoke test.
If you want to test actual email flows, you also need to configure Appwrite email delivery in the local Appwrite instance.

### The mobile app cannot reach `starter`

For Android emulators and physical devices, do not use `http://localhost:3000` in URLs opened from the device.
Use:

- Android emulator: `http://10.0.2.2:3000`
- physical device: `http://<LAN_IP>:3000`

## References

- [Appwrite self-hosting installation](https://appwrite.io/docs/advanced/self-hosting/installation)
- [Appwrite localhost TLS/self-signed note](https://appwrite.io/docs/advanced/self-hosting/configuration/tls-certificates)
- [Appwrite CLI installation](https://appwrite.io/docs/tooling/command-line/installation)
- [Appwrite CLI non-interactive and `push all --all --force`](https://appwrite.io/docs/tooling/command-line/non-interactive)
- [Appwrite CLI functions deployments](https://appwrite.io/docs/tooling/command-line/functions)
- [Appwrite CLI teams deployments](https://appwrite.io/docs/tooling/command-line/teams)
- [Appwrite API key scopes](https://appwrite.io/docs/advanced/platform/api-keys)
