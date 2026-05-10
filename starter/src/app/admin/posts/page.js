"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { account, databases, functions, storage } from "@/lib/appwrite";
import { Query } from "appwrite";
import MediaGrid from "@/components/MediaGrid";
import { notify } from "@/lib/notify";
import { buildCommentTree, getPostInteractionSummary } from "@/lib/postInteractions.mjs";
import { cleanupPostArtifacts } from "@/lib/postCleanup.mjs";
import { cleanupPollArtifacts } from "@/lib/pollCleanup.mjs";
import { FiHeart, FiShare2, FiMessageCircle } from "react-icons/fi";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const POSTS_COLLECTION_ID = process.env.NEXT_PUBLIC_POSTS_COLLECTION_ID || "posts";
const POLLS_COLLECTION_ID = process.env.NEXT_PUBLIC_POLLS_COLLECTION_ID || "polls";
const POLL_VOTES_COLLECTION_ID =
  process.env.NEXT_PUBLIC_POLL_VOTES_COLLECTION_ID ||
  process.env.NEXT_PUBLIC_VOTES_COLLECTION_ID ||
  "poll_votes";
const POST_COMMENTS_COLLECTION_ID = process.env.NEXT_PUBLIC_POST_COMMENTS_COLLECTION_ID || "post_comments";
const STORAGE_BUCKET_ID = process.env.NEXT_PUBLIC_STORAGE_BUCKET_ID || "media";

const CONTENT_CHAR_LIMIT = 280;
const POLL_OPTION_PREVIEW_CHAR_LIMIT = 96;
const POLL_VISIBILITY_LABELS = {
  after_close: "After Close",
  after_vote: "After Vote",
  always: "Always Visible",
};

/**
 * Convert a stored poll visibility value into an admin-facing label.
 */
function getPollVisibilityLabel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return POLL_VISIBILITY_LABELS[normalized] || POLL_VISIBILITY_LABELS.after_vote;
}

/**
 * Format a poll close timestamp into a readable date-time string.
 */
