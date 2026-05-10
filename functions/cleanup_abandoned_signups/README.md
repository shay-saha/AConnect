Deletes clearly abandoned provisional auth users created by the built-in Appwrite email-OTP signup flow.

Why this exists:
- Appwrite creates a provisional auth user as soon as `createEmailToken(...)` is requested.
- If the person never finishes OTP verification, that auth row stays in Appwrite.
- Same-email retries reuse that provisional user, so this cleanup is only for stale signups that are never resumed.

What it deletes:
- users older than the configured age threshold
- `emailVerification = false`
- blank `name`
- no profile document
- no membership document
- no active sessions

This is intentionally conservative so it does not touch completed member accounts.

Required env:
- `APPWRITE_FUNCTION_API_ENDPOINT` (or `APPWRITE_ENDPOINT`)
- `APPWRITE_FUNCTION_PROJECT_ID` (or `APPWRITE_PROJECT_ID`)
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)

Optional env:
- `PROFILES_COLLECTION_ID` (defaults to `profiles`)
- `MEMBERSHIPS_COLLECTION_ID` (defaults to `memberships`)
- `SIGNUP_CLEANUP_MIN_AGE_MINUTES` (defaults to `60`)
- `SIGNUP_CLEANUP_SCAN_LIMIT` (defaults to `200`)
- `APPWRITE_FUNCTION_DOCKER_HOST` or `APPWRITE_DOCKER_HOST` for self-hosted Docker setups where the runtime sees `localhost`/`127.0.0.1`

Suggested execute permission:
- do not expose this to regular users
- use a schedule trigger, or restrict manual execution to admins only

Suggested schedule:
- `0 * * * *` (hourly)

Important schedule behavior:
- recurring Appwrite schedules do not normally send a request body
- this function defaults `dryRun` to `false`
- scheduled executions therefore perform real deletion unless you manually run a dry run instead

Manual dry run request body:

```json
{
  "dryRun": true
}
```

Manual dry run with overrides:

```json
{
  "dryRun": true,
  "minAgeMinutes": 120,
  "scanLimit": 300
}
```

Manual production run:

```json
{
  "dryRun": false
}
```
