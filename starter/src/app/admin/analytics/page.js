"use client";

import { useState, useEffect } from "react";
import { account, databases } from "@/lib/appwrite";
import { Query } from "appwrite";
import { notify } from "@/lib/notify";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const MEMBERSHIPS_COLLECTION_ID = process.env.NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID || "memberships";
const POSTS_COLLECTION_ID = process.env.NEXT_PUBLIC_POSTS_COLLECTION_ID || "posts";
const SHUFFLE_GROUPS_COLLECTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";

/**
 * Render a compact analytics stat card with an optional trend indicator.
 */
function StatCard({ title, value, subtitle, icon, trend }) {
  return (
    <div className="bg-[#0a1628] border border-white/5 rounded-xl p-6">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-slate-500 font-medium">{title}</p>
          <p className="text-3xl font-bold text-white mt-2">{value}</p>
          {subtitle && (
            <p className="text-sm text-slate-500 mt-1">{subtitle}</p>
          )}
          {trend && (
            <p className={`text-sm mt-2 ${trend > 0 ? "text-green-400" : "text-red-400"}`}>
              {trend > 0 ? "↑" : "↓"} {Math.abs(trend)}% from last week
            </p>
          )}
        </div>
        <div className="p-3 bg-[#01294D] rounded-lg text-[#5eb3f8]">
          {icon}
        </div>
      </div>
    </div>
  );
}

/**
 * Render a simple CSS-based horizontal bar chart for analytics summaries.
 */
