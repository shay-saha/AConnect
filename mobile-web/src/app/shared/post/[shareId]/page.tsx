"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import PostCard, { type FeedPost } from "@/components/feed/PostCard";
import { type FileMetaById } from "@/components/feed/postMediaClassifier";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import { databases, Query, storage } from "@/lib/appwrite";
import {
  DATABASE_ID,
  FEED_BUCKET_ID,
  POST_EXTERNAL_SHARES_COLLECTION_ID,
  POSTS_COLLECTION_ID,
} from "@/lib/collections";

type ExternalShareDoc = {
  $id: string;
  postId?: string;
  communityId?: string;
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

function SharedPostContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const { user, membership, loading } = useAuth();
  const [post, setPost] = useState<FeedPost | null>(null);
  const [fileMetaById, setFileMetaById] = useState<FileMetaById>({});
  const [resolving, setResolving] = useState(true);
  const [error, setError] = useState("");

  const shareId = useMemo(() => {
    const raw = params?.shareId;
    if (Array.isArray(raw)) return String(raw[0] || "").trim();
    return typeof raw === "string" ? raw.trim() : "";
  }, [params]);

  const redirectPath = useMemo(() => {
    if (!shareId) return "/shared/post";
    const queryString = searchParams?.toString();
    return queryString ? `/shared/post/${shareId}?${queryString}` : `/shared/post/${shareId}`;
  }, [searchParams, shareId]);

  useEffect(() => {
    if (!shareId) {
      setResolving(false);
      setError("Invalid share link.");
      return;
    }

    if (loading) {
      setResolving(true);
      return;
    }

    if (!user) {
      router.replace(`/login?redirect=${encodeURIComponent(redirectPath)}`);
      return;
    }

    if (!membership?.communityId) {
      router.replace("/join");
      return;
    }

    let cancelled = false;

    const resolveShare = async () => {
      setResolving(true);
      setError("");
      try {
        const shareDoc = (await databases.getDocument(
          DATABASE_ID,
          POST_EXTERNAL_SHARES_COLLECTION_ID,
          shareId
        )) as unknown as ExternalShareDoc;

        if (cancelled) return;

        const postId = String(shareDoc.postId || "").trim();
        const communityId = String(shareDoc.communityId || "").trim();

        if (!postId || !communityId) {
          setError("This share link is unavailable.");
          setResolving(false);
          return;
        }

        if (communityId !== membership.communityId) {
          setError("This post belongs to a different community.");
          setResolving(false);
          return;
        }

        const postDoc = (await databases.getDocument(
          DATABASE_ID,
          POSTS_COLLECTION_ID,
          postId
        )) as unknown as FeedPost;

        if (cancelled) return;

        if (postDoc.communityId !== membership.communityId) {
          setError("This post belongs to a different community.");
          setResolving(false);
          return;
        }

        setPost(postDoc);

        const mediaIds = (postDoc.mediaUrls || []).filter(
          (value) => !String(value).startsWith("http")
        );
        if (mediaIds.length > 0) {
          const meta = await fetchFileMetaByIds(mediaIds);
          if (cancelled) return;
          setFileMetaById(meta);
        } else {
          setFileMetaById({});
        }

        setResolving(false);
      } catch {
        if (cancelled) return;
        setError("This share link is unavailable.");
        setResolving(false);
      }
    };

    void resolveShare();

    return () => {
      cancelled = true;
    };
  }, [loading, membership?.communityId, redirectPath, router, shareId, user]);

  return (
    <main
      className="page"
      style={{
        alignItems: "stretch",
        justifyContent: "flex-start",
        minHeight: "100dvh",
        padding: "12px 10px 20px",
      }}
    >
      <section
        style={{
          width: "min(900px, 100%)",
          margin: "0 auto",
          display: "grid",
          gap: 10,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <Link href="/feed" style={backButtonStyle}>
            <span aria-hidden>←</span>
            <span>Back to all posts</span>
          </Link>
          <span style={{ color: "#94a3b8", fontSize: 12 }}>Shared Post</span>
        </div>

        {resolving ? (
          <section className="card">
            <p>Loading shared post...</p>
          </section>
        ) : null}

        {!resolving && error ? (
          <section className="card">
            <p style={errorNoticeStyle}>{error}</p>
            <p style={{ marginTop: 12 }}>
              <Link href="/feed" style={{ color: "#5eb3f8" }}>
                Go to Feed
              </Link>
            </p>
          </section>
        ) : null}

        {!resolving && !error && post ? (
          <div>
            <PostCard post={post} fileMetaById={fileMetaById} />
          </div>
        ) : null}
      </section>
    </main>
  );
}

function SharedPostPageFallback() {
  return (
    <main className="page">
      <section className="card">
        <p>Loading shared post...</p>
      </section>
    </main>
  );
}

export default function SharedPostPage() {
  return (
    <AuthProvider>
      <Suspense fallback={<SharedPostPageFallback />}>
        <SharedPostContent />
      </Suspense>
    </AuthProvider>
  );
}

const backButtonStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  textDecoration: "none",
  borderRadius: 999,
  padding: "7px 11px",
  color: "#5eb3f8",
  border: "1px solid rgba(94,179,248,0.35)",
  background: "rgba(1,41,77,0.45)",
  fontSize: 12,
};

const errorNoticeStyle: React.CSSProperties = {
  margin: 0,
  color: "#fecaca",
  background: "rgba(239,68,68,0.1)",
  border: "1px solid rgba(239,68,68,0.35)",
  borderRadius: 10,
  padding: "8px 10px",
};
