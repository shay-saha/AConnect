"use client";

import Link from "next/link";
import type { ProfileSummary } from "@/components/friends/friendListMapping";
import {
  buildDmConversationId,
} from "@/components/friends/friendListMapping";
import type { ShuffleGroupSummary } from "@/components/groups/groupSelectionState";

type GroupMembersPanelProps = {
  group: ShuffleGroupSummary | null;
  profilesById: Record<string, ProfileSummary>;
  currentUserId: string;
};

export default function GroupMembersPanel({
  group,
  profilesById,
  currentUserId,
}: GroupMembersPanelProps) {
  if (!group) {
    return (
      <section style={sectionStyle}>
        <h3 style={titleStyle}>Members</h3>
        <p style={{ margin: 0, color: "#94a3b8" }}>Select a group to view members.</p>
      </section>
    );
  }

  const members = group.members || [];

  return (
    <section style={sectionStyle}>
      <h3 style={titleStyle}>Members</h3>
      {members.length === 0 ? (
        <p style={{ margin: 0, color: "#94a3b8" }}>No members in this group.</p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {members.map((memberId) => {
            const profile = profilesById[memberId];
            const isSelf = memberId === currentUserId;
            const conversationId = buildDmConversationId(currentUserId, memberId);
            return (
              <div
                key={memberId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  background: "#050C19",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 10,
                  padding: "10px 12px",
                }}
              >
                <div>
                  <p style={{ margin: 0, color: "white" }}>
                    {profile?.displayName || "Unknown User"}
                    {isSelf ? " (You)" : ""}
                  </p>
                  {profile?.status ? (
                    <p style={{ margin: "4px 0 0 0", color: "#94a3b8", fontSize: 12 }}>
                      {profile.status}
                    </p>
                  ) : null}
                </div>

                {!isSelf ? (
                  <Link href={`/chat/${conversationId}`} style={dmLinkStyle}>
                    DM
                  </Link>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const sectionStyle: React.CSSProperties = {
  background: "#0a1628",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  padding: 12,
};

const titleStyle: React.CSSProperties = {
  marginTop: 0,
  color: "white",
  fontSize: 15,
};

const dmLinkStyle: React.CSSProperties = {
  textDecoration: "none",
  borderRadius: 8,
  background: "#01294D",
  color: "#5eb3f8",
  padding: "7px 10px",
  border: "1px solid rgba(94,179,248,0.35)",
  fontSize: 13,
};
