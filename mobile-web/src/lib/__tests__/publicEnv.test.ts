import { resolvePublicEnvConfig } from "@/lib/publicEnv";

describe("resolvePublicEnvConfig", () => {
  it("reads values from NEXT_PUBLIC keys and trims whitespace", () => {
    const config = resolvePublicEnvConfig({
      NEXT_PUBLIC_APPWRITE_ENDPOINT: " https://fra.cloud.appwrite.io/v1 ",
      NEXT_PUBLIC_APPWRITE_PROJECT_ID: " 6946004d003785727a5c ",
      NEXT_PUBLIC_DATABASE_ID: " db_primary ",
      NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID: "communities",
      NEXT_PUBLIC_PROFILES_COLLECTION_ID: "profiles",
      NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID: "memberships",
      NEXT_PUBLIC_POSTS_COLLECTION_ID: "posts",
      NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID: "post_external_shares",
      NEXT_PUBLIC_MESSAGES_COLLECTION_ID: "messages",
      NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID: "shuffle_groups",
      NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID: "friendships",
      NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID: "onboarding_flows",
      NEXT_PUBLIC_REPORTS_COLLECTION_ID: "reports",
      NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID: "music_metadata",
      NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID: "feed_bucket",
      NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID: "chat_bucket",
      NEXT_PUBLIC_THUMBNAILS_BUCKET_ID: "thumbnails",
    });

    expect(config.appwriteEndpoint).toBe("https://fra.cloud.appwrite.io/v1");
    expect(config.appwriteProjectId).toBe("6946004d003785727a5c");
    expect(config.databaseId).toBe("db_primary");
    expect(config.postExternalSharesCollectionId).toBe("post_external_shares");
    expect(config.musicMetadataCollectionId).toBe("music_metadata");
    expect(config.feedBucketId).toBe("feed_bucket");
    expect(config.missingRequiredKeys).toEqual([]);
  });

  it("falls back to alternate keys for database and feed bucket", () => {
    const config = resolvePublicEnvConfig({
      NEXT_PUBLIC_APPWRITE_ENDPOINT: "https://fra.cloud.appwrite.io/v1",
      NEXT_PUBLIC_APPWRITE_PROJECT_ID: "project_1",
      NEXT_PUBLIC_APPWRITE_DATABASE_ID: "db_alt",
      NEXT_PUBLIC_STORAGE_BUCKET_ID: "feed_from_storage",
    });

    expect(config.databaseId).toBe("db_alt");
    expect(config.feedBucketId).toBe("feed_from_storage");
    expect(config.postExternalSharesCollectionId).toBe("post_external_shares");
    expect(config.musicMetadataCollectionId).toBe("music_metadata");
  });

  it("reports missing required endpoint and project id", () => {
    const config = resolvePublicEnvConfig({});
    expect(config.missingRequiredKeys).toEqual([
      "NEXT_PUBLIC_APPWRITE_ENDPOINT",
      "NEXT_PUBLIC_APPWRITE_PROJECT_ID",
    ]);
  });
});
