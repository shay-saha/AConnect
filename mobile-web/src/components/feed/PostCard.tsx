"use client";

import { useMemo, useState } from "react";
import MediaGrid from "@/components/feed/MediaGrid";
import { classifyPostMedia, type FileMetaById } from "@/components/feed/postMediaClassifier";

const CONTENT_CHAR_LIMIT = 280;

export type FeedPost = {
  $id: string;
  $createdAt: string;
  communityId: string;
  authorId: string;
  type: string;
  title: string;
  content: string;
  mediaUrls?: string[];
};

type PostCardProps = {
  post: FeedPost;
  fileMetaById: FileMetaById;
};

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function PostCard({ post, fileMetaById }: PostCardProps) {
  const [expanded, setExpanded] = useState(false);
  const shouldTruncate = post.content && post.content.length > CONTENT_CHAR_LIMIT;
  const displayContent =
    shouldTruncate && !expanded
      ? `${post.content.slice(0, CONTENT_CHAR_LIMIT)}...`
      : post.content;

  const mediaSummary = useMemo(
    () => classifyPostMedia(post.mediaUrls || [], fileMetaById),
    [post.mediaUrls, fileMetaById]
  );
  const mediaCount =
    mediaSummary.audioFiles.length +
    mediaSummary.imageFiles.length +
    mediaSummary.videoFiles.length +
    mediaSummary.otherFiles.length;

  return (
    <article
      style={{
        background: "#050C19",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: 12,
        padding: 10,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 6,
          gap: 8,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <span
            style={{
              background: "#01294D",
              color: "#5eb3f8",
              borderRadius: 999,
              fontSize: 11,
              padding: "3px 9px",
              border: "1px solid rgba(94,179,248,0.35)",
            }}
          >
            {post.type}
          </span>
          <span style={{ color: "#94a3b8", fontSize: 11 }}>
            {formatDate(post.$createdAt)}
          </span>
        </div>
        {mediaCount > 0 ? (
          <span style={{ color: "#94a3b8", fontSize: 11 }}>{mediaCount} media</span>
        ) : null}
      </header>

      <h3 style={{ margin: "0 0 6px 0", color: "white", fontSize: 14 }}>{post.title}</h3>
      <p style={{ margin: 0, color: "#cbd5e1", lineHeight: 1.35, fontSize: 12 }}>{displayContent}</p>

      {shouldTruncate ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          style={{
            marginTop: 6,
            border: "none",
            background: "transparent",
            color: "#5eb3f8",
            cursor: "pointer",
            padding: 0,
            fontSize: 12,
          }}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      ) : null}

      {post.mediaUrls && post.mediaUrls.length > 0 ? (
        <MediaGrid mediaUrls={post.mediaUrls} fileMetaById={fileMetaById} />
      ) : null}
    </article>
  );
}
