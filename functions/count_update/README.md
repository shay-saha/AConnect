# count_update

Server-side counter updater for feed post interactions.

## Why this exists

Regular members can create like/comment rows but should not have broad write access to `posts`.
This function updates `posts.likeCount`, `posts.commentCount`, and `posts.shareCount` using server credentials.

## Recommended approach

Use this function in an event-driven way right after interaction writes:

- After like/unlike: call `syncLikeCount`
- After comment/reply: call `syncCommentCount`
- When member deletes their own comment thread: call `deleteCommentCascade`
- After share action: call `bumpShareCount`
- Before deleting a post: call `cleanupPostArtifacts`

Do **not** run periodic full scans unless you need a repair job.

## Execute payloads

All calls are `POST /` with JSON body.

### `syncLikeCount`

```json
{ "action": "syncLikeCount", "postId": "<post_id>" }
```

### `syncCommentCount`

```json
{ "action": "syncCommentCount", "postId": "<post_id>" }
```

### `bumpShareCount`

```json
{ "action": "bumpShareCount", "postId": "<post_id>", "by": 1 }
```

`by` is optional and clamped to `[-10, 10]`.

### `deleteCommentCascade`

```json
{ "action": "deleteCommentCascade", "postId": "<post_id>", "commentId": "<comment_id>" }
```

Behavior:
- verifies the execution requester (`x-appwrite-user-id`) owns `commentId`
- deletes the comment and all descendants in that comment branch
- recalculates and updates `posts.commentCount`

### `cleanupPostArtifacts`

```json
{ "action": "cleanupPostArtifacts", "postId": "<post_id>" }
```

Deletes related documents in:
- `post_likes`
- `post_comments`
- `post_external_shares`

## Required env vars

- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_API_KEY` (or `APPWRITE_FUNCTION_API_KEY`)
- `APPWRITE_DATABASE_ID`

## Optional env vars (default shown)

- `POSTS_COLLECTION_ID=posts`
- `POST_LIKES_COLLECTION_ID=post_likes`
- `POST_COMMENTS_COLLECTION_ID=post_comments`
- `POST_EXTERNAL_SHARES_COLLECTION_ID=post_external_shares`
- `APPWRITE_FUNCTION_DOCKER_HOST` (optional; local/self-hosted Docker fallback for `localhost` endpoint rewrite)

## Local self-hosted note

If `APPWRITE_FUNCTION_API_ENDPOINT` is `http://localhost/v1` (or `127.0.0.1`) and the function runs inside Docker,
`count_update` rewrites it to a reachable host (override/gateway/`host.docker.internal`), matching `bookings_alumni`/`shuffle_users` behavior.

## Function permissions

- Execute: `users` (or `any`)
- API key scopes should include database read/update/delete on the above collections.
