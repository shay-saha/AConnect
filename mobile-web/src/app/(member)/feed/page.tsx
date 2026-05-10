"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import PostCard, { type FeedPost } from "@/components/feed/PostCard";
import ProfileHeader from "@/components/profile/ProfileHeader";
import { useAuth } from "@/lib/auth/AuthContext";
import { databases, Query, storage } from "@/lib/appwrite";
import {
  COMMUNITIES_COLLECTION_ID,
  DATABASE_ID,
  FEED_BUCKET_ID,
  POSTS_COLLECTION_ID,
} from "@/lib/collections";
import {
  canLoadMorePosts,
  deriveHasMore,
  mergePaginatedPosts,
  POSTS_PER_PAGE,
} from "@/components/feed/postPaginationState";
import type { FileMetaById } from "@/components/feed/postMediaClassifier";

type Community = {
  $id: string;
  name: string;
  inviteCode: string;
  adminUserId: string;
};

const META_BATCH_SIZE = 100;

const chunk = <T,>(arr: T[], size: number): T[][] => {
  const output: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    output.push(arr.slice(i, i + size));
  }
  return output;
};

const fetchFileMetaByIds = async (ids: string[]): Promise<FileMetaById> => {
  if (!ids.length || !FEED_BUCKET_ID) return {};

  const uniqueIds = Array.from(new Set(ids));
  const batches = chunk(uniqueIds, META_BATCH_SIZE);
  const fileGroups = await Promise.all(
    batches.map(async (batch) => {
      const response = await storage.listFiles(FEED_BUCKET_ID, [
        Query.equal("$id", batch),
        Query.limit(batch.length),
      ]);
      return response.files as Array<{ $id: string; mimeType?: string; name?: string }>;
    })
  );

  const meta: FileMetaById = {};
  for (const file of fileGroups.flat()) {
    meta[file.$id] = {
      mimeType: file.mimeType,
      name: file.name,
    };
  }
  return meta;
};

