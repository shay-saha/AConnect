# block_user

Appwrite function that allows users to block other users in current/previous shuffle groups.

What it does:
- Shows block button on `ProfileViewerScreen` which lets a user block another user.
  - This stops them from being put into another shuffle group with them

- Shows a warning when a user tries to block a friend
- Alerts when a user tries to request a blocked user
- Alerts when a user tries to accept a request from a blocked user

Project requirements outside this repo:
- Appwrite Database Table `blocked_users` must be made (info on migration manual)

Required env:
- `APPWRITE_FUNCTION_API_ENDPOINT` (or `APPWRITE_ENDPOINT`)
- `APPWRITE_FUNCTION_PROJECT_ID` (or `APPWRITE_PROJECT_ID`)
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)

Optional env:
- `PROFILES_COLLECTION_ID` (defaults to `profiles`)
- `BLOCKED_USERS_COLLECTION_ID` (defaults to `blocked_users`)
- `SHUFFLE_GROUPS_COLLECTION_ID` (defaults to `shuffle_groups`)
- `FRIENDSHIPS_COLLECTION_ID` (defaults to `friendships`)
- `APPWRITE_FUNCTION_DOCKER_HOST` or `APPWRITE_DOCKER_HOST` for self-hosted Docker setups where the runtime sees `localhost`/`127.0.0.1`

Suggested execute permission:
- `any`

When user has blocked someone:

```json
{
  "userId": "CURRENT_USER_ID",
  "blockedUserId": "TARGET_USER_ID",
  "blockedAt": "When was the user blocked"
}
```
