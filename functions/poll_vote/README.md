# poll_vote

Authoritative poll voting function for feed polls.

## Action

`submitVote`

Payload:

```json
{ "action": "submitVote", "postId": "<post_id>", "optionIndex": 1 }
```

To unvote explicitly:

```json
{ "action": "submitVote", "postId": "<post_id>", "optionIndex": null }
```

Behavior:
- no existing vote + option => create vote
- existing vote + same option => unvote (delete)
- existing vote + different option => switch vote
- existing vote + null => unvote (delete)
- if `closesAt` is reached, voting changes are rejected (`Poll is closed`)

After mutation, the function scans all `poll_votes` rows for the post (paginated), rebuilds `voteCounts` and `totalVotes`, updates the `polls` row once, and returns the canonical snapshot.

## Response

```json
{
  "ok": true,
  "postId": "<post_id>",
  "selectedOptionIndex": 1,
  "voteCounts": [3, 4, 1],
  "totalVotes": 8
}
```

## Required env vars

- `APPWRITE_FUNCTION_API_ENDPOINT`
- `APPWRITE_FUNCTION_PROJECT_ID`
- `APPWRITE_API_KEY` (or `APPWRITE_FUNCTION_API_KEY`)
- `APPWRITE_DATABASE_ID`
- `POSTS_COLLECTION_ID` (default `posts`)
- `POLLS_COLLECTION_ID` (default `polls`)
- `POLL_VOTES_COLLECTION_ID` (default `poll_votes`)

## Optional env vars

- `APPWRITE_ADMIN_TEAM_ID` (default `694453210038d44b8541`)
- `APPWRITE_FUNCTION_DOCKER_HOST` (local docker localhost endpoint rewrite helper)

## Execute permissions

- `users` (recommended)
- no trigger events required
