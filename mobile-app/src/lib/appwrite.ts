import { Client, Account, Databases, Storage, Functions, ID, Teams } from "react-native-appwrite";
import "react-native-url-polyfill/auto";

const APPWRITE_ENDPOINT = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const APPWRITE_PROJECT_ID = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "6946004d003785727a5c";
const APPWRITE_PLATFORM = process.env.EXPO_PUBLIC_APPWRITE_PLATFORM || "com.louisl404.mobileapp";

export const DATABASE_ID = process.env.EXPO_PUBLIC_DATABASE_ID || "69443cdc0025709cffb9";
export const COMMUNITIES_COLLECTION_ID = process.env.EXPO_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
export const PROFILES_COLLECTION_ID = process.env.EXPO_PUBLIC_PROFILES_COLLECTION_ID || "profiles";
export const MEMBERSHIPS_COLLECTION_ID = process.env.EXPO_PUBLIC_MEMBERSHIPS_COLLECTION_ID || "memberships";
export const POSTS_COLLECTION_ID = process.env.EXPO_PUBLIC_POSTS_COLLECTION_ID || "posts";
export const POLLS_COLLECTION_ID = process.env.EXPO_PUBLIC_POLLS_COLLECTION_ID || "polls";
export const POLL_VOTES_COLLECTION_ID =
  process.env.EXPO_PUBLIC_POLL_VOTES_COLLECTION_ID ||
  process.env.EXPO_PUBLIC_VOTES_COLLECTION_ID ||
  "poll_votes";
export const CHAT_POLL_VOTES_COLLECTION_ID =
  process.env.EXPO_PUBLIC_CHAT_POLL_VOTES_COLLECTION_ID ||
  "chat_poll_votes";
export const POST_LIKES_COLLECTION_ID =
  process.env.EXPO_PUBLIC_POST_LIKES_COLLECTION_ID || "post_likes";
export const POST_COMMENTS_COLLECTION_ID =
  process.env.EXPO_PUBLIC_POST_COMMENTS_COLLECTION_ID || "post_comments";
export const POST_EXTERNAL_SHARES_COLLECTION_ID =
  process.env.EXPO_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID || "post_external_shares";
export const PROFILE_KUDOS_COLLECTION_ID =
  process.env.EXPO_PUBLIC_PROFILE_KUDOS_COLLECTION_ID || "profile_kudos";
export const MESSAGES_COLLECTION_ID = process.env.EXPO_PUBLIC_MESSAGES_COLLECTION_ID || "messages";
export const SHUFFLE_GROUPS_COLLECTION_ID = process.env.EXPO_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
export const FRIENDSHIPS_COLLECTION_ID = process.env.EXPO_PUBLIC_FRIENDSHIPS_COLLECTION_ID || "friendships";
export const ONBOARDING_FLOWS_COLLECTION_ID = process.env.EXPO_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID || "onboarding_flows";
export const MUSIC_METADATA_COLLECTION_ID = process.env.EXPO_PUBLIC_MUSIC_METADATA_COLLECTION_ID || "music_metadata";
export const AVAILABILITY_SLOTS_COLLECTION_ID =
  process.env.EXPO_PUBLIC_AVAILABILITY_SLOTS_COLLECTION_ID || "availability_slots";
export const BOOKINGS_COLLECTION_ID =
  process.env.EXPO_PUBLIC_BOOKINGS_COLLECTION_ID || "bookings";
export const BLOCKED_USERS_COLLECTION_ID = process.env.EXPO_PUBLIC_BLOCKED_USERS_COLLECTION_ID || "blocked_users";

export const BOOKINGS_FUNCTION_ID =
  process.env.EXPO_PUBLIC_BOOKINGS_FUNCTION_ID || "6993a4280032a4523452";
export const COUNT_UPDATE_FUNCTION_ID =
  process.env.EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID || "699647f6003bffef4120";
export const POLL_VOTE_FUNCTION_ID =
  process.env.EXPO_PUBLIC_POLL_VOTE_FUNCTION_ID || "poll_vote";
export const CHAT_POLL_VOTE_FUNCTION_ID =
  process.env.EXPO_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID || "chat_poll_vote";
export const SUBMIT_REPORT_FUNCTION_ID =
  process.env.EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID || "submit_report";
export const BLOCK_USER_FUNCTIONS_ID =
  process.env.EXPO_PUBLIC_BLOCK_USER_FUNCTION_ID || "69a8ad0f000daeb02242";
export const MANAGE_FRIENDSHIP_FUNCTION_ID =
  process.env.EXPO_PUBLIC_MANAGE_FRIENDSHIP_FUNCTION_ID || "69b0836c002358935a0e";
  
export const COMPLETE_SIGNUP_FUNCTION_ID =
  process.env.EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID || "complete_signup";

/**
 * Trim and de-duplicate trailing slashes from configured URLs.
 */
function normalizeUrl(raw?: string | null): string {
  const value = String(raw || "").trim();
  if (!value) return "";
  return value.replace(/\/+$/, "");
}

const configuredPublicWebBaseUrl = normalizeUrl(
  process.env.EXPO_PUBLIC_MOBILE_WEB_BASE_URL ||
  process.env.EXPO_PUBLIC_MOBILE_WEB_URL ||
  process.env.EXPO_PUBLIC_EXTERNAL_SHARE_BASE_URL ||
  process.env.EXPO_PUBLIC_PUBLIC_WEB_URL ||
  process.env.EXPO_PUBLIC_STARTER_PUBLIC_URL
);

export const PUBLIC_WEB_BASE_URL = configuredPublicWebBaseUrl;

/** @deprecated Use FEED_BUCKET_ID or CHAT_BUCKET_ID instead */
export const STORAGE_BUCKET_ID = process.env.EXPO_PUBLIC_STORAGE_BUCKET_ID || "deprecated_bucket";
/** Feed media bucket (Permanent, restricted) */
export const FEED_BUCKET_ID = process.env.EXPO_PUBLIC_FEED_STORAGE_BUCKET_ID || "69457a120032ce0b23ae";
/** Chat media bucket (Auto-expiring 15-day retention) */
export const CHAT_BUCKET_ID = process.env.EXPO_PUBLIC_CHAT_STORAGE_BUCKET_ID || "chatMedia";
/** Thumbnails bucket for cover art and video thumbnails */
export const THUMBNAILS_BUCKET_ID = process.env.EXPO_PUBLIC_THUMBNAILS_BUCKET_ID || "thumbnails";

const client = new Client();

if (APPWRITE_ENDPOINT) {
  client.setEndpoint(APPWRITE_ENDPOINT);
}

if (APPWRITE_PROJECT_ID) {
  client.setProject(APPWRITE_PROJECT_ID);
}

if (client.setPlatform && APPWRITE_PLATFORM) {
  client.setPlatform(APPWRITE_PLATFORM);
}

export const ADMIN_TEAM_ID =
  process.env.EXPO_PUBLIC_ADMIN_TEAM_ID || "694453210038d44b8541";

const account = new Account(client);
const databases = new Databases(client);
const teams = new Teams(client);
const storage = new Storage(client);
const functions = new Functions(client);

export { client, account, databases, teams, storage, functions, ID };
