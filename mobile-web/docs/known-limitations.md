# Known Limitations

## Chat (Web)

- compose is text-only (no image/video/audio/file upload controls)
- incoming media from other users is not viewable in web chat
- fallback message is shown instead:
  - `Sorry you can't view this message in web, please use your mobile app instead.`

## Offline / Storage

- no local-first vault equivalent on web
- no SQLite media cache behavior from the React Native app
- no storage management panel equivalent to native file-system controls

## Feature Scope Differences vs Mobile App

- mobile-native sharing/gesture behavior is simplified on web
- some advanced media UX from React Native is not replicated

## Testing Scope

- unit tests are in place
- end-to-end browser/device automation is deferred
