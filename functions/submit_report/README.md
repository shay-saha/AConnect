# submit_report

Authoritative message-report submission with moderation anti-spam safeguards.

## Behavior

- Rejects when same message has a `pending` report.
- Rejects when same message has a `resolved` report.
- Rejects when same reporter already reported the same message.
- Rejects when the same message already has reports from 3 unique reporters.
- Creates a new `pending` report otherwise.

## Required environment variables

- `APPWRITE_FUNCTION_API_ENDPOINT` (or `APPWRITE_ENDPOINT`)
- `APPWRITE_FUNCTION_PROJECT_ID` (or `APPWRITE_PROJECT_ID`)
- `APPWRITE_API_KEY` (or `APPWRITE_FUNCTION_API_KEY`) with:
  - `databases.read`
  - `databases.write`
- `APPWRITE_DATABASE_ID`
- `REPORTS_COLLECTION_ID` (default: `reports`)
- `APPWRITE_ADMIN_TEAM_ID` (default: `694453210038d44b8541`)

## Expected request body

```json
{
  "messageId": "message_document_id",
  "conversationId": "conversation_document_id",
  "communityId": "community_document_id",
  "reason": "Potentially harmful"
}
```

`reporterId` is derived from `x-appwrite-user-id` header, not from request body.