function BarChart({ data, title }) {
  const maxValue = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="bg-[#0a1628] border border-white/5 rounded-xl p-6">
      <h3 className="text-lg font-semibold text-white mb-6">{title}</h3>
      <div className="space-y-4">
        {data.map((item, index) => (
          <div key={index} className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-slate-400">{item.label}</span>
              <span className="text-slate-300 font-medium">{item.value}</span>
            </div>
            <div className="h-3 bg-[#000814] rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#5eb3f8] to-[#01294D] rounded-full transition-all duration-500"
                style={{ width: `${(item.value / maxValue) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Render one row in the recent-member table.
 */
function MemberRow({ profile, joinedAt }) {
  return (
    <tr className="border-b border-white/5 hover:bg-white/5 transition-colors">
      <td className="py-4 px-4">
        <div className="flex items-center gap-3">
          {profile.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={profile.displayName}
              className="w-10 h-10 rounded-full object-cover"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#01294D] flex items-center justify-center text-[#5eb3f8] font-medium">
              {profile.displayName?.charAt(0).toUpperCase() || "?"}
            </div>
          )}
          <div>
            <p className="text-white font-medium">{profile.displayName}</p>
            <p className="text-xs text-slate-500">{profile.bio || "No bio"}</p>
          </div>
        </div>
      </td>
      <td className="py-4 px-4 text-slate-400 text-sm">
        {new Date(joinedAt).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}
      </td>
      <td className="py-4 px-4">
        <span className="text-xs px-2.5 py-1 rounded-full bg-green-500/10 text-green-400">
          Active
        </span>
      </td>
    </tr>
  );
}

/**
 * Render the analytics dashboard and load community-level membership,
 * posting, and shuffle-group summary data.
 */
export default function AnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [community, setCommunity] = useState(null);

  const [totalMembers, setTotalMembers] = useState(0);
  const [postsToday, setPostsToday] = useState(0);
  const [activeGroups, setActiveGroups] = useState(0);
  const [totalPosts, setTotalPosts] = useState(0);

  const [postsByType, setPostsByType] = useState([]);
  const [memberGrowth, setMemberGrowth] = useState([]);

  const [recentMembers, setRecentMembers] = useState([]);

  useEffect(() => {
    /**
     * Load the admin's community and derive the analytics cards, charts,
     * and recent-member table from Appwrite data.
     */
    async function fetchAnalytics() {
      try {
        const user = await account.get();

        const commResponse = await databases.listDocuments(
          DATABASE_ID,
          COMMUNITIES_COLLECTION_ID,
          [Query.equal("adminUserId", user.$id)]
        );

        if (commResponse.documents.length === 0) {
          setError("No community found. Please create a community first.");
          notify.error("No community found", {
            description: "Please create a community first.",
          });
          setLoading(false);
          return;
        }

        const comm = commResponse.documents[0];
        setCommunity(comm);

        const membersResponse = await databases.listDocuments(
          DATABASE_ID,
          MEMBERSHIPS_COLLECTION_ID,
          [Query.equal("communityId", comm.$id), Query.limit(1000)]
        );
        setTotalMembers(membersResponse.documents.length);

        const recentMemberships = membersResponse.documents
          .sort((a, b) => new Date(b.$createdAt) - new Date(a.$createdAt))
          .slice(0, 5);

        const recentWithProfiles = await Promise.all(
          recentMemberships.map(async (membership) => {
            try {
              const profile = await databases.getDocument(
                DATABASE_ID,
                PROFILES_COLLECTION_ID,
                membership.userId
              );
              return { membership, profile };
            } catch {
              return {
                membership,
                profile: { displayName: "Unknown", avatarUrl: "", bio: "" },
              };
            }
          })
        );
        setRecentMembers(recentWithProfiles);

        const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const dayCounts = [0, 0, 0, 0, 0, 0, 0];
        membersResponse.documents.forEach((m) => {
          const day = new Date(m.$createdAt).getDay();
          dayCounts[day]++;
        });
        setMemberGrowth(
          dayNames.map((label, i) => ({ label, value: dayCounts[i] }))
        );

        const postsResponse = await databases.listDocuments(
          DATABASE_ID,
          POSTS_COLLECTION_ID,
          [Query.equal("communityId", comm.$id), Query.limit(1000)]
        );
        setTotalPosts(postsResponse.documents.length);

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayPosts = postsResponse.documents.filter(
          (p) => new Date(p.$createdAt) >= today
        );
        setPostsToday(todayPosts.length);

        const typeCounts = {};
        postsResponse.documents.forEach((p) => {
          const type = p.type || "general";
          typeCounts[type] = (typeCounts[type] || 0) + 1;
        });
        setPostsByType(
          Object.entries(typeCounts).map(([label, value]) => ({ label, value }))
        );

        const groupsResponse = await databases.listDocuments(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          [
            Query.equal("communityId", comm.$id),
            Query.equal("active", true),
            Query.limit(100),
          ]
        );
        setActiveGroups(groupsResponse.documents.length);
      } catch (err) {
        console.error("Failed to fetch analytics:", err);
        setError("Failed to load analytics data.");
        notify.error("Failed to load analytics data.");
      } finally {
        setLoading(false);
      }
    }

    fetchAnalytics();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <p className="text-slate-400">Loading analytics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <p className="text-red-400">{error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000814] text-slate-300">
      <header className="bg-[#0d2442] border-b border-white/5 h-20 px-6 flex flex-col justify-center">
        <h1 className="text-xl font-semibold text-white">Analytics</h1>
        <p className="text-sm text-slate-500">
          Community insights and statistics for {community?.name}
        </p>
      </header>

      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Total Members"
            value={totalMembers}
            subtitle="Community members"
            trend={12}
            icon={
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            }
          />
          <StatCard
            title="Posts Today"
            value={postsToday}
            subtitle={`${totalPosts} total posts`}
            icon={
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
              </svg>
            }
          />
          <StatCard
            title="Active Groups"
            value={activeGroups}
            subtitle="Shuffle groups"
            icon={
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            }
          />
          <StatCard
            title="Engagement Rate"
            value={totalMembers > 0 ? `${Math.round((totalPosts / totalMembers) * 100)}%` : "0%"}
            subtitle="Posts per member"
            trend={5}
            icon={
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            }
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <BarChart
            data={postsByType.length > 0 ? postsByType : [{ label: "No posts", value: 0 }]}
            title="Posts by Type"
          />
          <BarChart
            data={memberGrowth}
            title="Member Joins by Day"
          />
        </div>

        <div className="bg-[#0a1628] border border-white/5 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/5">
            <h3 className="text-lg font-semibold text-white">Recent Member Joins</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-[#000814]">
                <tr>
                  <th className="text-left text-sm font-medium text-slate-500 py-3 px-4">
                    Member
                  </th>
                  <th className="text-left text-sm font-medium text-slate-500 py-3 px-4">
                    Joined
                  </th>
                  <th className="text-left text-sm font-medium text-slate-500 py-3 px-4">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentMembers.length > 0 ? (
                  recentMembers.map(({ membership, profile }) => (
                    <MemberRow
                      key={membership.$id}
                      profile={profile}
                      joinedAt={membership.$createdAt}
                    />
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      No members yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
