type RawPublicEnv = {
  NEXT_PUBLIC_APPWRITE_ENDPOINT?: string;
  NEXT_PUBLIC_APPWRITE_PROJECT_ID?: string;
  NEXT_PUBLIC_DATABASE_ID?: string;
  NEXT_PUBLIC_APPWRITE_DATABASE_ID?: string;
  NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID?: string;
  NEXT_PUBLIC_PROFILES_COLLECTION_ID?: string;
  NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID?: string;
  NEXT_PUBLIC_POSTS_COLLECTION_ID?: string;
  NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID?: string;
  NEXT_PUBLIC_MESSAGES_COLLECTION_ID?: string;
  NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID?: string;
  NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID?: string;
  NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID?: string;
  NEXT_PUBLIC_REPORTS_COLLECTION_ID?: string;
  NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID?: string;
  NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID?: string;
  NEXT_PUBLIC_STORAGE_BUCKET_ID?: string;
  NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID?: string;
  NEXT_PUBLIC_THUMBNAILS_BUCKET_ID?: string;
};

const normalize = (value?: string): string => (typeof value === "string" ? value.trim() : "");

export type PublicEnvConfig = {
  appwriteEndpoint: string;
  appwriteProjectId: string;
  databaseId: string;
  communitiesCollectionId: string;
  profilesCollectionId: string;
  membershipsCollectionId: string;
  postsCollectionId: string;
  postExternalSharesCollectionId: string;
  messagesCollectionId: string;
  shuffleGroupsCollectionId: string;
  friendshipsCollectionId: string;
  onboardingFlowsCollectionId: string;
  reportsCollectionId: string;
  musicMetadataCollectionId: string;
  feedBucketId: string;
  chatBucketId: string;
  thumbnailsBucketId: string;
  missingRequiredKeys: string[];
};

export const resolvePublicEnvConfig = (env: RawPublicEnv): PublicEnvConfig => {
  const config: PublicEnvConfig = {
    appwriteEndpoint: normalize(env.NEXT_PUBLIC_APPWRITE_ENDPOINT),
    appwriteProjectId: normalize(env.NEXT_PUBLIC_APPWRITE_PROJECT_ID),
    databaseId:
      normalize(env.NEXT_PUBLIC_DATABASE_ID) ||
      normalize(env.NEXT_PUBLIC_APPWRITE_DATABASE_ID),
    communitiesCollectionId: normalize(env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID),
    profilesCollectionId: normalize(env.NEXT_PUBLIC_PROFILES_COLLECTION_ID),
    membershipsCollectionId: normalize(env.NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID),
    postsCollectionId: normalize(env.NEXT_PUBLIC_POSTS_COLLECTION_ID),
    postExternalSharesCollectionId:
      normalize(env.NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID) ||
      "post_external_shares",
    messagesCollectionId: normalize(env.NEXT_PUBLIC_MESSAGES_COLLECTION_ID),
    shuffleGroupsCollectionId: normalize(env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID),
    friendshipsCollectionId: normalize(env.NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID),
    onboardingFlowsCollectionId: normalize(env.NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID),
    reportsCollectionId: normalize(env.NEXT_PUBLIC_REPORTS_COLLECTION_ID),
    musicMetadataCollectionId:
      normalize(env.NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID) || "music_metadata",
    feedBucketId:
      normalize(env.NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID) ||
      normalize(env.NEXT_PUBLIC_STORAGE_BUCKET_ID),
    chatBucketId: normalize(env.NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID),
    thumbnailsBucketId: normalize(env.NEXT_PUBLIC_THUMBNAILS_BUCKET_ID),
    missingRequiredKeys: [],
  };

  if (!config.appwriteEndpoint) {
    config.missingRequiredKeys.push("NEXT_PUBLIC_APPWRITE_ENDPOINT");
  }
  if (!config.appwriteProjectId) {
    config.missingRequiredKeys.push("NEXT_PUBLIC_APPWRITE_PROJECT_ID");
  }

  return config;
};
