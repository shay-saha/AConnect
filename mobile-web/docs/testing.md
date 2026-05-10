# Testing Guide

This project currently uses unit/integration-style tests only.

## Commands

```bash
npm run lint
npm test -- --runInBand
```

## Current Coverage Focus

- auth context state transitions and session edge cases
- signup validation rules
- onboarding flow logic and visibility rules
- feed media classification + pagination helpers
- profile tag parsing
- chat policy and chat service behavior
- friends/group mapping and selection helpers

## Important Regression Cases

- active Appwrite session during login should not hard-fail
- web chat payloads must stay text-only
- incoming media messages must render fallback text
- message report API must reject empty reasons

## E2E Status

E2E is intentionally deferred to a future phase.
