# chat_poll_vote

Appwrite function that handles authoritative vote mutations and poll-state reads for chat poll messages stored in the `messages` table.

Supported actions:

- `createPoll`
- `submitVote`
- `getPollState`

`createPoll` request body:

```json
{
  "action": "createPoll",
  "conversationId": "conversation_document_id",
  "question": "Which one?",
  "options": ["Option A", "Option B"],
  "resultsVisibility": "after_vote",
  "allowUnvote": true,
  "closesAt": null
}
```

`createPoll` behavior:

- validates poll question, option count/length, results visibility, and close time server-side
- verifies the requester belongs to the conversation before creating the message
- derives `communityId` from the server-side conversation record instead of trusting the client payload

`submitVote` request body:

```json
{
  "action": "submitVote",
  "messageId": "message_document_id",
  "optionIndex": 0
}
```

- `optionIndex` can be `null` to clear a vote.
- Selecting the currently-selected option toggles (unvotes) when `pollAllowUnvote` is enabled.

`getPollState` request body:

```json
{
  "action": "getPollState",
  "messageId": "message_document_id",
  "adminOverride": false
}
```

Behavior notes:

- Vote mutations and stale public-count reconciles are serialized with a per-message lock.
- The lock is stored as a short-lived synthetic row in `chat_poll_votes`; no additional collection is required.
- Lock rows are filtered out before recounting votes and writing canonical `pollVoteCounts` / `pollTotalVotes` back to `messages`.

Optional lock tuning env vars:

- `CHAT_POLL_VOTE_LOCK_TTL_MS` (default `15000`)
- `CHAT_POLL_VOTE_LOCK_MAX_ATTEMPTS` (default `40`)
- `CHAT_POLL_VOTE_LOCK_RETRY_DELAY_MS` (default `25`)