function FeedPageContent() {
  const { membership } = useAuth();
  const searchParams = useSearchParams();
  const [community, setCommunity] = useState<Community | null>(null);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [fileMetaById, setFileMetaById] = useState<FileMetaById>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shareFocusError, setShareFocusError] = useState<string | null>(null);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const focusHandledRef = useRef<string | null>(null);

  const hasMembership = Boolean(membership?.communityId);
  const focusPostId = useMemo(
    () => String(searchParams.get("focusPostId") || "").trim(),
    [searchParams]
  );

  const hydrateMetadata = useCallback(async (targetPosts: FeedPost[]) => {
    const mediaIds = targetPosts
      .flatMap((post) => post.mediaUrls || [])
      .filter((value) => !String(value).startsWith("http"));
    if (mediaIds.length === 0) return;

    const meta = await fetchFileMetaByIds(mediaIds);
    setFileMetaById((prev) => ({ ...prev, ...meta }));
  }, []);

  const fetchCommunityAndPosts = useCallback(async () => {
    if (!membership?.communityId) {
      setLoading(false);
      return;
    }

    setError(null);
    try {
      const communityDoc = (await databases.getDocument(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        membership.communityId
      )) as unknown as Community;
      setCommunity(communityDoc);

      const response = await databases.listDocuments(
        DATABASE_ID,
        POSTS_COLLECTION_ID,
        [
          Query.equal("communityId", membership.communityId),
          Query.orderDesc("$createdAt"),
          Query.limit(POSTS_PER_PAGE),
        ]
      );

      const nextPosts = response.documents as unknown as FeedPost[];
      setPosts(nextPosts);
      setHasMore(deriveHasMore(nextPosts.length));
      await hydrateMetadata(nextPosts);
    } catch (fetchError) {
      const message =
        (fetchError as { message?: string })?.message || "Failed to load feed.";
      setError(message);
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, [membership?.communityId, hydrateMetadata]);

  useEffect(() => {
    void fetchCommunityAndPosts();
  }, [fetchCommunityAndPosts]);

  useEffect(() => {
    focusHandledRef.current = null;
    setHighlightedPostId(null);
    setShareFocusError(null);
  }, [focusPostId, membership?.communityId]);

  const ensureFocusedPostAvailable = useCallback(async () => {
    if (!focusPostId || !membership?.communityId || loading) return;
    if (posts.some((post) => post.$id === focusPostId)) return;

    try {
      const focusedPost = (await databases.getDocument(
        DATABASE_ID,
        POSTS_COLLECTION_ID,
        focusPostId
      )) as unknown as FeedPost;

      if (focusedPost.communityId !== membership.communityId) {
        setShareFocusError("Shared post is not in your community feed.");
        focusHandledRef.current = focusPostId;
        return;
      }

      setPosts((prev) => [focusedPost, ...prev.filter((post) => post.$id !== focusedPost.$id)]);
      await hydrateMetadata([focusedPost]);
    } catch {
      setShareFocusError("Shared post is unavailable.");
      focusHandledRef.current = focusPostId;
    }
  }, [focusPostId, hydrateMetadata, loading, membership?.communityId, posts]);

  useEffect(() => {
    void ensureFocusedPostAvailable();
  }, [ensureFocusedPostAvailable]);

  useEffect(() => {
    if (!focusPostId || posts.length === 0) return;
    if (focusHandledRef.current === focusPostId) return;
    const targetIndex = posts.findIndex((post) => post.$id === focusPostId);
    if (targetIndex < 0) return;

    // Deterministic deep-link behavior: bring target post to top, then scroll to top.
    if (targetIndex > 0) {
      setPosts((prev) => {
        const hitIndex = prev.findIndex((post) => post.$id === focusPostId);
        if (hitIndex <= 0) return prev;
        const hit = prev[hitIndex];
        return [hit, ...prev.slice(0, hitIndex), ...prev.slice(hitIndex + 1)];
      });
      return;
    }

    const container = feedScrollRef.current;
    if (container) {
      container.scrollTo({ top: 0, behavior: "smooth" });
    }
    setHighlightedPostId(focusPostId);
    focusHandledRef.current = focusPostId;
  }, [focusPostId, posts]);

  useEffect(() => {
    if (!highlightedPostId) return;
    const timer = window.setTimeout(() => setHighlightedPostId(null), 5000);
    return () => window.clearTimeout(timer);
  }, [highlightedPostId]);

  const loadMorePosts = async () => {
    if (
      !canLoadMorePosts({
        loadingMore,
        hasMore,
        postsCount: posts.length,
        hasMembership,
      })
    ) {
      return;
    }
    if (!membership?.communityId) return;

    setLoadingMore(true);
    try {
      const lastPost = posts[posts.length - 1];
      const response = await databases.listDocuments(
        DATABASE_ID,
        POSTS_COLLECTION_ID,
        [
          Query.equal("communityId", membership.communityId),
          Query.orderDesc("$createdAt"),
          Query.limit(POSTS_PER_PAGE),
          Query.cursorAfter(lastPost.$id),
        ]
      );

      const incoming = response.documents as unknown as FeedPost[];
      setPosts((prev) => mergePaginatedPosts(prev, incoming));
      setHasMore(deriveHasMore(incoming.length));
      await hydrateMetadata(incoming);
    } catch (fetchError) {
      const message =
        (fetchError as { message?: string })?.message || "Failed to load more posts.";
      setError(message);
    } finally {
      setLoadingMore(false);
    }
  };

  const subtitle = useMemo(() => {
    if (!community) return "Community";
    return `${community.name} • Code: ${community.inviteCode}`;
  }, [community]);

  return (
    <main
      className="page"
      style={{
        alignItems: "stretch",
        minHeight: "calc(100dvh - 74px - env(safe-area-inset-bottom))",
        height: "calc(100dvh - 74px - env(safe-area-inset-bottom))",
        padding: "8px 10px 0",
        overflow: "hidden",
      }}
    >
      <section
        style={{
          width: "min(900px, 100%)",
          margin: "0 auto",
          minHeight: 0,
          height: "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 8,
            paddingBottom: 8,
            borderBottom: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: 16, lineHeight: 1.2 }}>Feed</h1>
            <p style={{ margin: "3px 0 0 0", color: "#94a3b8", fontSize: 12 }}>{subtitle}</p>
          </div>
          <ProfileHeader />
        </header>

        {community?.adminUserId ? (
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <Link
              href={`/profile?userId=${community.adminUserId}&from=feed`}
              style={adminLinkButton}
            >
              View Community Admin
            </Link>
          </div>
        ) : null}

        {error ? (
          <p style={errorNoticeStyle}>{error}</p>
        ) : null}
        {shareFocusError ? (
          <p style={errorNoticeStyle}>{shareFocusError}</p>
        ) : null}

        {loading ? (
          <p style={{ color: "#94a3b8" }}>Loading feed...</p>
        ) : posts.length === 0 ? (
          <p style={{ color: "#94a3b8" }}>No posts yet. Check back later.</p>
        ) : (
          <div
            ref={feedScrollRef}
            style={{
              display: "grid",
              gap: 8,
              overflowY: "auto",
              overflowAnchor: "none",
              paddingBottom: 8,
              flex: 1,
              minHeight: 0,
            }}
          >
            {posts.map((post) => (
              <div
                key={post.$id}
                id={`feed-post-${post.$id}`}
                style={highlightedPostId === post.$id ? highlightedPostWrapperStyle : undefined}
              >
                <PostCard post={post} fileMetaById={fileMetaById} />
              </div>
            ))}
          </div>
        )}

        {posts.length > 0 && (loadingMore || hasMore) ? (
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              onClick={() => void loadMorePosts()}
              disabled={loadingMore || !hasMore}
              style={{
                ...primaryButton,
                background: "#01294D",
                cursor: hasMore ? "pointer" : "not-allowed",
              }}
            >
              {loadingMore ? "Loading..." : "Load More"}
            </button>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function FeedPageFallback() {
  return (
    <main className="page">
      <section className="card">
        <p>Loading feed...</p>
      </section>
    </main>
  );
}

export default function FeedPage() {
  return (
    <Suspense fallback={<FeedPageFallback />}>
      <FeedPageContent />
    </Suspense>
  );
}

const primaryButton: React.CSSProperties = {
  border: "none",
  borderRadius: 8,
  padding: "8px 10px",
  color: "white",
  background: "#0ea5e9",
  cursor: "pointer",
  fontSize: 12,
};

const adminLinkButton: React.CSSProperties = {
  textDecoration: "none",
  borderRadius: 999,
  padding: "7px 11px",
  color: "#5eb3f8",
  border: "1px solid rgba(94,179,248,0.35)",
  background: "rgba(1,41,77,0.45)",
  fontSize: 12,
};

const errorNoticeStyle: React.CSSProperties = {
  margin: "0 0 12px 0",
  color: "#fecaca",
  background: "rgba(239,68,68,0.1)",
  border: "1px solid rgba(239,68,68,0.35)",
  borderRadius: 10,
  padding: "8px 10px",
};

const highlightedPostWrapperStyle: React.CSSProperties = {
  borderRadius: 12,
  border: "2px solid rgba(94,179,248,0.95)",
  background: "rgba(94,179,248,0.14)",
  boxShadow: "0 0 0 1px rgba(94,179,248,0.4), 0 0 24px rgba(94,179,248,0.28)",
  padding: 2,
};
