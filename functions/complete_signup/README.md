Finalizes the built-in Appwrite email-OTP signup flow used by `mobile-app`.

Flow:
- `mobile-app` calls this function with `{ "action": "precheck", "email": ... }` before sending the OTP so completed accounts are rejected on the signup page.
- `mobile-app` then calls Appwrite Auth `createEmailToken(...)`, which sends the OTP email and creates or reuses a provisional auth user for that email.
- After the user enters the OTP, `mobile-app` calls this function again with `userId`, `email`, `otp`, `password`, and `displayName`.
- This function exchanges the OTP for a session, rejects accounts that already look completed, then sets the user name, password, and `emailVerification=true`.

What it does:
- prechecks signup emails so completed accounts are rejected before the OTP step
- allows unfinished provisional OTP users for the same email to be reused
- verifies the submitted email OTP
- rejects accounts that already look onboarded
- sets the user name
- sets the user password
- marks the user email as verified

Project requirements outside this repo:
- Appwrite Auth `email-otp` must be enabled
- Appwrite email delivery must be configured for Auth emails
  - self-hosted: configure Appwrite SMTP on the server/project
  - Appwrite Cloud: configure an email provider in Appwrite
- `mobile-app` must point `EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID` at this function if you deploy it under a non-default ID

Required env:
- `APPWRITE_FUNCTION_API_ENDPOINT` (or `APPWRITE_ENDPOINT`)
- `APPWRITE_FUNCTION_PROJECT_ID` (or `APPWRITE_PROJECT_ID`)
- `APPWRITE_API_KEY` (preferred) or `APPWRITE_FUNCTION_API_KEY`
- `APPWRITE_DATABASE_ID` (or `DATABASE_ID`)

Optional env:
- `PROFILES_COLLECTION_ID` (defaults to `profiles`)
- `MEMBERSHIPS_COLLECTION_ID` (defaults to `memberships`)
- `APPWRITE_FUNCTION_DOCKER_HOST` or `APPWRITE_DOCKER_HOST` for self-hosted Docker setups where the runtime sees `localhost`/`127.0.0.1`

Suggested execute permission:
- `any`

Request bodies:

Precheck duplicate email before OTP:

```json
{
  "action": "precheck",
  "email": "member@example.com"
}
```

Finalize signup after OTP:

```json
{
  "userId": "otp_user_id",
  "email": "member@example.com",
  "otp": "123456",
  "password": "password123",
  "displayName": "Member Name"
}
```

Operational notes:
- Appwrite may keep provisional auth users for people who request an OTP and never finish signup.
- Same-email retries reuse that provisional auth user instead of creating a duplicate.
- To remove stale provisional users that are never resumed, deploy and schedule `functions/cleanup_abandoned_signups`.
