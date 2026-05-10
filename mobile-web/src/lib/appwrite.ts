import { Account, Client, Databases, Functions, ID, Query, Storage, Teams } from "appwrite";
import { resolvePublicEnvConfig } from "@/lib/publicEnv";

const envConfig = resolvePublicEnvConfig({
  NEXT_PUBLIC_APPWRITE_ENDPOINT: process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT,
  NEXT_PUBLIC_APPWRITE_PROJECT_ID: process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID,
  NEXT_PUBLIC_DATABASE_ID: process.env.NEXT_PUBLIC_DATABASE_ID,
  NEXT_PUBLIC_APPWRITE_DATABASE_ID: process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID,
  NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID: process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID,
  NEXT_PUBLIC_PROFILES_COLLECTION_ID: process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID,
  NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID: process.env.NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID,
  NEXT_PUBLIC_POSTS_COLLECTION_ID: process.env.NEXT_PUBLIC_POSTS_COLLECTION_ID,
  NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID:
    process.env.NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID,
  NEXT_PUBLIC_MESSAGES_COLLECTION_ID: process.env.NEXT_PUBLIC_MESSAGES_COLLECTION_ID,
  NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID: process.env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID,
  NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID: process.env.NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID,
  NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID:
    process.env.NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID,
  NEXT_PUBLIC_REPORTS_COLLECTION_ID: process.env.NEXT_PUBLIC_REPORTS_COLLECTION_ID,
  NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID:
    process.env.NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID,
  NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID: process.env.NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID,
  NEXT_PUBLIC_STORAGE_BUCKET_ID: process.env.NEXT_PUBLIC_STORAGE_BUCKET_ID,
  NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID: process.env.NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID,
  NEXT_PUBLIC_THUMBNAILS_BUCKET_ID: process.env.NEXT_PUBLIC_THUMBNAILS_BUCKET_ID,
});

const APPWRITE_ENDPOINT = envConfig.appwriteEndpoint;
const APPWRITE_PROJECT_ID = envConfig.appwriteProjectId;
export const MISSING_REQUIRED_PUBLIC_ENV_KEYS = envConfig.missingRequiredKeys;

if (MISSING_REQUIRED_PUBLIC_ENV_KEYS.length > 0) {
  console.warn(
    `[mobile-web] Missing ${MISSING_REQUIRED_PUBLIC_ENV_KEYS.join(", ")}.`
  );
}

export const DATABASE_ID = envConfig.databaseId;
export const COMMUNITIES_COLLECTION_ID = envConfig.communitiesCollectionId;
export const PROFILES_COLLECTION_ID = envConfig.profilesCollectionId;
export const MEMBERSHIPS_COLLECTION_ID = envConfig.membershipsCollectionId;
export const POSTS_COLLECTION_ID = envConfig.postsCollectionId;
export const POST_EXTERNAL_SHARES_COLLECTION_ID = envConfig.postExternalSharesCollectionId;
export const MESSAGES_COLLECTION_ID = envConfig.messagesCollectionId;
export const SHUFFLE_GROUPS_COLLECTION_ID = envConfig.shuffleGroupsCollectionId;
export const FRIENDSHIPS_COLLECTION_ID = envConfig.friendshipsCollectionId;
export const ONBOARDING_FLOWS_COLLECTION_ID = envConfig.onboardingFlowsCollectionId;
export const REPORTS_COLLECTION_ID = envConfig.reportsCollectionId;
export const MUSIC_METADATA_COLLECTION_ID = envConfig.musicMetadataCollectionId;

export const FEED_BUCKET_ID = envConfig.feedBucketId;
export const CHAT_BUCKET_ID = envConfig.chatBucketId;
export const THUMBNAILS_BUCKET_ID = envConfig.thumbnailsBucketId;
export const ADMIN_TEAM_ID =
  process.env.NEXT_PUBLIC_ADMIN_TEAM_ID?.trim() || "694453210038d44b8541";
export const SUBMIT_REPORT_FUNCTION_ID =
  process.env.NEXT_PUBLIC_SUBMIT_REPORT_FUNCTION_ID?.trim() || "submit_report";
export const COMPLETE_SIGNUP_FUNCTION_ID =
  process.env.NEXT_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID?.trim() || "complete_signup";

const client = new Client();
if (APPWRITE_ENDPOINT) {
  client.setEndpoint(APPWRITE_ENDPOINT);
}
if (APPWRITE_PROJECT_ID) {
  client.setProject(APPWRITE_PROJECT_ID);
}

export const account = new Account(client);
export const databases = new Databases(client);
export const functions = new Functions(client);
export const teams = new Teams(client);
export const storage = new Storage(client);
export { client, ID, Query };
