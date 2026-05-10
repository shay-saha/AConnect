# report_reminder

Event-driven Appwrite Function that emails community admins when a new message report is created.

## Behavior

- Triggered by `reports` create events.
- Reads report payload from event body.
- Resolves admin by `reports.communityId -> communities.adminUserId`.
- Sends an email notification through Appwrite Messaging.
- Uses deterministic `messageId` from report ID to avoid duplicate sends on retried executions.

## Required variables

- `APPWRITE_API_KEY` with scopes:
  - `databases.read`
  - `users.read`
  - `messages.write`
- `APPWRITE_DATABASE_ID`

## Optional variables

- `REPORTS_COLLECTION_ID` (default: `reports`)
- `COMMUNITIES_COLLECTION_ID` (default: `communities`)
- `REPORT_REMINDER_ADMIN_MONITOR_URL` (admin deep link shown in email body)