function formatPollEndDateTime(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const time = new Date(normalized).getTime();
  if (!Number.isFinite(time)) return null;
  return new Date(time).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * Split an array into fixed-size batches for Appwrite queries.
 */
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

/**
 * Render a post card with media, poll analytics, and nested comments.
 */
function PostCard({
  post,
  pollData,
  comments,
  commentsOpen,
  commentsLoading,
  onDelete,
  onToggleComments,
}) {
  const [expanded, setExpanded] = useState(false);
  const [expandedPollOptions, setExpandedPollOptions] = useState({});

  const shouldTruncate = post.content && post.content.length > CONTENT_CHAR_LIMIT;
  const displayContent = shouldTruncate && !expanded
    ? post.content.slice(0, CONTENT_CHAR_LIMIT) + "..."
    : post.content;

  const summary = getPostInteractionSummary(post);
  const commentTree = useMemo(() => buildCommentTree(comments || []), [comments]);
  const pollOptions = Array.isArray(pollData?.options) ? pollData.options : [];
  const pollVoteCounts = Array.isArray(pollData?.voteCounts) ? pollData.voteCounts : [];
  const pollTotalVotes = typeof pollData?.totalVotes === "number"
    ? Math.max(0, Math.floor(pollData.totalVotes))
    : pollVoteCounts.reduce((sum, value) => sum + (Number.isFinite(value) ? Number(value) : 0), 0);
  const pollVisibilityLabel = getPollVisibilityLabel(pollData?.resultsVisibility);
  const pollEndDateTime = formatPollEndDateTime(pollData?.closesAt);

  const getTypeColor = (type) => {
    switch (type?.toLowerCase()) {
      case "article":
        return "bg-violet-500/10 text-violet-400 border-violet-500/20";
      case "video":
        return "bg-blue-500/10 text-blue-400 border-blue-500/20";
      case "poll":
        return "bg-red-500/10 text-red-300 border-red-500/20";
      default:
        return "bg-slate-500/10 text-slate-400 border-slate-500/20";
    }
  };

  const renderCommentNode = (comment, depth = 0) => {
    const depthPadding = Math.min(depth, 4) * 18;
    return (
      <div key={comment.$id} style={{ marginLeft: depthPadding }} className="mb-2">
        <div className="bg-[#0a1628] border border-white/10 rounded-lg px-3 py-2">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs text-[#7ec4fa] font-medium">{comment.authorName || "Member"}</span>
            <span className="text-[11px] text-slate-500">
              {new Date(comment.$createdAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </span>
          </div>
          <p className="text-sm text-slate-200 whitespace-pre-wrap">{comment.content}</p>
        </div>
        {Array.isArray(comment.replies) && comment.replies.length > 0
          ? comment.replies.map((child) => renderCommentNode(child, depth + 1))
          : null}
      </div>
    );
  };

  return (
    <div className="bg-[#0f1d32] border border-white/5 rounded-xl p-5 hover:border-white/10 transition-colors relative group">
      {onDelete && (
        <button
          onClick={() => onDelete(post)}
          className="absolute top-4 right-4 p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg opacity-0 group-hover:opacity-100 transition-all z-10"
          title="Delete Post"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      )}

      <div className="flex items-center gap-3 mb-4">
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full uppercase tracking-wider border ${getTypeColor(post.type)}`}>
          {post.type}
        </span>
        <span className="text-xs text-slate-500">
          {new Date(post.$createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })}
        </span>
      </div>

      <h3 className="text-white font-semibold text-lg mb-2">{post.title}</h3>

      <div className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">
        {displayContent}
        {shouldTruncate && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="ml-1 text-[#5eb3f8] hover:text-[#7ec4fa] font-medium transition-colors"
          >
            {expanded ? "Show less" : "Show more"}
          </button>
        )}
      </div>

      {post.mediaUrls && post.mediaUrls.length > 0 && (
        <div className="mt-4">
          <MediaGrid mediaUrls={post.mediaUrls} />
        </div>
      )}

      {post.type === "Poll" && pollData && (
        <div className="mt-4 p-3 bg-[#0b1627] border border-white/10 rounded-xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs text-slate-400 uppercase tracking-wider">Poll Analytics</span>
            <span className="text-xs text-slate-300 font-semibold">
              {pollTotalVotes} vote{pollTotalVotes === 1 ? "" : "s"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="text-[11px] text-slate-300 px-2.5 py-1 rounded-full bg-slate-500/10 border border-slate-500/20">
              Visibility: {pollVisibilityLabel}
            </span>
            {pollEndDateTime && (
              <span className="text-[11px] text-slate-300 px-2.5 py-1 rounded-full bg-slate-500/10 border border-slate-500/20">
                Ends: {pollEndDateTime}
              </span>
            )}
          </div>
          <div className="space-y-2">
            {pollOptions.map((option, index) => {
              const count = Number.isFinite(pollVoteCounts[index]) ? Math.max(0, Math.floor(pollVoteCounts[index])) : 0;
              const pct = pollTotalVotes > 0 ? Math.round((count / pollTotalVotes) * 100) : 0;
              const normalizedOption = String(option || "");
              const optionKey = `${post.$id}_poll_option_${index}`;
              const isLongOption = normalizedOption.length > POLL_OPTION_PREVIEW_CHAR_LIMIT;
              const isExpandedOption = Boolean(expandedPollOptions[optionKey]);
              const visibleOptionText = isLongOption && !isExpandedOption
                ? `${normalizedOption.slice(0, POLL_OPTION_PREVIEW_CHAR_LIMIT).trimEnd()}...`
                : normalizedOption;

              const toggleOption = () => {
                if (!isLongOption) return;
                setExpandedPollOptions((prev) => ({
                  ...prev,
                  [optionKey]: !prev[optionKey],
                }));
              };

              return (
                <div key={`${post.$id}_poll_option_${index}`} className="mb-4">
                  <div className="flex items-start justify-between text-xs mb-2 gap-2">
                    <div className="min-w-0 flex-1">
                      {isLongOption ? (
                        <button
                          type="button"
                          onClick={toggleOption}
                          className="text-slate-200 text-left w-full wrap-break-word hover:text-white transition-colors"
                          title={isExpandedOption ? "Collapse option text" : "Expand option text"}
                        >
                          {visibleOptionText}
                        </button>
                      ) : (
                        <span className="text-slate-200 wrap-break-word">{visibleOptionText}</span>
                      )}
                      {isLongOption && (
                        <button
                          type="button"
                          onClick={toggleOption}
                          className="text-[11px] text-[#7ec4fa] hover:text-[#5eb3f8] mt-0.5"
                        >
                          {isExpandedOption ? "Show less" : "Show more"}
                        </button>
                      )}
                    </div>
                    <span className="text-slate-400 shrink-0">{count} ({pct}%)</span>
                  </div>
                  <div className="h-1.5 bg-slate-700/50 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-red-400/80"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-6 text-sm">
          <span className="flex items-center gap-1 text-slate-300">
            <FiHeart size={20} color="#FFFFFF" />
            <span className="text-white font-semibold">{summary.likeCount}</span>
          </span>
          <span className="flex items-center gap-1 text-slate-300">
            <FiMessageCircle size={20} color="#FFFFFF" />
            <span className="text-white font-semibold">{summary.commentCount}</span>
          </span>
          <span className="flex items-center gap-1 text-slate-300">
            <FiShare2 size={20} color="#FFFFFF" />
            <span className="text-white font-semibold">{summary.shareCount}</span>
          </span>
        </div>

        <button
          onClick={() => onToggleComments(post.$id)}
          className="text-[#5eb3f8] text-sm font-medium hover:text-[#7ec4fa] transition-colors"
        >
          {commentsOpen ? "Hide comments" : "View comments"}
        </button>
      </div>

      {commentsOpen && (
        <div className="mt-3 bg-[#0b1627] border border-white/10 rounded-xl p-3">
          {commentsLoading ? (
            <p className="text-slate-400 text-sm">Loading comments...</p>
          ) : commentTree.length === 0 ? (
            <p className="text-slate-500 text-sm">No comments yet.</p>
          ) : (
            <div className="max-h-80 overflow-y-auto pr-1 panel-scrollbar">
              {commentTree.map((comment) => renderCommentNode(comment))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Render the admin posts page and manage post loading, filtering,
 * comment expansion, poll analytics, and post deletion.
 */
export default function PostsPage() {
  const [posts, setPosts] = useState([]);
  const [pollsByPostId, setPollsByPostId] = useState({});
  const [loading, setLoading] = useState(true);
  const [community, setCommunity] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [filter, setFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const POSTS_PER_PAGE = 10;

  const [openCommentsByPostId, setOpenCommentsByPostId] = useState({});
  const [commentsByPostId, setCommentsByPostId] = useState({});
  const [commentsLoadingByPostId, setCommentsLoadingByPostId] = useState({});

  useEffect(() => {
    /**
     * Load the current admin and the community they manage.
     */
    async function init() {
      try {
        const user = await account.get();
        setCurrentUser(user);

        const response = await databases.listDocuments(
          DATABASE_ID,
          COMMUNITIES_COLLECTION_ID,
          [Query.equal("adminUserId", user.$id)]
        );

        if (response.documents.length > 0) {
          setCommunity(response.documents[0]);
        }
      } catch (err) {
        console.error("Failed to initialize:", err);
        notify.error("Failed to load data.");
      }
    }
    init();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim().toLowerCase());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [filter, debouncedSearch]);

  /**
   * Fetch poll analytics documents for the provided poll posts.
   */
  const fetchPollAnalyticsForPosts = useCallback(async (targetPosts, replace = false) => {
    const pollPostIds = targetPosts
      .filter((post) => String(post.type || "").toLowerCase() === "poll")
      .map((post) => post.$id);

    if (pollPostIds.length === 0) {
      if (replace) setPollsByPostId({});
      return;
    }

    const batches = chunk(Array.from(new Set(pollPostIds)), 100);
    const docs = [];
    for (const batch of batches) {
      const response = await databases.listDocuments(
        DATABASE_ID,
        POLLS_COLLECTION_ID,
        [
          Query.equal("$id", batch),
          Query.limit(batch.length),
        ]
      );
      docs.push(...response.documents);
    }

    setPollsByPostId((prev) => {
      const next = replace ? {} : { ...prev };

      for (const postId of pollPostIds) {
        delete next[postId];
      }

      for (const doc of docs) {
        next[doc.$id] = doc;
      }

      return next;
    });
  }, []);

  useEffect(() => {
    /**
     * Load the current page of posts for the selected filters and search term.
     */
    async function fetchPosts() {
      if (!community) return;

      setLoading(true);
      try {
        const queries = [
          Query.equal("communityId", community.$id),
          Query.orderDesc("$createdAt"),
          Query.limit(POSTS_PER_PAGE),
          Query.offset((page - 1) * POSTS_PER_PAGE),
        ];

        if (filter !== "all") {
          queries.push(Query.equal("type", filter));
        }

        const response = await databases.listDocuments(
          DATABASE_ID,
          POSTS_COLLECTION_ID,
          queries
        );

        let filteredPosts = response.documents;
        if (debouncedSearch) {
          filteredPosts = filteredPosts.filter((post) => {
            return (
              post.title?.toLowerCase().includes(debouncedSearch) ||
              post.content?.toLowerCase().includes(debouncedSearch)
            );
          });
        }

        if (page === 1) {
          setPosts(filteredPosts);
          await fetchPollAnalyticsForPosts(filteredPosts, true);
        } else {
          setPosts((prev) => [...prev, ...filteredPosts]);
          await fetchPollAnalyticsForPosts(filteredPosts, false);
        }

        setHasMore(response.documents.length === POSTS_PER_PAGE);
      } catch (err) {
        console.error("Failed to fetch posts:", err);
        notify.error("Failed to load posts.");
      } finally {
        setLoading(false);
      }
    }

    fetchPosts();
  }, [community, filter, page, debouncedSearch, fetchPollAnalyticsForPosts]);

  /**
   * Load comments for one post when its thread is opened.
   */
  const fetchCommentsForPost = async (postId) => {
    setCommentsLoadingByPostId((prev) => ({ ...prev, [postId]: true }));
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        POST_COMMENTS_COLLECTION_ID,
        [
          Query.equal("postId", postId),
          Query.orderAsc("$createdAt"),
          Query.limit(200),
        ]
      );

      setCommentsByPostId((prev) => ({
        ...prev,
        [postId]: response.documents,
      }));
    } catch (err) {
      console.error("Failed to fetch comments:", err);
      notify.error("Failed to load comments.");
    } finally {
      setCommentsLoadingByPostId((prev) => ({ ...prev, [postId]: false }));
    }
  };

  /**
   * Toggle one post's comment thread and lazy-load comments on first open.
   */
  const toggleComments = async (postId) => {
    const isOpen = Boolean(openCommentsByPostId[postId]);
    setOpenCommentsByPostId((prev) => ({ ...prev, [postId]: !isOpen }));

    if (!isOpen && !commentsByPostId[postId]) {
      await fetchCommentsForPost(postId);
    }
  };

  /**
   * Delete a post along with its media, interaction artifacts, and poll data.
   */
  const handleDeletePost = async (post) => {
    if (!confirm("Are you sure you want to delete this post? This action cannot be undone.")) {
      return;
    }

    const deletePromise = (async () => {
      if (post.mediaUrls && post.mediaUrls.length > 0) {
        await Promise.all(post.mediaUrls.map(async (item) => {
          try {
            if (!item.includes("/") && !item.includes("http")) {
              await storage.deleteFile(STORAGE_BUCKET_ID, item);
            } else {
              const match = item.match(/files\/([^\/]+)\//);
              if (match && match[1]) {
                await storage.deleteFile(STORAGE_BUCKET_ID, match[1]);
              }
            }
          } catch (err) {
            console.error("Failed to delete file:", item, err);
          }
        }));
      }

      await cleanupPostArtifacts({
        functions,
        postId: post.$id,
      });

      if (post.type === "Poll") {
        await cleanupPollArtifacts({
          databases,
          databaseId: DATABASE_ID,
          pollsCollectionId: POLLS_COLLECTION_ID,
          pollVotesCollectionId: POLL_VOTES_COLLECTION_ID,
          postId: post.$id,
        });
      }

      await databases.deleteDocument(DATABASE_ID, POSTS_COLLECTION_ID, post.$id);

      setPosts((prev) => prev.filter((p) => p.$id !== post.$id));
      setOpenCommentsByPostId((prev) => {
        const next = { ...prev };
        delete next[post.$id];
        return next;
      });
      setCommentsByPostId((prev) => {
        const next = { ...prev };
        delete next[post.$id];
        return next;
      });
      setPollsByPostId((prev) => {
        const next = { ...prev };
        delete next[post.$id];
        return next;
      });
    })();

    notify.promise(deletePromise, {
      loading: "Deleting post...",
      success: "Post deleted successfully.",
      error: "Failed to delete post. Please try again.",
    });

    try {
      await deletePromise;
    } catch (err) {
      console.error("Failed to delete post:", err);
    }
  };

  /**
   * Advance to the next paginated page of posts.
   */
  const loadMore = () => {
    setPage((prev) => prev + 1);
  };

  const filterOptions = [
    { value: "all", label: "All Posts" },
    { value: "Article", label: "Articles" },
    { value: "Video", label: "Videos" },
    { value: "Poll", label: "Polls" },
  ];

  return (
    <div className="min-h-screen bg-[#0f172a]">
      <header className="bg-[#0d2442] border-b border-white/5 h-16 px-8 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-4">
          <Link
            href="/admin"
            className="p-2 text-slate-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </Link>
          <h1 className="text-xl font-semibold text-white">All Posts</h1>
        </div>
        <Link
          href="/admin"
          className="bg-[#5eb3f8] hover:bg-[#4da3e8] text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
        >
          + New Post
        </Link>
      </header>

      <main className="px-8 py-6 max-w-5xl mx-auto">
        <div className="bg-[#0f1d32] rounded-xl p-4 mb-6">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1 relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                placeholder="Search posts..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-[#1a2942] border border-white/5 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
              />
            </div>

            <div className="flex gap-2">
              {filterOptions.map((option) => (
                <button
                  key={option.value}
                  onClick={() => setFilter(option.value)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${filter === option.value
                    ? "bg-[#5eb3f8] text-white"
                    : "bg-[#1a2942] text-slate-400 hover:text-white hover:bg-[#1a2942]/80"
                    }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between mb-6">
          <p className="text-sm text-slate-400">
            {loading ? "Loading..." : `${posts.length} post${posts.length !== 1 ? "s" : ""} found`}
          </p>
        </div>

        {loading && posts.length === 0 ? (
          <div className="flex items-center justify-center py-16">
            <div className="text-center space-y-2">
              <div className="w-8 h-8 border-2 border-[#5eb3f8] border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-sm text-slate-400">Loading posts...</p>
            </div>
          </div>
        ) : posts.length === 0 ? (
          <div className="bg-[#0f1d32] rounded-xl p-12 text-center">
            <div className="w-16 h-16 bg-[#1a2942] rounded-xl flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <h3 className="text-lg font-medium text-white mb-2">No posts found</h3>
            <p className="text-slate-400 text-sm mb-6">
              {searchQuery || filter !== "all"
                ? "Try adjusting your search or filter criteria."
                : "Get started by creating your first post."}
            </p>
            <Link
              href="/admin"
              className="inline-flex items-center gap-2 bg-[#5eb3f8] hover:bg-[#4da3e8] text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Create Post
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((post) => (
              <PostCard
                key={post.$id}
                post={post}
                pollData={pollsByPostId[post.$id] || null}
                onDelete={handleDeletePost}
                comments={commentsByPostId[post.$id] || []}
                commentsOpen={Boolean(openCommentsByPostId[post.$id])}
                commentsLoading={Boolean(commentsLoadingByPostId[post.$id])}
                onToggleComments={toggleComments}
              />
            ))}

            {hasMore && !loading && (
              <div className="flex justify-center pt-4">
                <button
                  onClick={loadMore}
                  className="px-6 py-2.5 bg-[#1a2942] hover:bg-[#1a2942]/80 text-slate-300 rounded-lg text-sm font-medium transition-colors"
                >
                  Load More
                </button>
              </div>
            )}

            {loading && posts.length > 0 && (
              <div className="flex justify-center py-4">
                <div className="w-6 h-6 border-2 border-[#5eb3f8] border-t-transparent rounded-full animate-spin"></div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
