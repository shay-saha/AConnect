# manage_friendships

Appwrite function for friendship mutations. The mobile app calls this instead of writing directly to the `friendships` collection.

What it does:
- `send`
  - creates a pending friend request
  - auto-accepts if the other user already sent a pending request
  - returns the existing friendship state if the pair is already pending or accepted
- `accept`
  - accepts an incoming pending request
- `decline`
  - deletes an incoming pending request
- `cancel`
  - deletes a pending request the caller originally sent

Policy enforced by the function:
- authenticates the caller from Appwrite execution headers
- rejects friendship creation if either user has blocked the other
- rejects acceptance if either user has blocked the other, and deletes the pending request
- uses one deterministic friendship document ID per unordered user pair to prevent duplicates

Project requirements outside this repo:
- Appwrite Database Table `friendships` must exist
- Appwrite Database Table `blocked_users` must exist
- Direct client writes to `friendships` should be disabled so mutations go through this function

Required env:
- `APPWRITE_FUNCTION_API_ENDPOINT` (or `APPWRITE_ENDPOINT`)
- `APPWRITE_FUNCTION_PROJECT_ID` (or `APPWRITE_PROJECT_ID`)
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)

Optional env:
- `FRIENDSHIPS_COLLECTION_ID` (defaults to `friendships`)
- `BLOCKED_USERS_COLLECTION_ID` (defaults to `blocked_users`)
- `APPWRITE_FUNCTION_DOCKER_HOST` or `APPWRITE_DOCKER_HOST` for self-hosted Docker setups where the runtime sees `localhost`/`127.0.0.1`

Suggested execute permission:
- `any`

Request shapes:

```json
{ "action": "send", "userId": "CURRENT_USER_ID", "targetUserId": "TARGET_USER_ID" }
```

```json
{ "action": "accept", "friendshipId": "FRIENDSHIP_ID" }
```

```json
{ "action": "decline", "friendshipId": "FRIENDSHIP_ID" }
```

```json
{ "action": "cancel", "friendshipId": "FRIENDSHIP_ID" }
```
